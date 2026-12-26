import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
const base={id:'fixture',name:'Fictional classroom profile',emptyWeight:'',emptyArm:'',wbStations:'Dummy load, 200, 80',wbEnvelope:'70,100\n90,100\n90,300\n70,300'};
try {
 for(const width of [320,390,1366]){
  const page=await browser.newPage({viewport:{width,height:900}}),errors=[];
  page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.hostname!=='pd.test')return route.abort();
   if(/^\/assets\/supabase-client(?:\.[0-9a-f]+)?\.js$/.test(u.pathname))return route.fulfill({contentType:'application/javascript',body:'export async function getPilotDeskClient(){return {auth:{getSession:async()=>({data:{session:{access_token:"fixture",user:{}}}}),onAuthStateChange:()=>({})}}}'});
   const mapped=u.pathname==='/calculators/weight-balance-builder/'?'/weight-balance.html':u.pathname+(u.pathname.endsWith('/')?'index.html':'');
   const file=path.resolve(root,'.'+mapped);
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404});
   return route.fulfill({path:file,contentType:/\.(js|mjs)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined});
  });
  await page.addInitScript(profile=>{if(!localStorage.getItem('pd-aircraft')){localStorage.setItem('pd-aircraft',JSON.stringify([profile]));localStorage.setItem('pd-aircraft-active',profile.id)}},base);
  await page.goto('https://pd.test/calculators/weight-balance-builder/');
  await page.waitForFunction(()=>!!window.PilotDeskWB);
  const state=()=>page.evaluate(()=>window.PilotDeskWB.getState());
  const totals=()=>page.evaluate(()=>window.PilotDeskWB.totals());
  const invalid=async()=>{
   const t=await totals();assert.equal(t.departure.ok,false);assert.equal(t.landing.ok,false);
   assert.equal(await page.locator('#wbDepW').textContent(),'—');assert.equal(await page.locator('#wbLdgW').textContent(),'—');
   assert.equal(await page.locator('#wbDepEnvelope').textContent(),'Unable to evaluate');
   assert.equal(await page.locator('#wbLdgEnvelope').getAttribute('data-state'),'');
  };
  const load=async profile=>{
   await page.evaluate(p=>localStorage.setItem('pd-aircraft',JSON.stringify([p])),profile);
   await page.locator('#wbLoadProfile').click();
   await page.waitForTimeout(100);
  };
  const repair=async(w,a)=>{
   await page.locator('#wbVisualBEWWeight').fill(w);
   await page.locator('#wbVisualBEWArm').fill(a);
  };
  assert.deepEqual((await state()).rows.map(({name,dep,ldg,arm})=>[name,dep,ldg,arm]),[['Basic Empty Weight','','',''],['Dummy load','200','200','80']]);
  await invalid();
  await page.evaluate(()=>{window.PilotDeskSavedCalculations={save:async()=>{window.testSaveCalled=true;return {ok:true}}};window.testSaveCalled=false});
  await page.locator('#wbSaveAccount').evaluate(e=>e.click());
  assert.equal(await page.evaluate(()=>window.testSaveCalled),false);
  // Repair in the visual cabin editor. Exact zero arm is intentional.
  await repair('1000','0');
  let t=await totals();assert.equal(t.departure.W,1200);assert.equal(t.departure.cg,16000/1200);
  await page.locator('#wbVisualBEWArm').fill('');await invalid();
  // Partial legacy field remains visible; no stale value from the previous profile.
  await load({...base,emptyWeight:'1000',emptyArm:''});
  assert.deepEqual((await state()).rows[0].dep,'1000');assert.equal((await state()).rows[0].arm,'');
  assert.equal(await page.locator('#wbVisualBEWWeight').inputValue(),'1000');assert.equal(await page.locator('#wbVisualBEWArm').inputValue(),'');
  await invalid();
  await load({...base,emptyWeight:'',emptyArm:'0'});assert.equal((await state()).rows[0].arm,'0');await invalid();
  await load({...base,emptyWeight:'0',emptyArm:'80'});await invalid();
  await load({...base,emptyWeight:'1000',emptyArm:'80',wbStations:'Dummy load, 200, 80\nMalformed, 50\n, 60, 80\nExtra, 20, 80, surprise'});
  assert.equal((await state()).rows.length,5);await invalid();
  assert.equal((await state()).rows[2].arm,'');assert.equal((await state()).rows[3].name,'');assert.equal((await state()).rows[4].arm,'');
  await page.waitForTimeout(350);await page.reload();await page.waitForFunction(()=>!!window.PilotDeskWB);
  assert.equal((await state()).rows[3].name,'');await invalid();
  await load({...base,emptyWeight:'1000',emptyArm:'80',wbStations:'Pilot, 200, 80\nFuel, 0, 80\nZero arm, 0, 0',wbEnvelope:'70,1000\n90,1000\n90,1300\n70,1300'});
  t=await totals();assert.equal(t.departure.W,1200);assert.equal(t.departure.cg,80);assert.equal(t.landing.W,1200);
  assert.equal(await page.locator('#wbDepEnvelope').textContent(),'Inside entered envelope');
  // Clearing a visual station arm/weight must clear the actual table, not leave a prior result.
  const pilotW=page.getByLabel('Pilot weight in pounds',{exact:true}),pilotA=page.getByLabel('Pilot arm in inches',{exact:true});
  assert.equal(await pilotW.inputValue(),'200');assert.equal(await pilotA.inputValue(),'80');
  await pilotW.fill('');await invalid();
  await pilotW.fill('200');assert.equal((await totals()).departure.W,1200);
  await pilotA.fill('');await invalid();
  await pilotA.fill('80');assert.equal((await totals()).departure.cg,80);
  await page.evaluate(()=>{window.PilotDeskSavedCalculations={save:async input=>{window.testSaveInput=input;return {ok:true}}}});
  await page.locator('#wbSaveAccount').evaluate(e=>e.click());
  await page.waitForFunction(()=>window.testSaveInput?.result?.departureWeight===1200);
  // Save immediately after editing the boundary, within the same JS event
  // turn. No debounced stale prior polygon may be used for the new input.
  const outsideText='10,1000\n20,1000\n20,1300\n10,1300';
  const changeAndSave=async text=>page.evaluate(v=>{
   window.testSaveInput=null;
   const el=document.querySelector('#wbEnvelope');
   el.value=v;el.dispatchEvent(new Event('input',{bubbles:true}));
   document.querySelector('#wbSaveAccount').click();
   return {status:document.querySelector('#wbDepEnvelope').textContent,landing:document.querySelector('#wbLdgEnvelope').textContent,saved:window.testSaveInput,hint:document.querySelector('#wbEnvelopeHint').textContent};
  },text);
  const changed=await changeAndSave(outsideText);
  assert.equal(changed.status,'Outside entered envelope');
  assert.equal(changed.landing,'Outside entered envelope');
  assert.equal(changed.saved.inputs.envelopeText,outsideText);
  assert.deepEqual(changed.saved.result.outsideEnvelope,{departure:true,landing:true});
  for(const malformed of ['80,1200\n80,1200\n80,1200','30,1000\n50,1500\n30,1500\n50,1000','70,1000\n90,1000\n90,1300,extra\n70,1300']){
   const r=await changeAndSave(malformed);
   assert.equal(r.status,'Unable to evaluate entered envelope');assert.equal(r.landing,r.status);
   assert.match(r.hint,/not applied/i);assert.equal(r.saved,null);
   assert.equal((await totals()).departure.W,1200,'loading arithmetic remains available');
  }
  const cleared=await changeAndSave('');
  assert.equal(cleared.status,'No envelope entered');assert.equal(cleared.saved.result.envelopeChecked,false);assert.equal(cleared.saved.result.outsideEnvelope,null);
  // The exact valid closed perimeter is accepted after an invalid edit.
  const closed='70,1000\n90,1000\n90,1300\n70,1300\n70,1000';
  const repaired=await changeAndSave(closed);
  assert.equal(repaired.status,'Inside entered envelope');assert.equal(repaired.saved.result.envelopeChecked,true);
  assert.deepEqual(repaired.saved.result.outsideEnvelope,{departure:false,landing:false});
  // Restore an old scenario whose envelope was invalid, but preserve its
  // historical text and allow arithmetic without inventing a boundary.
  const oldEnvelope={version:2,name:'Legacy invalid envelope',profileId:'fixture',rows:(await state()).rows,envelopeText:'80,1200\n80,1200\n80,1200'};
  await page.evaluate(d=>localStorage.setItem('pd-wb-v2-scenarios',JSON.stringify([{...d,id:'bad-envelope',savedAt:Date.now()}])),oldEnvelope);
  await page.locator('#wbOpenScenarios').click();await page.locator('[data-wb-open="bad-envelope"]').click();
  assert.equal(await page.locator('#wbDepEnvelope').textContent(),'Unable to evaluate entered envelope');
  assert.equal((await state()).envelopeText,oldEnvelope.envelopeText);
  assert.equal((await totals()).departure.W,1200);
  // Reopening old profile-derived drafts without a basic row must no longer show the old partial result.
  const legacy={version:2,name:'Legacy partial',profileId:'fixture',rows:[{id:'old',name:'Dummy load',dep:'200',ldg:'200',arm:'80'}],envelopeText:base.wbEnvelope};
  await page.evaluate(d=>{localStorage.setItem('pd-wb-v2-scenarios',JSON.stringify([{...d,id:'legacy',savedAt:Date.now()}]))},legacy);
  await page.locator('#wbOpenScenarios').click();
  await page.locator('[data-wb-open="legacy"]').click();
  await invalid();assert.equal((await state()).rows[0].name,'Basic Empty Weight');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('pd-wb-v2-scenarios'))[0].rows.length),1);
  // Use context-level init before scripts to emulate a previously saved incomplete draft.
  await page.addInitScript(d=>{localStorage.setItem('pd-wb-v2-draft',JSON.stringify(d));},legacy);
  await page.reload();await page.waitForFunction(()=>!!window.PilotDeskWB);
  await invalid();assert.equal((await state()).rows[0].dep,'');
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log('PASS W&B profile completeness, visual repair, current/invalid CG boundaries, legacy reload and account-save guard at 320/390/1366.');
} finally {await browser.close();}
