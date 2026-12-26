"""Exercise the actual search-engine HTTP check and Actions retry loop offline."""

from contextlib import redirect_stdout
from io import BytesIO, StringIO
import os
from pathlib import Path
import runpy
import subprocess
from tempfile import TemporaryDirectory
import textwrap
from unittest.mock import patch
import urllib.error
import urllib.request

BASE = "https://www.pilot-desk.com"
KEY = "c731d63e44f2d52fcd122041601cfb22"
INDEX = BASE + "/sitemap-index.xml"
ROBOTS = BASE + "/robots.txt"
CHILD = BASE + "/sitemap-auto.xml"
HOME = BASE + "/"
KEY_URL = BASE + "/" + KEY + ".txt"
NS = 'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'
index = f'<sitemapindex {NS}><sitemap><loc>{CHILD}</loc></sitemap></sitemapindex>'
urls = ''.join(f'<url><loc>{BASE}/guide-{i}.html</loc></url>' for i in range(60))
good = {
    ROBOTS: f'User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: {INDEX}\n',
    HOME: '<html>Homepage</html>',
    KEY_URL: KEY,
    INDEX: index,
    CHILD: f'<urlset {NS}>{urls}</urlset>',
}


class Response:
    def __init__(self, body, headers):
        self.status = 200
        self.headers = headers
        self.body = body

    def read(self):
        return self.body.encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, *args):
        pass


def run(overrides=None):
    calls = []
    checks = dict(good)
    checks.update(overrides or {})

    def urlopen(req, timeout):
        calls.append(req.full_url)
        assert req.get_header("User-agent") == "PilotDesk-Search-Health/1.0"
        response = checks[req.full_url]
        if isinstance(response, int):
            raise urllib.error.HTTPError(req.full_url, response, "Fixture HTTP failure", {"Retry-After": "30", "CF-Ray": "fixture"}, BytesIO(b"failure"))
        if isinstance(response, tuple):
            return Response(*response)
        return Response(response, {})

    out = StringIO()
    with patch.object(urllib.request, "urlopen", urlopen), redirect_stdout(out):
        try:
            runpy.run_path("scripts/search-engine-health.py", run_name="__main__")
        except SystemExit as e:
            code = e.code
        else:
            raise AssertionError("Expected script exit status")
    return code, calls, out.getvalue()


def expect(name, overrides, code, calls, includes=(), excludes=()):
    actual, sent, out = run(overrides)
    assert (actual, sent) == (code, calls), (name, actual, sent, out)
    assert all(s in out for s in includes), (name, out)
    assert all(s not in out for s in excludes), (name, out)


ordered = list(good)
expect("healthy", {}, 0, ordered, ("60 unique URLs", "synthetic public access", "Search Console evidence"))
expect("all 429", {url: 429 for url in ordered}, 2, [ROBOTS], ("INCONCLUSIVE", "Retry-After: 30", "CF-Ray: fixture"), ("FAILURES:", "parse failed", "does not advertise"))
expect("robots unavailable", {ROBOTS: 503}, 1, [ROBOTS], ("HTTP 503",), ("does not advertise", "parse failed"))
expect("robots disallow root", {ROBOTS: f"User-agent: *\nDisallow: / # no crawling\nSitemap: {INDEX}"}, 1, ordered, ("blocking the site root",))
expect("robots challenge HTML", {ROBOTS: "<html>Challenge</html>"}, 1, ordered, ("no generic crawler policy", "does not advertise"))
expect("key inaccessible", {KEY_URL: 503}, 1, ordered, ("HTTP 503",), ("key file content does not match",))
expect("genuine key mismatch", {KEY_URL: "wrong"}, 1, ordered, ("key file content does not match",))
expect("late rate limit after real failure", {HOME: 502, KEY_URL: 429}, 2, ordered[:3], ("INCONCLUSIVE", "Earlier observed failures", "HTTP 502"), ("key file content does not match",))
expect("failed index not parsed", {INDEX: 503}, 1, ordered[:4], ("HTTP 503",), ("parse failed", "URL count"))
expect("failed child is not low total", {CHILD: 503}, 1, ordered, ("Partial sitemap results", "HTTP 503"), ("unexpectedly low sitemap URL count", "parse failed"))
expect("lowercase noindex header", {HOME: ("home", {"x-robots-tag": "noindex"})}, 1, ordered, ("X-Robots-Tag contains noindex",))
expect("child 429", {CHILD: 429}, 2, ordered, ("INCONCLUSIVE",), ("parse failed", "URL count"))

# Execute the Actions retry loop with local python/sleep stand-ins.
workflow = Path(".github/workflows/search-engine-health.yml").read_text()
loop = textwrap.dedent(workflow.split("        run: |\n", 1)[1])
def simulate(status, event):
    with TemporaryDirectory() as d:
        p = Path(d)
        for name, content in {
            "python": '#!/bin/bash\nprintf "run\\n" >> "$CALLS"\nexit "$FIXTURE_STATUS"\n',
            "sleep": '#!/bin/bash\nprintf "sleep\\n" >> "$CALLS"\n',
        }.items():
            f = p / name
            f.write_text(content)
            f.chmod(0o755)
        env = {**os.environ, "PATH": d + ":" + os.environ["PATH"], "GITHUB_EVENT_NAME": event,
               "FIXTURE_STATUS": str(status), "CALLS": str(p / "calls")}
        result = subprocess.run(["bash", "-e", "-o", "pipefail", "-c", loop], env=env, capture_output=True, text=True)
        return result.returncode, (p / "calls").read_text().splitlines()

assert simulate(2, "push") == (2, ["run"])
assert simulate(1, "push") == (1, ["run", "sleep"] * 9 + ["run"])
assert simulate(1, "schedule") == (1, ["run"])
assert simulate(0, "push") == (0, ["run"])
print("Search health: 12 offline HTTP scenarios and four Actions retry-loop cases passed.")
