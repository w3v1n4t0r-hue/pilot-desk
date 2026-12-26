import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const navlog=createRequire(import.meta.url)('../assets/navlog-core.js');

const code=fs.readFileSync('assets/route-save.js','utf8');
function fixture(){
 const elements=new Map(), events=new Map(), records=new Map(), storage=new Map();
 const check={calls:0};let pending=[], writes=0, failedWrite=false;
 const el=(id,value='')=>{
  if(!elements.has(id))elements.set(id,{value,hidden:true,disabled:false,addEventListener(type,fn){this[type]=fn},append(){}});
  return elements.get(id);
 };
 for(const [id,value] of Object.entries({'#rpRoute':'KGFK KFAR','#rpTas':'110','#rpBurn':'0','#rpWindDir':'270','#rpWindSpeed':'0','#rpVariation':'0','#rpAircraft':'','#rpChartLayer':'sectional'}))el(id,value);
 const document={readyState:'complete',querySelector:id=>id==='#rpSaveFlight'&&!elements.has(id)?null:el(id),
  createElement:()=>({set innerHTML(_){el('#rpSaveFlight');el('#pdReviewFlight')}}),
  addEventListener:(type,fn)=>events.set(type,fn)};
 const localStorage={getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key)};
 const location=new URL('https://pd.test/route-planner.html');
 const window={PilotDeskNavlog:navlog,PilotDeskFlights:{list:()=>[...records.values()],get:id=>records.get(id),upsert(f){if(failedWrite)throw Error('storage');writes++;records.set(f.id,f)}},
  PilotDeskProAccess:{canCreate(){check.calls++;return new Promise(resolve=>{pending.push(resolve)})}},
  PilotDeskRoutePlanner:{isPracticeRoute:()=>false}};
 let ids=0;
 vm.runInNewContext(code,{document,window,localStorage,location,history:{replaceState(_state,_title,url){location.href=url.href}},
  crypto:{randomUUID:()=>String(++ids)},URL,URLSearchParams,setTimeout});
 return{records,check,button:el('#rpSaveFlight'),el,location,resolve:value=>{assert(pending.length>0,'a save must actually request eligibility');pending.splice(0).forEach(fn=>fn(value))},
  importRoute:()=>events.get('pilotdesk:route-imported')(),writes:()=>writes,failWrite:value=>{failedWrite=value}};
}

const f=fixture();
const first=f.button.click(), second=f.button.click();
f.resolve(true);
await Promise.all([first,second]);
assert.equal(f.records.size,1,'a rapid double click must not create a duplicate flight');
assert.equal(f.check.calls,1);
assert.equal(f.button.disabled,false);
assert.equal(f.location.searchParams.get('flight'),'1');
assert.equal(f.el('#pdReviewFlight').href,'/flight-brief.html?id=1');
assert.equal(f.el('#pdReviewFlight').hidden,false);
f.el('#rpTas').value='123';await f.button.click();
assert.equal(f.writes(),2);assert.equal(f.records.get('1').tas,123);assert.equal(f.records.get('1').burn,0);

const incomplete=fixture();incomplete.el('#rpBurn').value='';await incomplete.button.click();
assert.equal(incomplete.records.size,0);assert.equal(incomplete.check.calls,0);assert.match(incomplete.el('#rpStatus').textContent,/Fuel burn/);
assert.equal(incomplete.button.disabled,false);incomplete.el('#rpBurn').value='0';const repaired=incomplete.button.click();incomplete.resolve(true);await repaired;
assert.equal(incomplete.records.get('1').burn,0);

const denied=fixture();const blocked=denied.button.click();assert.equal(denied.button.disabled,true);
denied.resolve(false);await blocked;assert.equal(denied.records.size,0);assert.equal(denied.button.disabled,false);
const retry=denied.button.click();denied.resolve(true);await retry;assert.equal(denied.records.size,1);

const changed=fixture();const obsolete=changed.button.click();changed.importRoute();changed.el('#rpRoute').value='KMSP KSTP';
changed.resolve(true);await obsolete;assert.equal(changed.records.size,0);
assert.equal(changed.location.searchParams.has('flight'),false);assert.equal(changed.button.disabled,false);
assert.equal(changed.el('#pdReviewFlight').hidden,true);
const replacement=changed.button.click();changed.resolve(true);await replacement;
assert.equal([...changed.records.values()][0].route,'KMSP KSTP');

const unavailable=fixture();unavailable.failWrite(true);const failing=unavailable.button.click();unavailable.resolve(true);await failing;
assert.equal(unavailable.button.disabled,false);assert.match(unavailable.el('#rpStatus').textContent,/Could not save/);
unavailable.failWrite(false);const recovered=unavailable.button.click();unavailable.resolve(true);await recovered;
assert.equal(unavailable.records.size,1);
console.log('Route save: double click, update, quota retry, route import, and storage recovery passed.');
