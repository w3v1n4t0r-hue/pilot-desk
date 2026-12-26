"""Execute the shipping shell preflight with deterministic curl/sleep stand-ins."""
import json
import os
from pathlib import Path
import subprocess
import textwrap
from tempfile import TemporaryDirectory

ROOT = Path.cwd()
WORKFLOW = (ROOT / ".github/workflows/indexnow-submit.yml").read_text()
GATE = "Wait for the Cloudflare production revision"
VERIFY = "Verify key is live"
SHA = "a" * 40
KEY = (ROOT / "c731d63e44f2d52fcd122041601cfb22.txt").read_text().strip()
GOOD_SITEMAP = '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>'

def step(name):
    return WORKFLOW.split("      - name: " + name + "\n", 1)[1].split("\n      - name:", 1)[0]

def command(name):
    return textwrap.dedent(step(name).split("        run: |\n",1)[1])

assert "source scripts/indexnow-preflight.sh" in command(GATE)
assert "source scripts/indexnow-preflight.sh" in command(VERIFY)
assert "verify_key" in command(VERIFY)
for name in ["Build IndexNow payload", VERIFY, "Submit canonical URLs"]:
    block = step(name)
    assert "steps.deploy.outputs.ready == 'true'" in block
    assert "always()" not in block and "continue-on-error" not in block
assert WORKFLOW.index(VERIFY) < WORKFLOW.index("Submit canonical URLs")

CURL = r'''#!/usr/bin/env python3
import json,os,sys
from pathlib import Path
args=sys.argv[1:]
url=args[-1]
assert url.startswith("https://www.pilot-desk.com/") and "-o" in args and "-w" in args, args
name=url.split("/")[-1].split("?")[0]
kind="revision" if name=="deploy-commit.txt" else "key" if name.endswith(".txt") else "sitemap"
if kind=="revision":
    assert "Cache-Control: no-cache" in args
log=Path(os.environ["CALLS"])
calls=log.read_text().splitlines() if log.exists() else []
index=sum(1 for call in calls if call!="sleep")
with log.open("a") as f: f.write(kind+"\n")
fixtures=json.loads(os.environ["FIXTURES"])
expected,status,body=fixtures[index]
assert kind==expected,(kind,expected)
if status=="transport": sys.exit(7)
if status=="partial429":
    print(429,end=""); sys.exit(18)
Path(args[args.index("-o")+1]).write_text(body)
print(status,end="")
'''

def run(step_name, event, fixtures):
    with TemporaryDirectory() as tmp:
        p=Path(tmp)
        for name,script in {"curl":CURL,"sleep":'#!/bin/bash\nprintf "sleep\\n" >> "$CALLS"\n'}.items():
            f=p/name
            f.write_text(script)
            f.chmod(0o755)
        env={**os.environ,"PATH":tmp+":"+os.environ["PATH"],"GITHUB_EVENT_NAME":event,
             "GITHUB_SHA":SHA,"GITHUB_OUTPUT":str(p/"output"),"CALLS":str(p/"calls"),"FIXTURES":json.dumps(fixtures)}
        result=subprocess.run(["bash","-e","-o","pipefail","-c",command(step_name)],env=env,capture_output=True,text=True)
        calls=(p/"calls").read_text().splitlines()
        outputs=dict(line.split("=",1) for line in (p/"output").read_text().splitlines()) if (p/"output").exists() else {}
        return result.returncode,calls,outputs,result.stdout+result.stderr

R=("revision",200,SHA); K=("key",200,KEY); S=("sitemap",200,GOOD_SITEMAP)
OLD=("revision",200,"old"); WRONG=("key",200,"wrong")
def check(name,step_name,event,fixtures,expected_calls,ready=None,mode=None,rc=0,limited=False):
    actual,calls,out,log=run(step_name,event,fixtures)
    assert (actual,calls)==(rc,expected_calls),(name,actual,calls,log)
    if ready is not None:
        assert out=={"ready":str(ready).lower(),"payload_mode":mode},(name,out,log)
    if limited: assert "rate-limited" in log, (name,log)

check("push",GATE,"push",[R,K,S],["revision","key","sitemap"],True,"local")
check("delay",GATE,"push",[OLD,R,K,S],["revision","sleep","revision","key","sitemap"],True,"local")
check("unpublished",GATE,"push",[OLD]*20,["revision","sleep"]*19+["revision"],False,"local")
check("revision rate limit",GATE,"push",[("revision",429,"limit")],["revision"],False,"local",limited=True)
check("partial-body rate limit",GATE,"push",[("revision","partial429","limit")],["revision"],False,"local",limited=True)
check("key rate limit",GATE,"push",[R,("key",429,"limit")],["revision","key"],False,"local",limited=True)
check("sitemap rate limit",GATE,"push",[R,K,("sitemap",429,"limit")],["revision","key","sitemap"],False,"local",limited=True)
check("wrong key retry",GATE,"push",[R,WRONG,R,K,S],["revision","key","sleep","revision","key","sitemap"],True,"local")
check("transport retry",GATE,"push",[("revision","transport",""),R,K,S],["revision","sleep","revision","key","sitemap"],True,"local")
check("scheduled",GATE,"schedule",[K,S],["key","sitemap"],True,"live")
check("manual",GATE,"workflow_dispatch",[K,S],["key","sitemap"],True,"live")
check("scheduled key rate limit",GATE,"schedule",[("key",429,"limit")],["key"],False,"local",limited=True)
check("scheduled sitemap rate limit",GATE,"schedule",[K,("sitemap",429,"limit")],["key","sitemap"],False,"local",limited=True)
check("scheduled wrong body",GATE,"schedule",[K,("sitemap",200,"<html>challenge</html>")],["key","sitemap"],False,"local")
check("verify key",VERIFY,"push",[K],["key"])
check("verify key rate limit",VERIFY,"push",[("key",429,"limit")],["key"],rc=1,limited=True)
check("verify late rate limit",VERIFY,"push",[("key",404,"missing"),("key",429,"limit")],["key","sleep","key"],rc=1,limited=True)
check("verify unavailable",VERIFY,"push",[WRONG]*10,["key","sleep"]*9+["key"],rc=1)
print("IndexNow preflight: 18 offline shell scenarios passed; 429 stops immediately, readiness gates and deployment checks remain intact.")
