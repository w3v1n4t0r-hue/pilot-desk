"""Replay the actual IndexNow payload builder without any network or submission."""
from pathlib import Path
import importlib.util
import io
import json
import os
from tempfile import TemporaryDirectory
import urllib.error
import urllib.request
from unittest.mock import patch
import xml.etree.ElementTree as ET

ROOT = Path.cwd()
BUILD = ROOT / "dist"
SCRIPT = ROOT / "scripts/submit-indexnow.py"
assert (BUILD / "sitemap-auto.xml").is_file(), "Build the public site first"
spec = importlib.util.spec_from_file_location("indexnow", SCRIPT)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
BASE = module.BASE
NS = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
expected = [n.text for n in ET.parse(BUILD / "sitemap-auto.xml").findall("sm:url/sm:loc", NS)]
assert len(expected) == len(set(expected))
assert BASE + "/calculators/weight-balance-builder/" in expected
assert BASE + "/metar-decoder.html" not in expected
local, _ = module.from_repo()
assert len(local) == len(set(local)) == len(expected)
assert set(local) == set(expected), (set(expected)-set(local),set(local)-set(expected))


# The local push payload must also stop instead of silently ignoring bad XML.
with TemporaryDirectory() as tmp:
    try:
        os.chdir(tmp)
        for invalid in (b"<broken", b"<html>wrong root</html>",
                        b'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://example.invalid/page</loc></url></url>'):
            Path("sitemap.xml").write_bytes(invalid)
            try:
                module.from_repo()
            except SystemExit as exc:
                assert "no submission" in str(exc)
            else:
                raise AssertionError("Bad repository source must not be ignored")
    finally:
        os.chdir(ROOT)

class Response(io.BytesIO):
    pass

def replay(overrides=None):
    calls, output, failure = [], None, None
    overrides = overrides or {}
    def fake_open(req, timeout):
        url=req.full_url
        assert url.startswith(BASE + "/"), f"unexpected outbound URL {url}"
        name=url.removeprefix(BASE + "/")
        calls.append(name)
        replacement=overrides.get(name)
        if isinstance(replacement,int):
            raise urllib.error.HTTPError(url,replacement,"fixture",{"Retry-After":"60"},None)
        return Response(replacement if replacement is not None else (BUILD/name).read_bytes())
    with TemporaryDirectory() as tmp:
        try:
            os.chdir(tmp)
            with patch.object(urllib.request,"urlopen",fake_open), patch("sys.argv",[str(SCRIPT),"--live"]):
                try:
                    module.main()
                except SystemExit as exc:
                    failure=str(exc.code)
            result=Path("indexnow-payload.json")
            if result.exists():
                output=json.loads(result.read_text())
        finally:
            os.chdir(ROOT)
    return calls,output,failure

calls,payload,failure=replay()
assert failure is None
assert calls[:2]==["robots.txt","sitemap-index.xml"]
assert len(calls)==len(set(calls))==11,calls
assert payload["host"]==module.HOST and payload["key"]==module.KEY
assert len(payload["urlList"])==len(expected) and set(payload["urlList"])==set(expected)
index=BUILD/"sitemap-index.xml"
for name,status in [("robots.txt",429),("robots.txt",503),("sitemap-index.xml",429),("sitemap-core.xml",429),("sitemap-auto.xml",503)]:
    attempted,partial,error=replay({name:status})
    assert attempted==calls[:calls.index(name)+1],(name,attempted)
    assert partial is None and error,(name,partial,error)
    assert ("rate-limited" if status==429 else "unavailable") in error,error
for name,data in [
    ("robots.txt",b"<html>Challenge</html>"),
    ("sitemap-index.xml",b"<broken"),
    ("sitemap-core.xml",b'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"/>'),
    ("sitemap-index.xml",index.read_bytes().replace(b"https://www.pilot-desk.com/sitemap-auto.xml",b"https://example.invalid/sitemap.xml")),
]:
    attempted,partial,error=replay({name:data})
    assert partial is None and error,(name,partial,error)
    assert all(c in calls for c in attempted)
print(f"IndexNow: repository and live fixture payloads contain the same {len(expected)} unique canonical URLs; 12 bad sources prevented partial payloads.")
