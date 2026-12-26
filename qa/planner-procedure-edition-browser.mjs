import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist'),baseline=process.env.PILOTDESK_BASELINE_SCRIPT;
const leafletJS=process.env.PILOTDESK_LEAFLET_JS,leafletCSS=process.env.PILOTDESK_LEAFLET_CSS;
assert(leafletJS&&leafletCSS,'Use local Leaflet fixtures');
const points={KQA1:{id:'KQA1',lat:47.9,lon:-97.2},KQA2:{id:'KQA2',lat:47.2,lon:-96.8}};
const oldTime='2026-12-24T09:00:59.000Z',boundary='2026-12-24T09:01:00.000Z';
const dates={2612:['2026-11-26T09:01:00.000Z',boundary],2613:[boundary,'2027-01-21T09:01:00.000Z']};
function fixture(station,cycle,format='valid'){
 const [effectiveFrom,effectiveUntil]=dates[cycle];
 const data={station,cycle,effective:cycle,procedures:[{type:'APD',name:'Fixture '+station+' '+cycle,pdfName:station+'.PDF',pdfUrl:'https://aeronav.faa.gov/d-tpp/'+cycle+'/'+station+'.PDF',viewUrl:'/api/procedure-pdf?cycle='+cycle+'&file='+station+'.PDF'}],effectiveFrom,effectiveUntil};
 if(format==='missing'||baseline){delete data.effectiveFrom;delete data.effectiveUntil}
 if(format==='malformed')data.effectiveUntil='2027-01-21';
 return data;
}
const browser=await chromium.launch({headless:true});
try{
 for(const width of [320,390,1366]){
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',reducedMotion:'reduce'});
  let cycles={KQA1:'2612',KQA2:'2612'},format='valid',reads=0,pause=null;
  await context.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.hostname==='unpkg.com'&&u.pathname.includes('/leaflet@1.9.4/dist/'))return route.fulfill({path:u.pathname.endsWith('.js')?leafletJS:leafletCSS});
   if(u.hostname!=='pd.test')return route.abort();
   if(baseline&&/^\/assets\/route-planner(?:\.[0-9a-f]+)*\.js$/.test(u.pathname))return route.fulfill({path:baseline,contentType:'application/javascript'});
   if(/^\/assets\/supabase-client(?:\.[0-9a-f]+)?\.js$/.test(u.pathname))return route.fulfill({contentType:'application/javascript',body:'export async function getPilotDeskClient(){return {auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({})}}}'});
   if(u.pathname==='/api/procedures'){
    reads++;const id=u.searchParams.get('ident'),response=fixture(id,cycles[id],format);
    if(pause)await pause;
    return route.fulfill({json:response});
   }
   if(u.pathname==='/api/navdata'||u.pathname==='/api/navigation')return route.fulfill({json:{point:points[u.searchParams.get('ident')]}});
   if(u.pathname==='/api/weather')return route.fulfill({json:{station:u.searchParams.get('station'),metar:{rawOb:'Fixture weather',fltCat:'VFR',obsTime:Date.parse(oldTime)}}});
   if(u.pathname.startsWith('/api/'))return route.fulfill({status:503,json:{error:'Fixture only'}});
   const f=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
   if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return route.fulfill({status:404,body:''});
   return route.fulfill({path:f,contentType:/\.(mjs|js)$/.test(f)?'application/javascript':f.endsWith('.css')?'text/css':undefined});
  });
  const page=await context.newPage();page.setDefaultTimeout(12000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const attach=page.locator('#rpProcedures [data-proc-attach]'),preview=page.locator('#rpProcedures a');
  const pack=()=>page.evaluate(()=>localStorage.getItem('pd-route-procedures'));
  await page.clock.install({time:new Date(oldTime)});
  await page.clock.setFixedTime(new Date(oldTime));
  await page.goto('https://pd.test/route-planner.html');
  await page.locator('body.rp-canvas-ready').waitFor({state:'attached'});
  const editor=page.locator('#rpEditorToggle');
  if(await editor.getAttribute('aria-expanded')!=='true')await editor.click();
  await page.locator('#rpRoute').fill('KQA1,47.9,-97.2 KQA2,47.2,-96.8');
  await page.locator('#rpTas').fill('120');await page.locator('#rpBurn').fill('10');
  const build=async()=>{
   await page.locator('#rpBuild').click();
   await page.waitForFunction(()=>window.pdNavlogResult?.legs?.length===1).catch(async e=>{console.log(await page.locator('#rpStatus').textContent(),errors);throw e});
   await page.waitForFunction(()=>!document.querySelector('#rpProcedures').textContent.includes('Loading'));
  };
  await build();
  const open=async()=>page.locator('#rpCanvasView').selectOption('procedures');
  const close=async()=>page.getByRole('button',{name:'Close planning tool'}).click();
  await open();
  assert.equal(await attach.count(),2);
  await attach.first().click();
  const saved=await pack(),before=await page.evaluate(()=>JSON.stringify(window.pdNavlogResult)),beforeReads=reads;
  assert.equal(JSON.parse(saved).length,1);
  if(baseline){
   await page.clock.setFixedTime(new Date(boundary));
   await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   assert.equal(await attach.count(),2);
   await attach.last().click();
   assert.equal(JSON.parse(await pack()).length,2);
   console.log('BASELINE expired destination still attaches',width);await context.close();continue;
  }
  assert.equal(JSON.parse(saved)[0].effectiveUntil,boundary);
  // Click in the first instant of expiry, before the timer or focus check.
  await page.clock.setFixedTime(new Date(boundary));
  await attach.last().evaluate(b=>b.click());
  assert.equal(await pack(),saved);
  assert.equal(await attach.count(),1);
  // Middle-click preview at expiry must not navigate.
  const prevented=await preview.first().evaluate(a=>!a.dispatchEvent(new MouseEvent('auxclick',{button:1,bubbles:true,cancelable:true})));
  assert(prevented);
  const savedLink=page.locator('#rpRoutePack [data-pack-open]');
  // A direct saved-reference link also fails closed at the boundary.
  const savedPrevented=await savedLink.evaluate(a=>!a.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true})));
  assert(savedPrevented);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  assert.equal(await attach.count(),0);assert.equal(await preview.count(),0);
  assert.match(await page.locator('#rpRoutePack').innerText(),/current edition not verified/);
  assert.equal(await page.locator('#rpRoutePack [data-pack-open]').count(),0);
  assert.equal(await pack(),saved);assert.equal(reads,beforeReads);
  assert.equal(await page.evaluate(()=>JSON.stringify(window.pdNavlogResult)),before);
  assert.match(await page.locator('#rpWeather').textContent(),/Fixture weather/);
  // Stale source response for one endpoint must not hide the current other endpoint.
  await close();cycles.KQA2='2613';await build();await open();
  assert.equal(await attach.count(),1);assert.match(await page.locator('#rpProcedures').innerText(),/KQA2 2613/);
  assert.match(await page.locator('#rpProcedures').innerText(),/edition unavailable/);
  await attach.first().click();assert.equal(JSON.parse(await pack()).length,2);
  await close();cycles.KQA1='2613';await build();await open();
  assert.equal(await attach.count(),2);assert.equal(await page.locator('#rpRoutePack [data-pack-open]').count(),1);
  // Fresh lookup without edition metadata, malformed boundaries, and scheduled future edition.
  for(const shape of ['missing','malformed']){
   format=shape;await close();await build();await open();assert.equal(await attach.count(),0);
  }
  format='valid';await page.clock.setFixedTime(new Date(oldTime));
  await close();await build();await open();assert.equal(await attach.count(),0);
  // A response arriving after its expiry is rejected, even if requested while current.
  cycles={KQA1:'2612',KQA2:'2612'};
  let release;pause=new Promise(r=>release=r);await close();
  const pendingReads=reads;await page.locator('#rpBuild').click();
  await page.waitForFunction(()=>window.pdNavlogResult?.legs?.length===1).catch(async e=>{console.log(await page.locator('#rpStatus').textContent(),errors);throw e});
  for(let i=0;i<40&&reads<pendingReads+2;i++)await page.waitForTimeout(100);
  assert.equal(reads,pendingReads+2);
  await page.clock.setFixedTime(new Date(boundary));release();pause=null;
  await page.waitForFunction(()=>!document.querySelector('#rpProcedures').textContent.includes('Loading'));
  await open();assert.equal(await attach.count(),0);
  // Visibility refresh clears an open list on the next boundary without a network call.
  await close();cycles={KQA1:'2613',KQA2:'2613'};await build();await open();
  assert.equal(await attach.count(),2);const stillSaved=await pack(),lastReads=reads;
  await page.clock.setFixedTime(new Date(dates[2613][1]));
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  assert.equal(await preview.count(),0);assert.equal(await attach.count(),0);
  assert.equal(await page.locator('#rpRoutePack [data-pack-open]').count(),0);assert.equal(await pack(),stillSaved);assert.equal(reads,lastReads);
  // An open planner that receives no focus/visibility event still expires by timer.
  await close();await page.clock.setFixedTime(new Date(boundary));
  await build();await open();assert.equal(await attach.count(),2);
  await page.clock.setFixedTime(new Date(dates[2613][1]));
  await page.clock.fastForward(31000);
  assert.equal(await attach.count(),0);assert.equal(await preview.count(),0);
  assert.equal(await pack(),stillSaved);
  // Reopened old references with no bounds are preserved but not active PDF links.
  const legacy=JSON.stringify([{station:'KQA1',cycle:'2613',type:'APD',name:'Legacy fixture',pdfName:'KQA1.PDF',pdfUrl:'https://aeronav.faa.gov/d-tpp/2613/KQA1.PDF'}]);
  await page.evaluate(value=>{localStorage.setItem('pd-route-procedures',value);window.dispatchEvent(new StorageEvent('storage',{key:'pd-route-procedures'}))},legacy);
  assert.match(await page.locator('#rpRoutePack').innerText(),/Legacy fixture.*current edition not verified/s);
  assert.equal(await page.locator('#rpRoutePack [data-pack-open]').count(),0);
  assert.equal(await pack(),legacy);
  await close();
  assert.deepEqual(errors,[]);
  console.log('PASS planner expiry, immediate actions, partial refresh, stale/malformed/future/late sources, saved pack and navlog',width);
  await context.close();
 }
}finally{await browser.close()}
