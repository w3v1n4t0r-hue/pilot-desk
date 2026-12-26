import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const deadline=setTimeout(()=>{console.error('Aircraft concurrency fixtures exceeded the browser test deadline.');process.exit(1)},180000);
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
const saved=(id,name,extra={})=>({id,name,...extra});
try {
 for(const width of [320,390,1366]){
  const context=await browser.newContext({viewport:{width,height:880},reducedMotion:'reduce'}); const errors=[];
  await context.route('**/*',route=>{const u=new URL(route.request().url());if(u.hostname!=='pd.test')return route.abort();const file=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404});return route.fulfill({path:file,contentType:/\.(js|mjs)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined})});
  const page=await context.newPage(),second=await context.newPage();for(const p of [page,second]){p.setDefaultTimeout(8000);p.on('pageerror',e=>errors.push(e.message));await p.goto('https://pd.test/aircraft.html');await p.locator('#aircraftList .pd-empty-state').waitFor()}
  const submit=page.locator('#aircraftForm button[type=submit]'),name=page.locator('#acName'),warning=page.locator('#aircraftFormWarning');
  const read=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('pd-aircraft')||'[]'));
  async function setRows(rows){await second.evaluate(rows=>localStorage.setItem('pd-aircraft',JSON.stringify(rows)),rows);await page.waitForFunction(n=>document.querySelectorAll('#aircraftList article').length===n,rows.length)}
  async function clear(){await page.locator('#aircraftCancelEdit').click()}
  async function defer(){await page.evaluate(()=>{window.acChecks=[];window.PilotDeskProAccess={snapshot:async()=>({isPro:true}),canCreate:(kind,count)=>new Promise(resolve=>window.acChecks.push({kind,count,resolve}))}})}
  async function check(i,count){await page.waitForFunction(i=>window.acChecks.length>i,i);assert.equal(await page.evaluate(i=>window.acChecks[i].count,i),count);}
  async function release(i,allowed){await page.evaluate(([i,allowed])=>window.acChecks[i].resolve(allowed),[i,allowed])}
  async function idle(){await page.waitForFunction(()=>!document.querySelector('#aircraftForm button[type=submit]').disabled)}
  const immediate=()=>page.evaluate(()=>{window.PilotDeskProAccess={snapshot:async()=>({isPro:true}),canCreate:async()=>true}});

  // Two real same-origin tabs. A new row arrives while the first is checking
  // eligibility; an attempted duplicate form submission is ignored. Newer
  // typed edits stay associated with the just-saved aircraft.
  await defer();await name.fill('Pending fictional profile');await submit.click();await check(0,0);
  await page.evaluate(()=>document.querySelector('#aircraftForm').dispatchEvent(new Event('submit',{cancelable:true,bubbles:true})));
  await setRows([saved('other','Other tab profile')]);assert.equal(await page.locator('#aircraftList button:enabled').count(),0);
  assert.equal(await submit.isDisabled(),true);
  await name.fill('Newer typed edit');await release(0,true);await check(1,1);await release(1,true);await idle();
  let rows=await read();assert.equal(rows.length,2);assert(rows.some(p=>p.id==='other'));assert(rows.some(p=>p.name==='Pending fictional profile'));
  assert.equal(await name.inputValue(),'Newer typed edit');assert.equal(await page.locator('#aircraftEditState').textContent(),'EDITING');
  await submit.click();await idle();rows=await read();assert.equal(rows.length,2);assert(rows.some(p=>p.name==='Newer typed edit'));

  // Free plan is checked again if the count changed; the other profile survives.
  await setRows([]);await clear();await defer();await name.fill('Free pending');await submit.click();await check(0,0);
  await setRows([saved('free-existing','Existing free aircraft')]);await release(0,true);await check(1,1);await release(1,false);await idle();
  assert.deepEqual(await read(),[saved('free-existing','Existing free aircraft')]);assert.equal(await name.inputValue(),'Free pending');assert.match(await warning.innerText(),/Free includes 1/);

  // A constantly changing count cannot produce an unbounded loop or stale save.
  await setRows([]);await clear();await defer();await name.fill('Churn pending');await submit.click();
  await check(0,0);await setRows([saved('churn-1','Change one')]);await release(0,true);
  await check(1,1);await setRows([saved('churn-1','Change one'),saved('churn-2','Change two')]);await release(1,true);
  await check(2,2);await setRows([saved('churn-3','Change three')]);await release(2,true);await idle();
  assert.deepEqual(await read(),[saved('churn-3','Change three')]);assert.match(await warning.innerText(),/changed while checking/);

  // Duplicate uses the latest source snapshot, never discards another tab's row.
  await clear();await setRows([saved('source','Original',{fuelBurn:'8'})]);await defer();
  await page.locator('[data-copy=source]').click();await check(0,1);
  await second.evaluate(()=>localStorage.setItem('pd-aircraft',JSON.stringify([{id:'source',name:'Updated source',fuelBurn:'9'},{id:'new',name:'Another row'}])));
  await page.locator('[data-copy=new]').waitFor();assert.equal(await page.locator('[data-copy=new]').isDisabled(),true);await release(0,true);await check(1,2);await release(1,true);await idle();
  rows=await read();assert.equal(rows.length,3);assert(rows.some(p=>p.name==='Updated source copy'&&p.fuelBurn==='9'));assert(rows.some(p=>p.id==='new'));
  // A failed duplicate leaves all rows unchanged.
  const beforeCopy=await read();await immediate();
  await page.evaluate(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='pd-aircraft'){Storage.prototype.setItem=original;throw new DOMException('Fixture quota','QuotaExceededError')}return original.call(this,k,v)}});
  await page.locator('[data-copy=source]').click();await idle();assert.deepEqual(await read(),beforeCopy);assert.match(await warning.innerText(),/Could not duplicate aircraft/);
  // Source deleted while copy waits, no resurrection.
  await setRows([saved('source','Source')]);await defer();await page.locator('[data-copy=source]').click();await check(0,1);
  await setRows([saved('replacement','Replacement')]);await release(0,true);await idle();
  assert.deepEqual(await read(),[saved('replacement','Replacement')]);assert.match(await warning.innerText(),/removed while checking/);

  // Stale form cannot overwrite a concurrent edit or resurrect a deleted row.
  await page.locator('[data-edit=replacement]').click();await name.fill('Stale local form');
  await second.evaluate(()=>localStorage.setItem('pd-aircraft',JSON.stringify([{id:'replacement',name:'External updated profile'}])));
  await page.getByRole('heading',{name:'External updated profile',exact:false}).first().waitFor();
  await submit.click();await idle();assert.deepEqual(await read(),[saved('replacement','External updated profile')]);assert.match(await warning.innerText(),/changed in another tab/);
  await page.locator('[data-edit=replacement]').click();await name.fill('Deleted edit');await setRows([]);await submit.click();await idle();
  assert.deepEqual(await read(),[]);assert.match(await warning.innerText(),/changed in another tab/);

  // Save failure preserves form and records; subsequent retry can succeed.
  await clear();await immediate();await name.fill('Retry profile');
  await page.evaluate(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='pd-aircraft'){Storage.prototype.setItem=original;throw new DOMException('Fixture quota','QuotaExceededError')}return original.call(this,k,v)}});
  await submit.click();await idle();assert.equal(await name.inputValue(),'Retry profile');assert.deepEqual(await read(),[]);assert.match(await warning.innerText(),/Could not save aircraft/);
  await submit.click();await idle();assert.equal((await read()).length,1);

  // Existing 50-row limit must not silently truncate the oldest profile.
  await setRows(Array.from({length:50},(_,i)=>saved('p'+i,'Profile '+i)));await clear();await name.fill('Extra');await immediate();await submit.click();await idle();
  assert.equal((await read()).length,50);assert((await read()).some(p=>p.id==='p49'));assert.match(await warning.innerText(),/50 aircraft/);

  // Backups are deliberate replacements, but concurrent changes while a file
  // is being read or its plan is being checked must not get silently erased.
  await setRows([saved('old','Old profile')]);await clear();
  await page.evaluate(()=>{window.acImportChecks=[];window.PilotDeskProAccess={snapshot:()=>new Promise(resolve=>window.acImportChecks.push(resolve)),canCreate:async()=>true}});
  const backup={profiles:[saved('restore','Restored profile')]};
  const importFile=()=>page.locator('#aircraftImport').setInputFiles({name:'hangar.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(backup))});
  await importFile();await page.waitForFunction(()=>window.acImportChecks.length>0);await setRows([saved('newer','Newer external profile')]);
  await page.evaluate(()=>window.acImportChecks.forEach(resolve=>resolve({isPro:true})));await idle();
  assert.deepEqual(await read(),[saved('newer','Newer external profile')]);assert.match(await warning.innerText(),/changed while reading/);
  await immediate();await importFile();await idle();assert.deepEqual(await read(),backup.profiles);
  // A failed replacement import cannot report a successful save or drop data.
  const beforeImport=await read();
  await page.evaluate(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='pd-aircraft'){Storage.prototype.setItem=original;throw new DOMException('Fixture quota','QuotaExceededError')}return original.call(this,k,v)}});
  await importFile();await idle();assert.deepEqual(await read(),beforeImport);assert.match(await warning.innerText(),/Could not import the backup/);
  // Invalid input cannot clear Hangar.
  await page.locator('#aircraftImport').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({profiles:[null]}))});await idle();
  assert.deepEqual(await read(),backup.profiles);assert.match(await warning.innerText(),/invalid or duplicate/);
  assert.deepEqual(errors,[]);await context.close();console.log(`PASS aircraft concurrent save/copy, limits, stale edit and backup safeguards at ${width}px`);
 }
}finally{await browser.close();clearTimeout(deadline)}
