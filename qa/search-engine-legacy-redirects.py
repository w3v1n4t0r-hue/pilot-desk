#!/usr/bin/env python3
"""Exercise the cutover audit with a local HTTP server, never a hosted site."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import sys
from threading import Thread

BASE = "https://www.pilot-desk.com"
SCRIPT = Path(__file__).resolve().parents[1] / "scripts/search-engine-health.py"
FUEL = "/guides/fuel-weight.html"
TARGET = "/guides/avgas-weight-per-gallon.html#fuel-types"
LEGACY = {
    FUEL: TARGET,
    "/guides/vfr-navlog.html": "/guides/navigation-reference.html#vfr-navlog",
    "/calculators/turn-radius/": "/calculators/rate-of-turn/",
}
KEY = "c731d63e44f2d52fcd122041601cfb22"
NS = "http://www.sitemaps.org/schemas/sitemap/0.9"


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        mode = self.server.mode
        path = self.path
        self.server.paths.append(path)
        body = f'<link rel="canonical" href="{BASE}{path}">'.encode()
        status = 200
        location = None
        if path in LEGACY:
            status, location = 308, LEGACY[path]
            if path == FUEL:
                if mode == "absolute":
                    location = self.server.origin + TARGET
                if mode in {"production", "preview-production"}:
                    location = BASE + TARGET
                if mode == "fragment":
                    location = TARGET.split("#")[0]
                if mode == "temporary":
                    status = 307
                if mode == "missing":
                    location = None
                if mode == "duplicate":
                    location = (location, location)
        elif path == "/sitemap-index.xml":
            body = f'<sitemapindex xmlns="{NS}"><sitemap><loc>{BASE}/sitemap-auto.xml</loc></sitemap></sitemapindex>'.encode()
        elif path == "/sitemap-auto.xml":
            paths = [f"/page-{i}.html" for i in range(50)]
            if mode == "listed":
                paths.append(FUEL)
            rows = "".join(f"<url><loc>{BASE}{p}</loc></url>" for p in paths)
            body = f'<urlset xmlns="{NS}">{rows}</urlset>'.encode()
        elif path == "/robots.txt":
            body = f"User-agent: *\nAllow: /\nSitemap: {BASE}/sitemap-index.xml\n".encode()
        elif path == f"/{KEY}.txt":
            body = KEY.encode()
        elif path in {"/metar-decoder.html", "/poh-chart-studio.html", "/chart-studio.html"}:
            status = 404
        elif mode == "chain" and path == TARGET.split("#")[0]:
            status, location = 308, "/unexpected"
        self.send_response(status)
        if mode.startswith("preview") and status == 200:
            self.send_header("X-Robots-Tag", "noindex")
        for value in (location if isinstance(location, tuple) else (location,)):
            if value is not None:
                self.send_header("Location", value)
        self.end_headers()
        self.wfile.write(body)


cases = {
    "relative": None, "absolute": None, "preview": None, "production": "incorrect redirect Location",
    "preview-production": "incorrect redirect Location",
    "fragment": "incorrect redirect Location", "temporary": "HTTP 307, expected 308",
    "listed": "legacy redirect is listed", "chain": "HTTP 308, expected 200",
    "missing": "incorrect redirect Location", "duplicate": "incorrect redirect Location",
}
with ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server:
    server.origin = f"http://127.0.0.1:{server.server_port}"
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        for mode, diagnostic in cases.items():
            server.mode, server.paths = mode, []
            args = [sys.executable, str(SCRIPT), "--origin", server.origin]
            if mode.startswith("preview"):
                args.append("--preview")
            result = subprocess.run(args, capture_output=True, text=True, timeout=20)
            assert result.returncode == (1 if diagnostic else 0), (mode, result.stdout, result.stderr)
            if diagnostic:
                assert diagnostic in result.stderr, (mode, result.stderr)
            assert "/unexpected" not in server.paths, mode
    finally:
        server.shutdown()
        thread.join()
print(f"Legacy redirect migration audit: {len(cases)} fixture scenarios passed.")
