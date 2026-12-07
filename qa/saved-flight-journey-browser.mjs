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
 for(const width of [390,1366]){
  const context=await browser.newContext({viewport:{width,height:880},reducedMotion:'reduce',serviceWorkers:'block'});
  let allowAccount=false,weatherReads=0,weatherStage=0,billingConfigured=true;
  const authModule=()=>`export async function getPilotDeskClient(){return {auth:{getSession:async()=>({data:{session:${allowAccount?'{"user":{},"access_token":"fixture"}':'null'}}}),onAuthStateChange:()=>({})}}}`;
  await context.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.hostname==='unpkg.com'&&u.pathname.includes('/leaflet@1.9.4/dist/'))return route.fulfill({path:u.pathname.endsWith('.js')?leafletJS:leafletCSS});
   if(u.hostname!=='pd.test')return route.abort();
   if(/^\/assets\/billing(?:\.[0-9a-f]+)?\.js$/.test(u.pathname))return route.fulfill({
    contentType:'application/javascript',
    body:`if(!window.PilotDeskBilling){
     const state={configured:${billingConfigured},isPro:false,isSchool:false,error:null};
     window.PilotDeskBilling={snapshot:()=>state,ready:Promise.resolve(state),refresh:async()=>state};
     document.dispatchEvent(new CustomEvent('pilotdesk:billing',{detail:state}));
    }`
   });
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
  const page=await context.newPage();page.setDefaultTimeout(10000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const go=p=>page.goto(origin+p,{waitUntil:'domcontentloaded'});
  const route='/calculators/crosswind/?runway=350&windDir=320&windSpeed=18';
  await go(route);
  const gate=page.locator('[data-calculator-access]');
  await gate.getByText('Sign in with a free PilotDesk account to use this calculator.').waitFor();
  const next=new URL(await gate.locator('a').getAttribute('href'),origin);
  assert.equal(next.pathname,'/account.html');assert.equal(next.searchParams.get('next'),route);
  assert.equal(await page.locator('#windSpeed').isVisible(),false);
  allowAccount=true;await go(next.searchParams.get('next'));
  for(const [field,value] of [['runway','350'],['windDir','320'],['windSpeed','18']])await page.waitForFunction(([field,value])=>document.getElementById(field)?.value===value,[field,value]);
  await page.locator('[data-calculate]').click();
  assert.match(await page.locator('#out0').innerText(),/9\.0?\s*kt|9\s*kt/i,'Crosswind fixture: 18 × sin(30°) = 9 kt');
  assert.equal(await page.locator('[data-pd-copy-link]').count(),1);
  assert.equal(await page.locator('[data-pd-share-card]').count(),1);
  await go('/route-planner.html#map=-97/47.5/8/sectional');
  const toggle=page.locator('#rpEditorToggle');await page.locator('body.rp-canvas-ready').waitFor({state:'attached'});
  const openEditor=async()=>{if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click()};
  await openEditor();
  await page.locator('#rpTas').fill('117');
  await page.locator('#rpBurn').fill('0');
  await page.locator('#rpRoute').fill('KGFK KFAR');
  await page.locator('#rpBuild').click();
  await page.waitForFunction(()=>window.pdNavlogResult?.legs?.[0]?.to==='KFAR');
  const distance=await page.evaluate(()=>window.pdNavlogResult.totalDistance);
  assert(distance>60&&distance<67,'Distance is plausible for synthetic airport coordinates');
  await page.locator('#rpCanvasView').selectOption('navlog');
  assert.match(await page.locator('.rp-leg-row').first().innerText(),/KGFK.*KFAR/s);
  await page.getByRole('button',{name:'Close planning tool'}).click();
  await page.locator('#rpSaveFlight').click();
  await page.locator('#rpStatus').getByText('Flight saved on this device.').waitFor();
  const id=new URL(page.url()).searchParams.get('flight');assert.ok(id);
  await go('/flights.html');
  const card=page.locator('.pd-saved-flight-card').filter({hasText:'KGFK to KFAR'});
  assert.equal(await card.count(),1);
  await card.getByRole('link',{name:'Route Planner',exact:true}).click();
  await page.locator('body.rp-canvas-ready').waitFor({state:'attached'});await openEditor();
  await page.waitForFunction(()=>window.pdNavlogResult?.legs?.[0]?.to==='KFAR');
  assert.equal(await page.locator('#rpRoute').inputValue(),'KGFK KFAR');
  assert.equal(await page.locator('#rpTas').inputValue(),'117');assert.equal(await page.locator('#rpBurn').inputValue(),'0');
  await go('/flights.html');const reads=weatherReads;
  await card.getByRole('link',{name:'Free brief',exact:true}).click();
  await page.getByRole('heading',{name:'KGFK to KFAR',exact:true}).waitFor();
  assert(weatherReads>=reads+2,'Reopened brief requests both endpoint observations');
  assert.match(await page.locator('#briefContent').innerText(),/Fuel burn\s+0\.0 GPH/);
  assert.match(await page.locator('#briefContent').innerText(),/Observed .* UTC/);
  assert.match(await page.locator('#briefContent').innerText(),/U\.S\. Aviation Weather Center/);
  const planningOffer=page.locator('#pdSavedBriefPro');
  await planningOffer.waitFor();
  assert.equal(await planningOffer.locator('a').getAttribute('href'),'/pricing.html?from=after-saved-brief');
  assert.ok(await page.getByRole('button',{name:'Print brief'}).isVisible());
  await page.emulateMedia({media:'print'});
  await planningOffer.waitFor({state:'hidden'});
  await page.emulateMedia({media:'screen'});
  weatherStage=1;await page.reload({waitUntil:'domcontentloaded'});
  await page.getByText('Older observation; verify current conditions.',{exact:false}).waitFor();
  assert.match(await page.locator('#briefContent').innerText(),/KFAR TEST REPORT 1/);
  weatherStage=2;await page.reload({waitUntil:'domcontentloaded'});
  await page.getByText('Flight brief generated with incomplete endpoint weather.').waitFor();
  assert.match(await page.locator('#briefContent').innerText(),/No current METAR returned/);
  await planningOffer.waitFor({state:'hidden'});
  await go('/flight-brief.html?id=missing-flight');
  await page.getByRole('heading',{name:'Saved flight not found on this device.'}).waitFor();
  assert(!/KGFK to KFAR/.test(await page.locator('#briefContent').innerText()),'Unknown ID must never display a different flight');
  await planningOffer.waitFor({state:'hidden'});

  await go('/learn/oral-exam/');
  await page.getByText(/FREE PREVIEW · 2 OF/).waitFor();
  const oralOffer=page.locator('#pdSampleOralPro');
  assert.equal(await oralOffer.isVisible(),false,'Read the free review before offering Pro');
  await page.locator('[data-review="private:0"]').click();
  await oralOffer.waitFor();
  assert.equal(await oralOffer.locator('a').getAttribute('href'),'/pricing.html?from=after-sample-oral');
  assert.ok(await page.locator('[data-topic="private:0"] .pd-oral-source-links').isVisible());
  billingConfigured=false;
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByText(/FREE PREVIEW · 2 OF/).waitFor();
  assert.equal(await page.locator('[data-review="private:0"]').isChecked(),true);
  assert.equal(await oralOffer.isVisible(),false,'Disabled checkout must not add an upgrade prompt');
  assert.deepEqual(errors,[]);
  await context.close();
  console.log(`PASS ${width}px: calculator gate/return, crosswind result, route + navlog, save and reopen, fresh/stale/missing weather, and missing flight ID.`);
 }
}finally{await browser.close()}
