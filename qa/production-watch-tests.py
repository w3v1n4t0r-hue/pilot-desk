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


def expect(name, responses, actionable, calls, status, required=(), forbidden=(), summary_required=()):
    result, output, summary, urls, pauses = run(responses)
    assert result.returncode == status, (name, result)
    assert len(urls) == calls, (name, urls)
    assert pauses == ['2'] * (calls - 1), (name, pauses)
    if calls > 1:
        assert urls[1] == 'https://www.pilot-desk.com/route-planner.html', (name, urls)
    assert all(s in summary for s in summary_required), (name, summary)
    assert f'Attempted: {calls} of 12 URLs' in summary, (name, summary)
    assert output == f'actionable_failure={str(actionable).lower()}\n', (name, output)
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
assert "if: failure() && steps.probe.outputs.actionable_failure == 'true'" in workflow
assert re.search(r'name: Close production-health issue after recovery\n\s+if: success\(\)', workflow)
print('Production watch: eleven probe fixtures, summary counts and issue open/recovery gates passed.')
