import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist'),origin='https://pd.test';
const real={id:'real',name:'Original flight',route:'KGFK KFAR',date:'2026-12-10',notes:'Original notes',lastReviewedAt:100,createdAt:1,updatedAt:100};
const external={id:'external',name:'Other tab flight',route:'KMSP KSTP',updatedAt:110};
const extra={id:'extra',name:'Other saved flight',route:'KDLH KBRD',updatedAt:120};
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
const widths=process.env.PILOTDESK_TEST_WIDTHS?.split(',').map(Number)||[320,390,1366];
try{
 for(const width of widths){
  const context=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block',reducedMotion:'reduce'});
  await context.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.hostname!=='pd.test')return route.abort();
   if(/^\/assets\/billing(?:\.[0-9a-f]+)?\.js$/.test(u.pathname))return route.fulfill({contentType:'application/javascript',body:'window.PilotDeskBilling={ready:Promise.resolve(),snapshot:()=>({isPro:false})};'});
   if(/^\/assets\/pro-access(?:\.[0-9a-f]+)?\.js$/.test(u.pathname))return route.fulfill({contentType:'application/javascript',body:`
     window.__flightGate={hold:true,pro:false,calls:[],pending:[],release(){this.hold=false;for(const f of this.pending.splice(0))f()}};
     window.PilotDeskProAccess={snapshot:async()=>({isPro:window.__flightGate.pro,limits:{savedFlights:3}}),canCreate:async(kind,count)=>{const g=window.__flightGate;g.calls.push(count);if(g.hold)await new Promise(r=>g.pending.push(r));return g.pro||count<3;},upgradeUrl:()=>'/pricing.html?from=saved-flights'};
   `});
   if(u.pathname.startsWith('/api/'))return route.fulfill({status:503,json:{error:'Local fixture only'}});
   const file=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
   return route.fulfill({path:file,contentType:/\.(mjs|js)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined});
  });
  const page=await context.newPage();page.setDefaultTimeout(7000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(real=>{if(sessionStorage.getItem('seed'))return;sessionStorage.setItem('seed','1');localStorage.setItem('pd-saved-flights',JSON.stringify([real]));},real);
  const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('pd-saved-flights')||'[]'));
  const write=records=>page.evaluate(records=>localStorage.setItem('pd-saved-flights',JSON.stringify(records)),records);
  const go=async()=>{await page.goto(origin+'/flights.html',{waitUntil:'domcontentloaded'});await page.locator('#savedFlights .pd-saved-flight-card').first().waitFor()};
  const gate=()=>page.waitForFunction(()=>window.__flightGate.pending.length>0);
  const release=()=>page.evaluate(()=>window.__flightGate.release());
  const fill=async(name)=>{await page.locator('#flightName').fill(name);await page.locator('#flightRoute').fill('KGFK KFAR')};
  const submit=()=>page.locator('#flightForm button[type=submit]').click();
  const setUp=async records=>{await write(records);await go()};
  const awaitStatus=pattern=>page.waitForFunction(pattern=>document.querySelector('#flightStatus').textContent.includes(pattern),pattern);
  const calls=()=>page.evaluate(()=>window.__flightGate.calls);
  const clickCopy=(kind='dup')=>page.locator('[data-'+kind+'="real"]').click();

  await go();const other=await context.newPage();await other.goto(origin+'/flights.html',{waitUntil:'domcontentloaded'});await fill('New flight');await submit();await gate();
  // Both ordinary disabled buttons and programmatic duplicate events must be guarded.
  assert.equal(await page.locator('#flightForm button[type=submit]').isDisabled(),true);
  assert.equal(await page.locator('[data-dup="real"]').isDisabled(),true);
  await page.locator('#flightForm').dispatchEvent('submit');
  await page.locator('[data-dup="real"]').dispatchEvent('click');
  assert.deepEqual(await calls(),[1],'one eligibility request for rapid mixed actions');
  await page.locator('#flightName').fill('Newer form text');
  // A second tab or planner write can occur while plan eligibility is unresolved.
  await other.evaluate(records=>localStorage.setItem('pd-saved-flights',JSON.stringify(records)),[external,real]);
  await page.locator('#savedFlights').getByRole('heading',{name:'Other tab flight',exact:true}).waitFor();
  assert.equal(await page.locator('[data-dup="real"]').isDisabled(),true,'rerendered controls remain disabled');
  await release();
  await awaitStatus('Your newer form changes are still here');
  let saved=await read();
  assert.equal(saved.length,3,'Intervening saved record must not be lost');
  assert.deepEqual(saved.find(f=>f.id==='external'),external);
  assert.deepEqual(saved.find(f=>f.id==='real'),real);
  assert.equal(saved.filter(f=>f.name==='New flight').length,1);
  assert.equal(await page.locator('#flightName').inputValue(),'Newer form text');
  assert.equal(await page.locator('#flightForm button[type=submit]').isDisabled(),false);
  assert.deepEqual(await calls(),[1,2]);
  const newId=saved.find(f=>f.name==='New flight').id;
  assert.equal(await page.locator('#flightId').inputValue(),newId);
  await submit();await awaitStatus('Flight saved locally and set active.');
  assert.equal((await read()).length,3);assert.equal((await read()).find(f=>f.id===newId).name,'Newer form text');
  await other.close();

  // An explicit Clear Form and new entry must not be attached to the earlier save.
  await setUp([real]);await fill('Prior save');await submit();await gate();
  await page.locator('#flightReset').click();await fill('Separate new draft');await release();
  await awaitStatus('Your current form is unchanged.');assert.equal(await page.locator('#flightId').inputValue(),'');
  assert.equal(await page.locator('#flightName').inputValue(),'Separate new draft');
  assert.equal((await read()).filter(f=>f.name==='Prior save').length,1);

  // New record uses the current count, not the count at the beginning of billing.
  await setUp([external,real]);await fill('Must not exceed Free limit');await submit();await gate();
  await write([extra,external,real]);await release();await awaitStatus('Your existing flights are unchanged.');
  assert.deepEqual(await read(),[extra,external,real]);
  assert.equal(await page.locator('#flightName').inputValue(),'Must not exceed Free limit');
  assert.deepEqual(await calls(),[2,3]);

  // Persistent count churn stops cleanly rather than spinning or using stale permission.
  await setUp([real]);await fill('Churning list');await submit();await gate();
  let changed=[external,real];
  for(const [i,records] of [changed,[extra,external,real],changed].entries()){
   await write(records);await page.evaluate(()=>window.__flightGate.pending.shift()());
   if(i<2)await page.waitForFunction(()=>window.__flightGate.pending.length>0);
  }
  await awaitStatus('Saved flights changed while checking the plan limit.');
  assert.deepEqual(await read(),changed);assert.equal(await page.locator('#flightName').inputValue(),'Churning list');
  assert.deepEqual(await calls(),[1,2,3]);assert.equal(await page.locator('#flightForm button[type=submit]').isDisabled(),false);

  // A delayed copy reads the current source and retains another view's arrival.
  await setUp([real]);await clickCopy('tomorrow');await gate();
  const revised={...real,notes:'Revised while waiting',updatedAt:140};
  await write([external,revised]);await release();await awaitStatus('Flight copied for tomorrow.');
  saved=await read();assert.equal(saved.length,3);assert.deepEqual(saved.find(f=>f.id==='real'),revised);
  assert.deepEqual(saved.find(f=>f.id==='external'),external);
  const copy=saved.find(f=>!['external','real'].includes(f.id));assert(copy);
  assert.equal(copy.notes,revised.notes);assert.equal(copy.lastReviewedAt,null);
  assert.equal(copy.date,await page.evaluate(()=>{const d=new Date();d.setDate(d.getDate()+1);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}));
  assert.equal(await page.evaluate(id=>localStorage.getItem('pd-flight-progress:'+id),copy.id),null);
  assert.equal(await page.evaluate(()=>localStorage.getItem('pd-active-flight')),copy.id);

  // Replacing a record while the count is unchanged must not resurrect a deleted source.
  await setUp([real]);await clickCopy();await gate();await write([external]);await release();
  await awaitStatus('That flight is no longer saved');assert.deepEqual(await read(),[external]);

  // A reserved fictional route cannot become a normal duplicate after the initial click.
  await setUp([real]);await clickCopy();await gate();
  const practice={...real,route:'KGFK practice-mid,47,-98'};
  await write([practice]);await release();await awaitStatus('Reopen the practice navlog');
  assert.deepEqual(await read(),[practice]);assert.equal(await page.locator('[data-practice-flight]').count(),1);

  // Pro capacity remains unchanged. A normal duplicate does not inherit review.
  await setUp([extra,external,real]);
  await page.evaluate(()=>window.__flightGate.pro=true);await clickCopy();await gate();await release();
  await awaitStatus('Flight duplicated.');saved=await read();assert.equal(saved.length,4);
  const dup=saved.find(f=>f.name==='Original flight copy');assert(dup);assert.equal(dup.lastReviewedAt,null);
  assert.equal(dup.date,real.date);assert.deepEqual(saved.find(f=>f.id==='real'),real);

  // Existing entries can be edited at the Free cap, even though creation is limited.
  await setUp([extra,external,real]);await page.locator('[data-edit="real"]').click();
  await page.locator('#flightNotes').fill('Edited at cap');await submit();await awaitStatus('Flight saved locally and set active.');
  saved=await read();assert.equal(saved.length,3);assert.equal(saved.find(f=>f.id==='real').notes,'Edited at cap');assert.deepEqual(await calls(),[]);
  await page.locator('[data-edit="real"]').click();await write([extra,external]);await submit();await awaitStatus('This flight was deleted.');
  assert.deepEqual(await read(),[extra,external]);assert.equal(await page.locator('#flightId').inputValue(),'real');

  // A failed storage write leaves the entered form, existing flight and retry usable.
  await setUp([real]);await fill('Retry flight');await submit();await gate();
  await page.evaluate(()=>{const original=Storage.prototype.setItem;window.__restoreStorage=()=>{Storage.prototype.setItem=original};Storage.prototype.setItem=function(k,v){if(k==='pd-saved-flights')throw new DOMException('Fixture quota','QuotaExceededError');return original.call(this,k,v)}});
  await release();await awaitStatus('Could not save on this device.');
  assert.deepEqual(await read(),[real]);assert.equal(await page.locator('#flightName').inputValue(),'Retry flight');
  await page.evaluate(()=>window.__restoreStorage());await submit();await awaitStatus('Flight saved locally and set active.');
  saved=await read();assert.equal(saved.length,2);assert.equal(saved.filter(f=>f.name==='Retry flight').length,1);
  assert.equal(await page.locator('#flightName').inputValue(),'');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(errors,[]);
  console.log('PASS '+width+'px: rapid actions, intervening writes, Free cap, preserved form, copy source refresh/deletion/practice guard, Pro duplicate, edit and storage retry');
  await context.close();
 }
}finally{await browser.close()}
