import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

// Test the actual workflow shell, not a provider name or simulated rewrite.
// The fixture curl and sleep keep the entire release-gate check offline.
const names=['Wait for the Cloudflare production revision','Build IndexNow payload','Verify key is live','Submit canonical URLs'];
const requiredIf="(steps.submitted.outputs.cache-hit != 'true' || github.event_name == 'workflow_dispatch') && steps.deploy.outputs.ready == 'true'";
const fixtureCurl=String.raw`#!/bin/bash
set -eu
for url in "$@"; do :; done
case "$url" in
  "https://www.pilot-desk.com/deploy-commit.txt?revision=$GITHUB_SHA")
    kind=revision; body="$FIXTURE_REVISION"; code="$FIXTURE_REVISION_CODE";;
  "https://www.pilot-desk.com/$FIXTURE_KEY.txt")
    kind=key; body="$FIXTURE_KEY_BODY"; code=200;;
  "https://www.pilot-desk.com/sitemap.xml")
    kind=sitemap; body="$FIXTURE_SITEMAP"; code=200;;
  *) echo "Unexpected fixture URL" >&2; exit 91;;
esac
printf '%s\n' "$kind" >> "$CALLS"
output=
status=false
while [ "$#" -gt 0 ]; do
  case "$1" in
    -o) output="$2"; shift 2;;
    -w) status=true; shift 2;;
    *) shift;;
  esac
done
if [ "$code" = transport ]; then exit 7; fi
if [ "$status" = true ]; then
  [ -n "$output" ] || exit 92
  printf '%s' "$body" > "$output"
  printf '%s' "$code"
elif [ "$code" = 200 ]; then
  printf '%s' "$body"
else
  exit 22
fi
`;

function step(workflow,name){
 const start=workflow.indexOf('      - name: '+name+'\n');
 assert.ok(start>=0,'Missing release step: '+name);
 const block=workflow.slice(start).split('\n      - name:',2)[0];
 return {start,block};
}
function fixture(command,key,event,changes={},expectedStatus=0){
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pd-indexnow-gate-'));
 try{
  const out=path.join(tmp,'output'),calls=path.join(tmp,'calls'),sha='a'.repeat(40);
  fs.writeFileSync(path.join(tmp,'curl'),fixtureCurl,{mode:0o755});
  fs.writeFileSync(path.join(tmp,'sleep'),'#!/bin/bash\nexit 0\n',{mode:0o755});
  const env={...process.env,PATH:tmp+path.delimiter+process.env.PATH,GITHUB_EVENT_NAME:event,GITHUB_SHA:sha,GITHUB_OUTPUT:out,CALLS:calls,
   FIXTURE_REVISION:sha,FIXTURE_REVISION_CODE:'200',FIXTURE_KEY:key,FIXTURE_KEY_BODY:key,FIXTURE_SITEMAP:'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>',...changes};
  const result=spawnSync('bash',['-e','-o','pipefail','-c',command],{env,encoding:'utf8',timeout:15000});
  assert.equal(result.status,expectedStatus,result.error?.message||result.stderr||result.stdout);
  const output=fs.existsSync(out)?Object.fromEntries(fs.readFileSync(out,'utf8').trim().split('\n').map(line=>line.split('='))):{};
  return {output,calls:fs.readFileSync(calls,'utf8').trim().split('\n')};
 }finally{fs.rmSync(tmp,{force:true,recursive:true})}
}

export function verifyIndexNowGate(workflow,key){
 const steps=names.map(name=>step(workflow,name));
 assert.ok(steps.every((s,i)=>i===0||s.start>steps[i-1].start),'Deployment, payload, key verification and submission must run in that order');
 for(const [i,{block}] of steps.entries()){
  assert.ok(!/always\(\)|continue-on-error\s*:/i.test(block),'Do not bypass previous gate failures: '+names[i]);
  if(i>0){
   const condition=block.match(/^\s{8}if:\s*(.*?)\s*$/m)?.[1];
   assert.equal(condition,requiredIf,'Release readiness and cache gate required: '+names[i]);
  }
 }
 assert.match(steps[0].block,/^\s{8}id:\s*deploy\s*$/m);
 const shell=block=>block.split('        run: |\n',2)[1]?.split('\n').map(line=>line.replace(/^ {10}/,'')).join('\n');
 const gate=shell(steps[0].block),verify=shell(steps[2].block);
 assert.ok(gate&&verify,'Missing actual deployment/key gate shell');
 const good=fixture(gate,key,'push');
 assert.deepEqual(good.output,{ready:'true',payload_mode:'local'});
 assert.deepEqual(good.calls,['revision','key','sitemap']);
 const stale=fixture(gate,key,'push',{FIXTURE_REVISION:'older'});
 assert.deepEqual(stale.output,{ready:'false',payload_mode:'local'});
 assert.ok(stale.calls.length>0&&stale.calls.every(c=>c==='revision'),'Stale production revision must not pass to key/sitemap checks');
 const unavailable=fixture(gate,key,'push',{FIXTURE_REVISION_CODE:'transport'});
 assert.deepEqual(unavailable.output,{ready:'false',payload_mode:'local'});
 assert.ok(unavailable.calls.every(c=>c==='revision'));
 for(const event of ['schedule','workflow_dispatch']){
  const live=fixture(gate,key,event);
  assert.deepEqual(live.output,{ready:'true',payload_mode:'live'});
  assert.deepEqual(live.calls,['key','sitemap']);
 }
 const wrongKey=fixture(gate,key,'schedule',{FIXTURE_KEY_BODY:'wrong'});
 assert.deepEqual(wrongKey.output,{ready:'false',payload_mode:'local'});
 const invalidMap=fixture(gate,key,'schedule',{FIXTURE_SITEMAP:'<html>Unavailable</html>'});
 assert.deepEqual(invalidMap.output,{ready:'false',payload_mode:'local'});
 const verified=fixture(verify,key,'push');
 assert.deepEqual(verified.calls,['key']);
 const keyMissing=fixture(verify,key,'push',{FIXTURE_KEY_BODY:'wrong'},1);
 assert.ok(keyMissing.calls.length>0&&keyMissing.calls.every(c=>c==='key'));
 return 9;
}
