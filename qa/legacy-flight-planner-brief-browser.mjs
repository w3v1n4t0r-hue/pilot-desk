import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist'),origin='https://pd.test',key='pd-saved-flights';
const route='QA-A,47,-97 QA-B,46,-97';
const legacy={id:'legacy-qa',name:'Legacy incomplete QA',route,notes:'Keep this note',createdAt:1,updatedAt:2,windDir:null,variation:null};
const oldZeros={id:'old-zeros',name:'Historical zero values',route,tas:99,burn:0,windDir:0,windSpeed:0,variation:0,createdAt:3,updatedAt:4,date:'2026-12-20',aircraftId:'fixture-aircraft',notes:'Unknown origin of old zeros'};
const browser=await chromium.launch({headless:true});
const baseline=process.env.PD_LEGACY_EDIT_BASELINE==='1';
try{
 for(const width of baseline?[390]:[320,390,1366]){
  const context=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block',reducedMotion:'reduce'});
  let contextRequests=[],holdJourney=false,heldJourney=0,releaseJourney;
  const journeyGate=new Promise(resolve=>{releaseJourney=resolve});
  await context.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.hostname==='unpkg.com'&&u.pathname.includes('/leaflet@1.9.4/dist/'))return r.fulfill({path:u.pathname.endsWith('.js')?process.env.PILOTDESK_LEAFLET_JS:process.env.PILOTDESK_LEAFLET_CSS});
   if(u.origin!==origin)return r.abort();
   if(holdJourney&&/^\/assets\/flight-journey(?:\.[0-9a-f]+)?\.js$/.test(u.pathname)){heldJourney++;await journeyGate;}
   if(/^\/assets\/supabase-client(?:\.[0-9a-f]+)?\.js$/.test(u.pathname))return r.fulfill({contentType:'application/javascript',body:'export async function getPilotDeskClient(){return {auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({})}}}'});
   if(['/api/weather','/api/procedures','/api/navdata','/api/navigation'].includes(u.pathname))contextRequests.push(u.pathname);
   if(u.pathname==='/api/weather')return r.fulfill({json:{source:'Synthetic QA only',station:'QA',metar:{rawOb:'FICTIONAL',obsTime:Date.now()-60000}}});
   if(u.pathname==='/api/procedures')return r.fulfill({json:{procedures:[]}});
   if(u.pathname.startsWith('/api/'))return r.fulfill({status:503,json:{error:'Offline fixture'}});
   const f=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
   if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.fulfill({status:404,body:''});
   return r.fulfill({path:f,contentType:/\.(mjs|js)$/.test(f)?'application/javascript':f.endsWith('.css')?'text/css':undefined});
  });
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);
  const go=p=>page.goto(origin+p,{waitUntil:'domcontentloaded'});
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)||'[]'),key);
  const progress=id=>page.evaluate(id=>JSON.parse(localStorage.getItem('pd-flight-progress:'+id)||'{}'),id);
  const card=page.locator('.pd-saved-flight-card').filter({hasText:legacy.name});
  const other=page.locator('.pd-saved-flight-card').filter({hasText:oldZeros.name});
  const openEditor=async()=>{const t=page.locator('#rpEditorToggle');if(await t.getAttribute('aria-expanded')!=='true')await t.click()};
  const pf=['rpTas','rpBurn','rpWindDir','rpWindSpeed','rpVariation'],mf=['flightTas','flightBurn','flightWindDir','flightWindSpeed','flightVariation'];
  await go('/flights.html');await page.evaluate(({key,legacy,oldZeros})=>{localStorage.setItem(key,JSON.stringify([legacy,oldZeros]));localStorage.setItem('pd-aircraft',JSON.stringify([{id:'fixture-aircraft',name:'QA profile',cruiseTas:120,fuelBurn:10}]));localStorage.setItem('pd-aircraft-active','fixture-aircraft')},{key,legacy,oldZeros});
  await page.reload({waitUntil:'domcontentloaded'});
  await card.getByRole('link',{name:'Route Planner',exact:true}).click();
  await page.locator('body.rp-canvas-ready').waitFor({state:'attached'});await openEditor();
  await page.waitForFunction(()=>document.querySelector('#rpRoute')?.value.includes('QA-A')&&document.querySelector('#rpTas')?.value==='');
  for(const id of pf)assert.equal(await page.locator('#'+id).inputValue(),'');
  const plannerReads=contextRequests.length;
  await page.locator('#rpBuild').click();
  await page.waitForFunction(()=>document.querySelector('#rpStatus')?.textContent.includes('Planning TAS')&&window.pdNavlogResult===null);
  await page.locator('#rpSaveFlight').click();
  await page.waitForFunction(()=>document.querySelector('#rpStatus')?.textContent.includes('before saving'));
  assert.equal(contextRequests.length,plannerReads,'Incomplete planner build/save must not request route context');
  assert.deepEqual(await read(),[legacy,oldZeros]);
  assert.ok(!(await progress(legacy.id)).review);
  // Use the saved-flight list link; the known route-canvas review-link issue has its own PR.
  await go('/flights.html');const before=contextRequests.length;
  await card.getByRole('link',{name:'Free brief',exact:true}).click();
  await page.getByRole('heading',{name:'Planning inputs needed'}).waitFor();
  for(const label of ['Planning TAS','Fuel burn','Wind direction','Wind speed','Magnetic variation'])assert.match(await page.locator('#briefContent').innerText(),new RegExp(label));
  assert.equal(contextRequests.length,before);
  assert.equal(await page.locator('#briefPrint').count(),0);
  await page.locator('.pd-flight-journey-steps [data-step=review]').waitFor();
  assert.doesNotMatch(await page.locator('.pd-flight-journey-steps [data-step=review]').getAttribute('class')||'',/visited/);
  assert.ok(!(await progress(legacy.id)).review);assert.deepEqual(await read(),[legacy,oldZeros]);
  await page.getByRole('link',{name:'Edit in My Flights'}).click();
  // Check the new form's defaults too, not just a switch from another record.
  if(!baseline){await card.getByRole('button',{name:'Edit',exact:true}).click();assert.deepEqual(await Promise.all(mf.map(id=>page.locator('#'+id).inputValue())),['','','','','']);}
  // An edit must replace EVERY field, not inherit the preceding form or new-flight defaults.
  await other.getByRole('button',{name:'Edit',exact:true}).click();
  for(const [i,val] of ['99','0','0','0','0'].entries())assert.equal(await page.locator('#'+mf[i]).inputValue(),val);
  await card.getByRole('button',{name:'Edit',exact:true}).click();
  const shown=await Promise.all(mf.map(id=>page.locator('#'+id).inputValue()));
  if(baseline){console.log('BASELINE edit inherited prior fields',JSON.stringify(shown));assert.notDeepEqual(shown,['','','','','']);await context.close();continue}
  assert.deepEqual(shown,['','','','',''],'Missing saved fields must not inherit preceding form values');
  assert.equal(await page.locator('#flightNotes').inputValue(),legacy.notes);
  assert.equal(await page.locator('#flightDate').inputValue(),'');assert.equal(await page.locator('#flightAircraft').inputValue(),'');
  // Even saving this incomplete edit must not invent any values.
  await page.locator('#flightForm button[type=submit]').click();
  await page.waitForFunction(()=>document.querySelector('#flightStatus').textContent.includes('Flight saved locally'));
  const blank=(await read()).find(f=>f.id===legacy.id);
  for(const v of ['tas','burn','windDir','windSpeed','variation'])assert.equal(blank[v],'');
  assert.deepEqual((await read()).find(f=>f.id===oldZeros.id),oldZeros);
  // Repair via the actual route planner rather than a direct storage write.
  await card.getByRole('link',{name:'Route Planner',exact:true}).click();
  await page.locator('body.rp-canvas-ready').waitFor({state:'attached'});await openEditor();
  await page.waitForFunction(()=>document.querySelector('#rpTas')?.value==='');
  await page.locator('#rpTas').fill('101');await page.locator('#rpBurn').fill('0');
  await page.locator('#rpCanvasView').selectOption('tools');
  if(!await page.locator('#rpWindDir').isVisible())await page.locator('#rpPlanningValues').click();
  for(const id of pf.slice(2))await page.locator('#'+id).fill('0');
  await page.getByRole('button',{name:'Close planning tool'}).click();
  await page.locator('#rpBuild').click();await page.waitForFunction(()=>window.pdNavlogResult?.legs?.[0]?.burn===0);
  await page.locator('#rpSaveFlight').click();await page.waitForFunction(()=>document.querySelector('#rpStatus')?.textContent.includes('Flight saved'));
  const repaired=(await read()).find(f=>f.id===legacy.id);
  assert.deepEqual([repaired.tas,repaired.burn,repaired.windDir,repaired.windSpeed,repaired.variation],[101,0,0,0,0]);
  assert.equal(repaired.notes,legacy.notes);assert.equal((await read()).length,2);
  await go('/flights.html');holdJourney=true;
  await card.getByRole('link',{name:'Free brief',exact:true}).click({noWaitAfter:true});
  await page.getByRole('heading',{name:legacy.name,exact:true}).waitFor();
  await page.waitForFunction(({id,key})=>JSON.parse(localStorage.getItem(key)||'[]').find(f=>f.id===id)?.lastReviewedAt,{id:legacy.id,key});
  assert.ok(heldJourney>0,'Exercise review completion before the late workflow script');
  assert.ok(!(await progress(legacy.id)).review,'The workflow listener has not yet observed the review event');
  releaseJourney();holdJourney=false;
  await page.locator('.pd-flight-journey-steps [data-step=review]').waitFor();
  assert.match(await page.locator('.pd-flight-journey-steps [data-step=review]').getAttribute('class'),/visited/,'Persisted review must be visible even if workflow script missed the event');
  const text=await page.locator('#briefContent').innerText();assert.match(text,/Planning TAS\s+101 kt/);assert.match(text,/Fuel burn\s+0\.0 GPH/);assert.match(text,/Planning wind\s+0° \/ 0 kt/);
  const saved=(await read()).find(f=>f.id===legacy.id);assert.ok(saved.lastReviewedAt>0);
  assert.deepEqual({...saved,lastReviewedAt:undefined},{...repaired,lastReviewedAt:undefined});
  assert.deepEqual((await read()).find(f=>f.id===oldZeros.id),oldZeros);assert.ok(!(await progress(oldZeros.id)).review);
  // Legacy latest-route imports must also not substitute demo wind values.
  await go('/flights.html');await page.evaluate(route=>localStorage.setItem('pd-route-last',JSON.stringify({route,tas:101,burn:0,wd:0})),route);
  await page.locator('#flightImportPlanner').click();
  assert.deepEqual(await Promise.all(mf.map(id=>page.locator('#'+id).inputValue())),['101','0','0','','']);
  await page.evaluate(route=>localStorage.setItem('pd-route-last',JSON.stringify({route,tas:true,burn:[],wd:[0],ws:-1,variation:{}})),route);
  await page.locator('#flightImportPlanner').click();
  assert.deepEqual(await Promise.all(mf.map(id=>page.locator('#'+id).inputValue())),['','','','',''],'Malformed legacy values must not become valid numbers');
  assert.deepEqual((await read()).find(f=>f.id===oldZeros.id),oldZeros);
  assert.deepEqual(errors,[]);await context.close();
  console.log(width,'legacy Planner/Brief blocked, edit/import keep blanks, explicit zeros repaired, same ID reviewed, historical zeros untouched');
 }
}finally{await browser.close()}
