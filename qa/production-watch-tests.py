"""Run the workflow's embedded Bash against local HTTP/transport fixtures."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import os
import re
import subprocess
import sys
import textwrap

workflow = Path(sys.argv[1] if len(sys.argv) > 1 else ".github/workflows/production-watch.yml").read_text()
probe = textwrap.dedent(workflow.split("        run: |\n", 1)[1].split("\n      - name:", 1)[0])
publisher = "google.com, pub-2325772529624834, DIRECT, f08c47fec0942fa0"
mock = """#!/usr/bin/env python3
import json, os, sys
from pathlib import Path
args = sys.argv[1:]
assert not any(a.startswith('--retry') for a in args), 'No automatic HTTP retries in a rate-sensitive sweep'
url = args[-1]
log = Path(os.environ['CALL_LOG'])
offset = len(log.read_text().splitlines()) if log.exists() else 0
with log.open('a') as fp:
    print(url, file=fp)
responses = json.loads(os.environ['RESPONSES'])
status, body, headers = responses.get(str(offset), [200, os.environ['PUBLISHER'], ''])
if body is not None:
    Path(args[args.index('-o') + 1]).write_text(body)
if '-D' in args:
    Path(args[args.index('-D') + 1]).write_text(headers)
print(f'{abs(status):03d}', end='')
sys.exit(28 if status < 0 else 0)
"""


def run(responses):
    with TemporaryDirectory() as tmp:
        path = Path(tmp)
        curl = path / 'curl'
        curl.write_text(mock)
        curl.chmod(0o755)
        sleep = path / 'sleep'
        sleep.write_text("""#!/bin/bash
[[ "$1" == 2 ]] || exit 1
printf "%s\\n" "$1" >> "$SLEEP_LOG"
""")
        sleep.chmod(0o755)
        env = {**os.environ, 'PATH': tmp + ':' + os.environ['PATH'],
               'GITHUB_OUTPUT': str(path / 'out'), 'GITHUB_STEP_SUMMARY': str(path / 'summary'), 'CALL_LOG': str(path / 'calls'),
               'RESPONSES': json.dumps(responses), 'PUBLISHER': publisher, 'SLEEP_LOG': str(path / 'sleep-log')}
        result = subprocess.run(['bash', '-e', '-o', 'pipefail', '-c', probe],
                                env=env, capture_output=True, text=True, check=False)
        output = (path / 'out').read_text() if (path / 'out').exists() else ''
        summary = (path / 'summary').read_text() if (path / 'summary').exists() else ''
        pauses = (path / 'sleep-log').read_text().splitlines() if (path / 'sleep-log').exists() else []
        return result, output, summary, (path / 'calls').read_text().splitlines(), pauses


def expect(name, responses, actionable, calls, status, required=(), forbidden=(), summary_required=(), quota=False):
    result, output, summary, urls, pauses = run(responses)
    assert result.returncode == status, (name, result)
    assert len(urls) == calls, (name, urls)
    assert pauses == ['2'] * (calls - 1), (name, pauses)
    if calls > 1:
        assert urls[1] == 'https://www.pilot-desk.com/route-planner.html', (name, urls)
    assert all(s in summary for s in summary_required), (name, summary)
    assert f'Attempted: {calls} of 12 URLs' in summary, (name, summary)
    assert output == f'actionable_failure={str(actionable).lower()}\nquota_exhausted={str(quota).lower()}\n', (name, output)
    assert all(s in result.stdout for s in required), (name, result.stdout)
    assert all(s not in result.stdout for s in forbidden), (name, result.stdout)


expect('replay all-429 production sweep', {i: (429, 'rate limited', '') for i in range(12)}, False, 1, 1,
       ('429 https://www.pilot-desk.com/', 'inconclusive'), ('publisher record missing',),
       ('Inconclusive (rate-limited)', 'Passed: 0; failed: 0; rate-limited: 1; not attempted: 11', 'Visitor impact is unknown.'))
expect('healthy site', {}, False, 12, 0, summary_required=('All response checks passed', 'Passed: 12; failed: 0; rate-limited: 0; not attempted: 0'))
expect('ads rate limit is not missing publisher', {8: (429, 'rate limited', 'HTTP/2 429\nRetry-After: 30\ncf-ray: example\n')},
       False, 9, 1, ('Retry-After: 30', 'cf-ray: example'), ('publisher record missing',),
       ('Inconclusive (rate-limited)', 'Passed: 8; failed: 0; rate-limited: 1; not attempted: 3'))
expect('apex redirect rate limit ignores redirect headers',
       {9: (429, 'rate limited', 'HTTP/2 308\nRetry-After: 5\ncf-ray: redirect\nserver: redirect-host\nx-vercel-id: redirect-id\n\nHTTP/2 429\ncf-ray: final\nserver: cloudflare\n')},
       False, 10, 1, ('cf-ray: final', 'server: cloudflare'), ('Retry-After: 5', 'cf-ray: redirect', 'server: redirect-host', 'x-vercel-id: redirect-id', 'publisher record missing'))
expect('missing record on successful fetch', {8: (200, 'some other record', '')},
       True, 12, 1, ('publisher record missing',))
expect('empty response is a failed check', {8: (200, '', '')},
       True, 12, 1, ('empty response',), ('publisher record missing',))
expect('billing error', {0: (402, 'host disabled', '')}, True, 12, 1, ('402 ',))
expect('server error on ads', {8: (503, 'server error', '')}, True, 12, 1, ('503 ',), ('publisher record missing',))
expect('transport failure cannot reuse prior body', {8: (-200, None, '')},
       True, 12, 1, ('000 ',), ('publisher record missing',))
expect('planner failure is independently identified', {1: (503, 'unavailable', '')}, True, 12, 1, ('503 https://www.pilot-desk.com/route-planner.html',),
       summary_required=('Failed response checks', 'Passed: 11; failed: 1; rate-limited: 0; not attempted: 0'))
expect('earlier failure survives rate limit', {0: (503, 'unavailable', ''), 1: (429, 'limited', '')},
       True, 2, 1, ('503 ', '429 '), summary_required=('Failed response checks', 'Passed: 0; failed: 1; rate-limited: 1; not attempted: 10'))
# Reproduce the title, visible code and plan-limit wording observed in the
# Dec. 22 public Chrome error; this is a deterministic fixture, not a saved body.
quota_page = """<!doctype html><html><head><title>
    This website has been temporarily rate limited | www.pilot-desk.com | Cloudflare
    </title></head><body><h2>Error <span>1027</span></h2>
    You cannot access this site because the owner has reached their
    plan limits. Check back later once traffic has gone down.
    </body></html>"""
cf_headers = 'HTTP/2 429\r\ncf-ray: fixture-ray\r\nServer: cloudflare\r\n'
quota_summary = ('Cloudflare Workers quota exhausted', 'Cloudflare Error 1027 at',
                 'remaining checks stopped', 'Other URLs were not verified')
expect('confirmed Workers quota outage stops at home', {0: (429, quota_page, cf_headers)}, True, 1, 1,
       ('Error 1027: plan quota exhausted', 'cf-ray: fixture-ray'), ('publisher record missing', 'inconclusive'),
       quota_summary + ('Passed: 0; failed: 1; rate-limited: 0; not attempted: 11',), quota=True)
expect('quota on ads must never claim publisher missing', {8: (429, quota_page, cf_headers)}, True, 9, 1,
       ('Error 1027: plan quota exhausted',), ('publisher record missing',),
       quota_summary + ('Passed: 8; failed: 1; rate-limited: 0; not attempted: 3',), quota=True)
expect('earlier outage plus known quota', {0: (503, 'server error', ''),1: (429, quota_page, cf_headers)}, True, 2, 1,
       ('503 ', 'Error 1027: plan quota exhausted'), summary_required=quota_summary +
       ('Passed: 0; failed: 2; rate-limited: 0; not attempted: 10',), quota=True)
expect('Cloudflare generic rate limit is not quota', {0: (429, quota_page.replace('1027','1015'), cf_headers)}, False, 1, 1,
       ('inconclusive',), ('plan quota exhausted',), ('Inconclusive (rate-limited)',))
expect('unbranded quota text is insufficient', {0: (429, quota_page, 'HTTP/2 429\nserver: other\n')}, False, 1, 1,
       ('inconclusive',), ('plan quota exhausted',))
expect('1027 does not match a longer code', {0: (429, quota_page.replace('1027','10270'), cf_headers)}, False, 1, 1,
       ('inconclusive',), ('plan quota exhausted',))
expect('quota without explicit plan limit wording is unconfirmed', {0: (429, quota_page.replace('plan limits','policy'), cf_headers)}, False, 1, 1,
       ('inconclusive',), ('plan quota exhausted',))
expect('documentation mentioning code is not the branded error page',
       {0: (429, quota_page.replace('This website has been temporarily rate limited','Troubleshooting quota errors'), cf_headers)},
       False, 1, 1, ('inconclusive',), ('plan quota exhausted',))
expect('redirect CF ray is not final branding', {0: (429, quota_page, 'HTTP/2 308\ncf-ray: old\n\nHTTP/2 429\nserver: other\n')},
       False, 1, 1, ('inconclusive',), ('plan quota exhausted','cf-ray: old'))
assert "if: failure() && steps.probe.outputs.actionable_failure == 'true'" in workflow
assert "PROBE_QUOTA_EXHAUSTED: ${{ steps.probe.outputs.quota_exhausted }}" in workflow
assert "Cloudflare Workers Error 1027: the checked production URL is unavailable" in workflow
assert re.search(r'name: Close production-health issue after recovery\n\s+if: success\(\)', workflow)
# Exercise the actual issue-opening script against an in-memory GitHub mock.
# No API request is made and no fixture text is written to real issues.
issue_script = textwrap.dedent(workflow.split("      - name: Open or update production-health issue", 1)[1]
                               .split("          script: |\n", 1)[1].split("\n      - name:", 1)[0])
node_harness = r"""
const assert = require('node:assert/strict');
const AsyncFunction = Object.getPrototypeOf(async function() {}).constructor;
const script = new AsyncFunction('github', 'context', process.env.ISSUE_SCRIPT);
const title = '[automation] PilotDesk production health failure';
const context = { serverUrl:'https://github.invalid', repo:{owner:'fixture',repo:'pd'}, runId:17 };
(async () => {
  for (const quota of [true,false]) {
    for (const existing of [true,false]) {
      process.env.PROBE_QUOTA_EXHAUSTED = String(quota);
      const calls = [];
      const github = {rest:{issues:{
        listForRepo:async () => ({data:existing?[{title,number:8}]:[]}),
        create:async value => calls.push(['create',value]),
        createComment:async value => calls.push(['comment',value])
      }}};
      await script(github,context);
      assert.equal(calls.length,1);
      const [action,payload]=calls[0];
      assert.equal(action,existing?'comment':'create');
      assert.equal(payload.body.includes('Cloudflare Workers Error 1027'),quota);
      assert.ok(payload.body.includes('https://github.invalid/fixture/pd/actions/runs/17'));
      if (existing) assert.equal(payload.issue_number,8);
      else assert.equal(payload.title,title);
    }
  }
})().catch(error=>{console.error(error); process.exitCode=1});
"""
subprocess.run(['node','-e',node_harness], env={**os.environ,'ISSUE_SCRIPT':issue_script}, check=True)
print('Production watch: twenty probe fixtures, four issue-script fixtures, summary counts and issue open/recovery gates passed.')
