import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const leafletJS=process.env.PILOTDESK_LEAFLET_JS,leafletCSS=process.env.PILOTDESK_LEAFLET_CSS;
assert(leafletJS&&leafletCSS,'Provide local Leaflet fixtures');
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
const origin='https://pd.test';
const stations={KGFK:{id:'KGFK',lat:47.9493,lon:-97.1761},KFAR:{id:'KFAR',lat:46.9207,lon:-96.8158}};
const now=Date.now();
try{
 for(const width of [320,390,1366]){
  const context=await browser.newContext({viewport:{width,height:880},reducedMotion:'reduce',serviceWorkers:'block'});
  let allowAccount=false,weatherReads=0,weatherStage=0;
  const authModule=()=>`export async function getPilotDeskClient(){return {auth:{getSession:async()=>({data:{session:${allowAccount?'{"user":{},"access_token":"fixture"}':'null'}}}),onAuthStateChange:()=>({})}}}`;
  await context.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.hostname==='unpkg.com'&&u.pathname.includes('/leaflet@1.9.4/dist/'))return route.fulfill({path:u.pathname.endsWith('.js')?leafletJS:leafletCSS});
   if(u.hostname!=='pd.test')return route.abort();
   if(/^\/assets\/supabase-client(?:\.[0-9a-f]+)?\.js$/.test(u.pathname))return route.fulfill({contentType:'application/javascript',body:authModule()});
   if(u.pathname==='/api/weather'){
    weatherReads++;
    const id=u.searchParams.get('station');const station=stations[id];
    if(!station||weatherStage===2&&id==='KFAR')return route.fulfill({status:503,json:{error:'Fixture weather unavailable'}});
    const obsTime=weatherStage===1&&id==='KFAR'?now-105*60000:now-5*60000;
    return route.fulfill({json:{station:id,resolvedStation:id,source:weatherStage===1?'NOAA/NWS aviation text feed':'U.S. Aviation Weather Center',obsTime,metar:{rawOb:id+' TEST REPORT '+weatherStage,obsTime,fltCat:'VFR',wdir:220,wspd:12},airport:station}});
   }
   if(u.pathname==='/api/navdata'||u.pathname==='/api/navigation'){
    const point=stations[u.searchParams.get('ident')];
    return route.fulfill(point?{json:{point,source:{url:'https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/cifp/',cycle:'TEST',validFrom:'2026-12-01',validUntil:'2026-12-31'}}}:{status:404,json:{error:'Fixture waypoint unknown'}});
   }
   if(u.pathname==='/api/procedures')return route.fulfill({json:{procedures:[]}});
   if(u.pathname.startsWith('/api/'))return route.fulfill({status:503,json:{error:'Outside fixture'}});
   const f=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
   if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return route.fulfill({status:404,body:''});
   return route.fulfill({path:f,contentType:/\.(mjs|js)$/.test(f)?'application/javascript':f.endsWith('.css')?'text/css':undefined});
  });
  const errors=[];
  const newPage=async()=>{const page=await context.newPage(); page.setDefaultTimeout(10000); page.on('pageerror',e=>errors.push(e.message)); return page};
  let page=await newPage();
  const go=p=>page.goto(origin+p,{waitUntil:'domcontentloaded'});
  const regular='KGFK KFAR';
  const keys=['pd-route-draft-v1','pd-route-last','pd-route-performance-v1'];
  const getDrafts=()=>page.evaluate(keys=>keys.map(k=>localStorage.getItem(k)),keys);
  const openEditor=async()=>{
    await page.locator('body.rp-canvas-ready').waitFor({state:'attached'});
    const toggle=page.locator('#rpEditorToggle');
    if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
  };
  await go('/route-planner.html');
  await openEditor();
  await page.locator('#rpRoute').fill(regular);
  await page.locator('#rpBuild').click();
  await page.waitForFunction(()=>window.pdNavlogResult?.legs?.[0]?.to==='KFAR');
  await page.evaluate(()=>localStorage.setItem('pd-route-performance-v1',JSON.stringify({fixture:'regular performance'})));
  const before=await getDrafts();
  assert(before.every(Boolean),'Regular draft, last result and performance fixture exist');
  await go('/route-planner.html?lesson=xc-navlog');
  await page.getByRole('button',{name:'Load practice route'}).click();
  await page.waitForFunction(()=>window.pdNavlogResult?.legs?.[0]?.from==='PRACTICE-NORTH');
  assert.deepEqual(await getDrafts(),before,'Loading the sample must not overwrite regular planning storage');
  // The guest sample must remain isolated even during repeated Save clicks.
  await page.evaluate(()=>{
    let release;
    const pending=new Promise(resolve=>{release=resolve});
    window.pdPracticeSaveFixture={calls:0,release};
    window.PilotDeskProAccess.canCreate=()=>{window.pdPracticeSaveFixture.calls++;return pending};
  });
  const save=page.locator('#rpSaveFlight');
  await save.click();
  await page.waitForFunction(()=>window.pdPracticeSaveFixture.calls===1);
  assert.equal(await save.isDisabled(),true);
  await save.dispatchEvent('click');
  assert.equal(await page.evaluate(()=>window.pdPracticeSaveFixture.calls),1);
  assert.deepEqual(await getDrafts(),before,'A pending guest save must preserve real drafts');
  await page.evaluate(()=>window.pdPracticeSaveFixture.release(true));
  await page.locator('#rpStatus').getByText('Flight saved on this device.').waitFor();
  assert.equal(await page.evaluate(()=>window.PilotDeskFlights.list().length),1);
  assert.equal(await save.isEnabled(),true);
  const id=new URL(page.url()).searchParams.get('flight');
  assert.ok(id,'The practice navlog was saved');
  assert.deepEqual(await getDrafts(),before,'Saving the sample must preserve regular planning storage');
  await page.close();
  page=await newPage();
  await go('/flights.html');
  const sampleCard=page.locator('.pd-saved-flight-card').filter({hasText:'PRACTICE-NORTH'});
  await sampleCard.getByText('Not for flight planning.',{exact:false}).waitFor();
  assert.equal(await sampleCard.getByRole('link',{name:'Free brief',exact:true}).count(),0,'The saved sample is not an operational brief');
  await sampleCard.getByRole('link',{name:'Reopen practice navlog'}).click();
  await page.waitForFunction(()=>window.pdNavlogResult?.legs?.[0]?.from==='PRACTICE-NORTH');
  assert.equal(new URL(page.url()).searchParams.get('flight'),id);
  assert.deepEqual(await getDrafts(),before,'Reopening the sample must preserve regular planning storage');
  await openEditor();
  await page.locator('#rpRouteActions').selectOption('rpClearRoute');
  assert.equal(await page.locator('#rpRoute').inputValue(),'');
  assert.deepEqual(await getDrafts(),before,'Clearing the sample must preserve regular planning storage');
  await go('/route-planner.html');
  await openEditor();
  assert.equal(await page.locator('#rpRoute').inputValue(),regular);
  await page.locator('#rpRouteActions').selectOption('rpReverse');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('pd-route-draft-v1'))?.values?.rpRoute==='KFAR KGFK');
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('PASS '+width+'px: sample build/repeated save/reopen/clear preserves regular draft; regular edits save.');
 }
}finally{await browser.close()}
