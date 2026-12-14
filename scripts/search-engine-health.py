#!/usr/bin/env python3
"""Read-only crawl parity check for PilotDesk production or a migration preview."""

import argparse
from html.parser import HTMLParser
import sys
import urllib.error
import urllib.request
from urllib.parse import urljoin, urlsplit
from urllib.robotparser import RobotFileParser
import xml.etree.ElementTree as ET

BASE = "https://www.pilot-desk.com"
INDEX = "/sitemap-index.xml"
KEY = "c731d63e44f2d52fcd122041601cfb22"
NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
AGENTS = ("Mozilla/5.0", "Googlebot", "bingbot", "DuckDuckBot")
RETIRED = {"/metar-decoder.html", "/poh-chart-studio.html", "/chart-studio.html"}
SAMPLES = ("/", "/route-planner.html", "/guides/avgas-weight-per-gallon.html")
LEGACY_REDIRECTS = {
    "/guides/fuel-weight.html": "/guides/avgas-weight-per-gallon.html#fuel-types",
    "/guides/vfr-navlog.html": "/guides/navigation-reference.html#vfr-navlog",
    "/calculators/turn-radius/": "/calculators/rate-of-turn/",
}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class PageMetadata(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.canonicals = []
        self.blocked_agents = set()
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        attrs = {key: value or "" for key, value in attrs}
        if tag == "link" and "canonical" in attrs.get("rel", "").lower().split():
            self.canonicals.append(attrs.get("href"))
        if tag == "meta" and set(attrs.get("content", "").lower().replace(",", " ").split()) & {"noindex", "none"}:
            self.blocked_agents.add(attrs.get("name", "").lower())


def canonical_path(url):
    parsed = urlsplit(url)
    if not url.startswith(BASE + "/") or parsed.scheme + "://" + parsed.netloc != BASE:
        raise ValueError(f"non-canonical sitemap URL: {url}")
    if parsed.query or parsed.fragment or parsed.path.startswith("//"):
        raise ValueError(f"unexpected sitemap URL: {url}")
    return parsed.path


def audit(origin, preview, all_pages):
    errors = []
    opener = urllib.request.build_opener(NoRedirect)

    def fetch(path, ua="PilotDesk-Search-Health/1.0", expected=200, destination=None):
        try:
            req = urllib.request.Request(origin + path, headers={"User-Agent": ua})
            try:
                response = opener.open(req, timeout=15)
            except urllib.error.HTTPError as exc:
                response = exc
            with response:
                if response.status != expected:
                    errors.append(f"{path} ({ua}): HTTP {response.status}, expected {expected}")
                    return None
                if destination is not None:
                    locations = response.headers.get_all("Location", [])
                    # Compare only. Never follow a redirect from the audited host.
                    if len(locations) != 1 or urljoin(origin + path, locations[0]) != origin + destination:
                        errors.append(f"{path} ({ua}): incorrect redirect Location: {locations!r}")
                if expected == 200:
                    tags = response.headers.get_all("X-Robots-Tag", [])
                    directives = ",".join(tags).lower().replace(":", " ").replace(",", " ").split()
                    if preview and not any(tag.strip().lower() == "noindex" for tag in tags):
                        errors.append(f"{path} ({ua}): missing sitewide preview noindex")
                    if not preview and set(directives) & {"noindex", "none"}:
                        errors.append(f"{path} ({ua}): production response blocks indexing")
                return response.read() if expected == 200 else b""
        except (ValueError, OSError) as exc:
            errors.append(f"{path} ({ua}): fetch failed: {exc}")
            return None

    def verify_page(path, ua=AGENTS[0]):
        body = fetch(path, ua)
        if body is not None:
            meta = PageMetadata(body.decode("utf-8", errors="replace"))
            if meta.canonicals != [BASE + path]:
                errors.append(f"{path} ({ua}): incorrect canonical: {meta.canonicals!r}")
            if meta.blocked_agents & {"robots", "googlebot", "bingbot", "duckduckbot"}:
                errors.append(f"{path} ({ua}): HTML blocks indexing independently of preview headers")
        return body is not None

    def finish():
        if errors:
            for error in errors:
                print("- " + error, file=sys.stderr)
            return 1
        print("OK: crawler-like requests, robots, sitemap coverage, canonicals, legacy redirects, retired routes and IndexNow key.")
        return 0

    # A host-wide outage makes the page crawl meaningless; avoid fanning out.
    home_responses = [verify_page("/", agent) for agent in AGENTS]
    if not any(home_responses):
        return finish()

    key = fetch(f"/{KEY}.txt")
    if key is not None and key.strip() != KEY.encode():
        errors.append("IndexNow key file does not match")

    robots_body = fetch("/robots.txt")
    advertised = set()
    robots = RobotFileParser()
    if robots_body is not None:
        lines = robots_body.decode("utf-8", errors="replace").splitlines()
        robots.parse(lines)
        advertised = {line.split(":", 1)[1].strip() for line in lines if line.lower().startswith("sitemap:")}
        if BASE + INDEX not in advertised:
            errors.append("robots.txt does not advertise sitemap-index.xml")

    def sitemap(path, root_tag, child_tag):
        body = fetch(path)
        if body is None:
            return set()
        try:
            root = ET.fromstring(body)
            if root.tag != NS + root_tag:
                raise ValueError(f"expected {root_tag}")
            nodes = root.findall(f"{NS}{child_tag}")
            if not nodes:
                raise ValueError("empty sitemap")
            paths = set()
            for node in nodes:
                path_text = node.findtext(NS + "loc", default="").strip()
                try:
                    paths.add(canonical_path(path_text))
                except ValueError as exc:
                    errors.append(f"{path}: {exc}")
            return paths
        except (ET.ParseError, ValueError) as exc:
            errors.append(f"{path}: {exc}")
            return set()

    children = sitemap(INDEX, "sitemapindex", "sitemap")
    for url in sorted(advertised - {BASE + INDEX}):
        try:
            children.add(canonical_path(url))
        except ValueError as exc:
            errors.append(f"robots.txt: {exc}")
    listed = set()
    for child in sorted(children):
        if not child.startswith("/sitemap") or not child.endswith(".xml") or child == INDEX:
            errors.append(f"unexpected child sitemap: {child}")
        else:
            listed.update(sitemap(child, "urlset", "url"))
    if len(listed) < 50:
        errors.append(f"unexpectedly low sitemap URL count: {len(listed)}")
    for path in sorted(RETIRED):
        if path in listed:
            errors.append(f"{path}: retired URL is listed in a sitemap")
        fetch(path, expected=404)

    if robots_body is not None:
        for agent in AGENTS[1:]:
            for path in sorted(listed | {"/"}):
                if not robots.can_fetch(agent, BASE + path):
                    errors.append(f"robots.txt blocks {agent} on {path}")
                    break

    for path, destination in LEGACY_REDIRECTS.items():
        if path in listed:
            errors.append(f"{path}: legacy redirect is listed in a sitemap")
        fetch(path, expected=308, destination=destination)

    destinations = {urlsplit(path).path for path in LEGACY_REDIRECTS.values()}
    pages = (listed if all_pages else set(SAMPLES)) | destinations
    pages -= {"/"} | RETIRED | LEGACY_REDIRECTS.keys()
    for path in sorted(pages):
        verify_page(path)
    print(f"Search-engine health: {len(listed)} canonical URLs in {len(children)} child sitemaps; {len(pages) + 1} HTML pages requested.")
    return finish()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", default=BASE, help="localhost or the PilotDesk Cloudflare workers.dev preview")
    parser.add_argument("--preview", action="store_true", help="require an unconditional noindex header")
    parser.add_argument("--all-pages", action="store_true", help="verify every sitemap URL (intended for cutover only)")
    args = parser.parse_args()
    try:
        origin = urlsplit(args.origin)
        local = origin.hostname in {"127.0.0.1", "localhost", "::1"}
        hosted_preview = origin.hostname and origin.hostname.startswith("pilotdesk-migration-preview.") and origin.hostname.endswith(".workers.dev")
        valid = (
            origin.path in {"", "/"} and not (origin.username or origin.password or origin.query or origin.fragment)
            and (args.origin.rstrip("/") == BASE or (local and origin.scheme == "http")
                 or (hosted_preview and origin.scheme == "https" and origin.port is None))
            and (not hosted_preview or args.preview) and (args.origin.rstrip("/") != BASE or not args.preview)
        )
    except ValueError:
        valid = False
    if not valid:
        parser.error("use the canonical production host, localhost, or the PilotDesk workers.dev host with --preview")
    return audit(args.origin.rstrip("/"), args.preview, args.all_pages)


if __name__ == "__main__":
    sys.exit(main())
