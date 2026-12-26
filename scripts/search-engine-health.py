#!/usr/bin/env python3
import sys
import urllib.request
import urllib.error
import xml.etree.ElementTree as ET
from urllib.parse import urlparse

BASE = "https://www.pilot-desk.com"
HOST = "www.pilot-desk.com"
INDEX = BASE + "/sitemap-index.xml"
KEY_URL = BASE + "/c731d63e44f2d52fcd122041601cfb22.txt"
KEY = "c731d63e44f2d52fcd122041601cfb22"
NS = {"sm":"http://www.sitemaps.org/schemas/sitemap/0.9"}

errors = []

class RateLimited(Exception):
    pass


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "PilotDesk-Search-Health/1.0"})
    with urllib.request.urlopen(req, timeout=25) as r:
        body = r.read()
        return r.status, dict(r.headers), body

def must_200(url):
    try:
        status, headers, body = fetch(url)
    except urllib.error.HTTPError as exc:
        if exc.code == 429:
            hints = []
            for name in ("Retry-After", "CF-Ray", "Server"):
                value = exc.headers.get(name) if exc.headers else None
                if value is not None:
                    hints.append(f"{name}: {str(value).replace(chr(13), '').replace(chr(10), ' ')[:200]}")
            raise RateLimited(f"{url}: HTTP 429" + (" (" + "; ".join(hints) + ")" if hints else "")) from exc
        errors.append(f"{url}: HTTP {exc.code}")
        return None, {}, b""
    except Exception as exc:
        errors.append(f"{url}: fetch failed: {exc}")
        return None, {}, b""
    if status != 200:
        errors.append(f"{url}: HTTP {status}")
    elif not body:
        errors.append(f"{url}: empty response")
    xrobots = next((value for name, value in headers.items() if name.lower() == "x-robots-tag"), "")
    if "noindex" in xrobots.lower():
        errors.append(f"{url}: X-Robots-Tag contains noindex")
    return status, headers, body

def run():
    # Check robots first: downstream URL checks cannot establish crawl health
    # when the crawler policy is unreachable. This is a synthetic HTTP probe,
    # not a verified Googlebot/Bingbot request.
    status, _, robots_body = must_200(BASE + "/robots.txt")
    if status != 200:
        return
    robots = robots_body.decode("utf-8", errors="replace")
    directives = [line.split("#", 1)[0].partition(":") for line in robots.splitlines()]
    normalized = [(name.strip().lower(), value.strip()) for name, colon, value in directives if colon]
    if ("user-agent", "*") not in normalized:
        errors.append("robots.txt has no generic crawler policy")
    if ("disallow", "/") in normalized:
        errors.append("robots.txt contains a rule blocking the site root")
    if ("sitemap", INDEX) not in normalized:
        errors.append("robots.txt does not advertise sitemap-index.xml")

    # A successful synthetic fetch is not evidence of actual search-engine indexing.
    must_200(BASE + "/")

    # IndexNow key verification only when the body was actually fetched.
    status, _, key_body = must_200(KEY_URL)
    if status == 200 and key_body.decode("utf-8", errors="replace").strip() != KEY:
        errors.append("IndexNow key file content does not match configured key")

    # Sitemap index and every child sitemap must contain canonical HTTPS URLs.
    status, _, index_body = must_200(INDEX)
    if status != 200:
        return
    child_sitemaps = []
    try:
        root = ET.fromstring(index_body)
        child_sitemaps = [
            n.text.strip() for n in root.findall("sm:sitemap/sm:loc", NS)
            if n.text and n.text.strip()
        ]
    except Exception as exc:
        errors.append(f"sitemap index parse failed: {exc}")
        return

    if not child_sitemaps:
        errors.append("sitemap index contains no child sitemaps")

    all_urls = []
    all_children_read = True
    for sitemap in child_sitemaps:
        parsed = urlparse(sitemap)
        if parsed.scheme != "https" or parsed.hostname != HOST:
            errors.append(f"non-canonical child sitemap: {sitemap}")
            all_children_read = False
            continue
        status, _, body = must_200(sitemap)
        if status != 200:
            all_children_read = False
            continue
        try:
            root = ET.fromstring(body)
            urls = [
                n.text.strip() for n in root.findall("sm:url/sm:loc", NS)
                if n.text and n.text.strip()
            ]
        except Exception as exc:
            errors.append(f"{sitemap}: parse failed: {exc}")
            all_children_read = False
            continue
        for url in urls:
            p = urlparse(url)
            if p.scheme != "https" or p.hostname != HOST:
                errors.append(f"{sitemap}: non-canonical URL: {url}")
        all_urls.extend(urls)

    unique = set(all_urls)
    if all_children_read and len(unique) < 50:
        errors.append(f"unexpectedly low sitemap URL count: {len(unique)}")
    if len(all_urls) != len(unique):
        print(f"NOTE: {len(all_urls)-len(unique)} duplicate sitemap URL entries across sitemap files")
    count_label = "Search-engine health" if all_children_read else "Partial sitemap results"
    print(f"{count_label}: {len(unique)} unique URLs read across {len(child_sitemaps)} listed child sitemaps")


def main():
    try:
        run()
    except RateLimited as exc:
        print(f"INCONCLUSIVE: {exc}; stopping without further requests.")
        print("This probe does not establish visitor or verified crawler impact.")
        if errors:
            print("Earlier observed failures:")
            for err in errors:
                print("- " + err)
        return 2

    if errors:
        print("\nFAILURES:")
        for err in errors:
            print("- " + err)
        return 1
    print("OK: synthetic public access, robots.txt, IndexNow key, sitemap index and child sitemaps passed.")
    print("Actual Google crawling and indexing require Search Console evidence.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
