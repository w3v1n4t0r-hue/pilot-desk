import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const origin='https://pd.test',key='pd-saved-flights';
const baseline=process.env.PD_PLANNER_INPUT_BASELINE==='1';
const browser=await chromium.launch({headless:true});
try{
 for(const width of baseline?[390]:[320,390,1366]){
  const context=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block',reducedMotion:'reduce'});
  await context.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.hostname==='unpkg.com'&&u.pathname.includes('/leaflet@1.9.4/dist/'))return route.fulfill({path:u.pathname.endsWith('.js')?process.env.PILOTDESK_LEAFLET_JS:process.env.PILOTDESK_LEAFLET_CSS});
   if(u.origin!==origin)return route.abort();
   if(/^\/assets\/supabase-client(?:\.[a-f0-9]+)?\.js$/.test(u.pathname))return route.fulfill({contentType:'application/javascript',body:'export async function getPilotDeskClient(){return {auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({})}}}'});
   if(u.pathname.startsWith('/api/'))return route.fulfill({status:503,json:{error:'Fixture unavailable'}});
   const file=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
   return route.fulfill({path:file,contentType:/\.(mjs|js)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined});
  });
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(15000);
  await page.goto(origin+'/route-planner.html#map=-97/47.5/8/sectional',{waitUntil:'domcontentloaded'});
  await page.locator('body.rp-canvas-ready').waitFor({state:'attached'});
  const editor=page.locator('#rpEditorToggle');
  const openEditor=async()=>{if(await editor.getAttribute('aria-expanded')!=='true')await editor.click()};
  const fillWinds=async entries=>{await page.locator('#rpCanvasView').selectOption('tools');if(!await page.locator('#rpWindDir').isVisible())await page.locator('#rpPlanningValues').click();for(const [id,v] of entries)await page.locator('#'+id).fill(v);await page.getByRole('button',{name:'Close planning tool'}).click()};
  await openEditor();
  const route='QA-A,47,-97 QA-B,46,-97';
  await page.locator('#rpRoute').fill(route);
  const fields=[['rpTas','100'],['rpBurn','8'],['rpWindDir','270'],['rpWindSpeed','20'],['rpVariation','2']];
  for(const [id,v] of fields.slice(0,2))await page.locator('#'+id).fill(v);await fillWinds(fields.slice(2));
  await page.locator('#rpBuild').click();
  await page.waitForFunction(()=>window.pdNavlogResult?.legs?.[0]?.burn===8);
  const built=await page.evaluate(()=>window.pdNavlogResult.totalFuel);assert.ok(built>0);
  await page.locator('#rpBurn').fill('');await fillWinds(fields.slice(2).map(([id])=>[id,'']));
  await page.locator('#rpBuild').click();
  if(baseline){
   await page.waitForFunction(()=>window.pdNavlogResult?.legs?.[0]?.burn===0);
   const leg=await page.evaluate(()=>window.pdNavlogResult.legs[0]);
   assert.equal(leg.windSpeed,0);assert.equal(leg.windFrom,0);

   await page.locator('#rpSaveFlight').click();
   await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)||'[]').length>0,key);
   const f=await page.evaluate(key=>JSON.parse(localStorage.getItem(key))[0],key);
   assert.deepEqual([f.burn,f.windDir,f.windSpeed,f.variation],[0,0,0,0]);
   console.log('BASELINE: four blank route inputs became zero in calculated navlog and saved record.');
   await context.close();continue;
  }
  await page.waitForFunction(()=>document.querySelector('#rpStatus')?.textContent.includes('Fuel burn')&&window.pdNavlogResult===null);
  assert.equal(await page.locator('.rp-leg-row').count(),0);
  assert.equal(await page.evaluate(()=>window.PilotDeskRoutePlanner.getRouteGroup()?.getLayers().length||0),0);
  const status=await page.locator('#rpStatus').textContent();
  for(const label of ['Fuel burn','Wind direction','Wind speed','Magnetic variation'])assert.ok(status.includes(label));

  await page.locator('#rpSaveFlight').click();
  await page.waitForFunction(()=>document.querySelector('#rpStatus')?.textContent.includes('Fuel burn'));
  assert.deepEqual(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)||'[]'),key),[]);
  // Explicit zeros are a valid entered value and must remain distinguishable.
  await openEditor();await page.locator('#rpBurn').fill('0');await fillWinds(fields.slice(2).map(([id])=>[id,'0']));
  await page.locator('#rpBuild').click();await page.waitForFunction(()=>window.pdNavlogResult?.legs?.[0]?.burn===0);
  assert.equal(await page.evaluate(()=>window.pdNavlogResult.totalFuel),0);

  await page.locator('#rpSaveFlight').click();await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)||'[]').length===1,key);
  const f=await page.evaluate(key=>JSON.parse(localStorage.getItem(key))[0],key);
  assert.deepEqual([f.burn,f.windDir,f.windSpeed,f.variation],[0,0,0,0]);
  await openEditor();await fillWinds([['rpWindSpeed','']]);

  await page.locator('#rpSaveFlight').click();
  await page.waitForFunction(()=>document.querySelector('#rpStatus')?.textContent.includes('Wind speed'));
  assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key))[0],key),f,'Invalid edits must not overwrite saved flight');
  // Legacy saved flight with missing fields must not inherit visible defaults.
  const incomplete={...f,id:'legacy-qa',burn:undefined,windDir:null,windSpeed:undefined,variation:null};
  await page.evaluate(({key,incomplete})=>localStorage.setItem(key,JSON.stringify([incomplete])),{key,incomplete});
  await page.goto(origin+'/route-planner.html?flight=legacy-qa',{waitUntil:'domcontentloaded'});
  await page.locator('body.rp-canvas-ready').waitFor({state:'attached'});await openEditor();
  await page.waitForFunction(()=>document.querySelector('#rpBurn')?.value==='');
  for(const [id] of fields.slice(1))assert.equal(await page.locator('#'+id).inputValue(),'');
  await page.locator('#rpBuild').click();await page.waitForFunction(()=>document.querySelector('#rpStatus')?.textContent.includes('Fuel burn')&&window.pdNavlogResult===null);
  // Incomplete recent-route and draft migration must not turn absent fields into demo values.
  for(const storage of ['pd-route-draft-v1','pd-route-last']){
   await page.evaluate(({storage,route})=>{localStorage.removeItem('pd-route-draft-v1');localStorage.removeItem('pd-route-last');localStorage.setItem(storage,JSON.stringify(storage==='pd-route-last'?{route,tas:100}:{values:{rpRoute:route,rpTas:'100'},savedAt:Date.now()}))},{storage,route});
   await page.goto(origin+'/route-planner.html',{waitUntil:'domcontentloaded'});await page.locator('body.rp-canvas-ready').waitFor({state:'attached'});
   await page.waitForFunction(()=>document.querySelector('#rpRoute')?.value.includes('QA-A'));
   for(const [id] of fields.slice(1))assert.equal(await page.locator('#'+id).inputValue(),'');
   await openEditor();await page.locator('#rpBuild').click();await page.waitForFunction(()=>document.querySelector('#rpStatus')?.textContent.includes('Fuel burn')&&window.pdNavlogResult===null);
  }
  assert.deepEqual(errors,[]);
  await context.close();
  console.log(width,'blank build/save blocked, old saved flight protected, explicit zeros and missing legacy snapshot passed');
 }
}finally{await browser.close()}
