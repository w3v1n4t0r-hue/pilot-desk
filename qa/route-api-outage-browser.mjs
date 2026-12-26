import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
const points={KGFK:{id:'KGFK',lat:47.95,lon:-97.18},KFAR:{id:'KFAR',lat:46.92,lon:-96.81},KMSP:{id:'KMSP',lat:44.88,lon:-93.22}};
const source={url:'https://fixture.invalid/edition',cycle:'TEST',validFrom:'2026-12-01',validUntil:'2027-01-01'};
const quota={status:429,contentType:'text/html',body:'<!doctype html><title>This website has been temporarily rate limited | Cloudflare</title><h2>Error 1027</h2>'};
const segment=ident=>({id:'FIXTURE '+ident,type:'PE',transition:'common',routeType:'1',supported:true,legs:[{id:ident,path:'IF',point:points[ident]},{id:'QAEND',path:'TF',point:{id:'QAEND',lat:45,lon:-95}}]});
try{
 for(const width of [320,390,1366]){
  const page=await browser.newPage({viewport:{width,height:880},reducedMotion:'reduce'});const errors=[];
  page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(10000);
  let pointFail=false,searchFail=false,procedureMode='ok',resolveOld=null,oldRequestStarted=false;
  let pointRequests=0;
  await page.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.hostname==='unpkg.com')return route.fulfill({path:u.pathname.endsWith('.js')?process.env.PILOTDESK_LEAFLET_JS:process.env.PILOTDESK_LEAFLET_CSS});
   if(u.hostname!=='pd.test')return route.abort();
   if(u.pathname.startsWith('/api/')){
    if(u.pathname==='/api/navigation'){
      const ident=u.searchParams.get('ident'),product=u.searchParams.get('product');
      if(product==='procedures'){
        if(procedureMode==='quota')return route.fulfill(quota);
        if(procedureMode==='hold'&&ident==='KFAR'){oldRequestStarted=true;return new Promise(resolve=>{resolveOld=async()=>{await route.fulfill({json:{procedures:[segment(ident)],source}});resolve()}})}
        return route.fulfill({json:{procedures:[segment(ident)],source}});
      }
      pointRequests++;
      return pointFail==='malformed'?route.fulfill({status:200,contentType:'text/html',body:'<html>Not data</html>'}):pointFail==='missing-source'?route.fulfill({json:{point:points[ident]}}):pointFail?route.fulfill(quota):route.fulfill({json:{point:points[ident],source}});
    }
    if(searchFail&&['/api/airport-search','/api/navdata'].includes(u.pathname))return route.fulfill(quota);
    return route.fulfill({json:{station:u.searchParams.get('station'),procedures:[],geojson:{type:'FeatureCollection',features:[]}}});
   }
   const file=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404});
   return route.fulfill({path:file,contentType:/\.(js|mjs)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined});
  });
  await page.goto('https://pd.test/route-planner.html');await page.locator('body.rp-canvas-ready').waitFor();
  if(await page.locator('#rpCanvasDrawer').isHidden())await page.locator('#rpEditorToggle').click();
  await page.locator('#rpRoute').fill('KGFK KFAR');await page.locator('#rpBuild').click();
  await page.waitForFunction(()=>window.pdNavlogResult?.legs.length===1);
  await page.waitForTimeout(850);
  const mapLayers=()=>page.evaluate(()=>window.PilotDeskRoutePlanner.getRouteGroup().getLayers().length);
  assert(await mapLayers()>0);
  const advance=()=>page.evaluate(()=>{const now=Date.now.bind(Date);Date.now=()=>now()+62000});
  // The live baseline left three old layers and a raw JSON parse error.
  pointFail=true;await advance();const prior=pointRequests;
  await page.locator('#rpBuild').click();
  await page.waitForFunction(()=>document.querySelector('#rpStatus').textContent.includes('HTTP 429')&&!document.querySelector('#rpBuild').disabled);
  assert.match(await page.locator('#rpStatus').textContent(),/No current navlog or route plot/);
  assert.equal(await mapLayers(),0);assert.equal(await page.evaluate(()=>window.pdNavlogResult),null);
  assert.equal(await page.locator('#rpRoute').inputValue(),'KGFK KFAR');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('pd-route-draft-v1')).values.rpRoute),'KGFK KFAR');
  assert.equal(pointRequests,prior+1,'Stop identifier resolution after first failure; no retry loop');
  pointFail=false;await page.locator('#rpBuild').click();await page.waitForFunction(()=>window.pdNavlogResult?.legs.length===1);assert(await mapLayers()>0);

  for(const mode of ['malformed','missing-source']){
    pointFail=mode;await advance();await page.locator('#rpBuild').click();
    await page.waitForFunction(mode=>document.querySelector('#rpStatus').textContent.includes(mode==='malformed'?'invalid response':'missing edition information')&&!document.querySelector('#rpBuild').disabled,mode);
    assert.equal(await mapLayers(),0);
    pointFail=false;await page.locator('#rpBuild').click();await page.waitForFunction(()=>window.pdNavlogResult?.legs.length===1);
  }

  searchFail=true;await page.locator('#rpCanvasView').selectOption('tools');await page.locator('#rpWaypointSearch').fill('KXYZ');
  await page.waitForFunction(()=>document.querySelector('#rpWaypointResults').textContent.includes('HTTP 429'));
  assert(!/Unexpected token|not valid JSON/.test(await page.locator('#rpWaypointResults').textContent()));
  searchFail=false;await page.getByRole('button',{name:'Close planning tool',exact:true}).click();

  await page.locator('#rpCanvasView').selectOption('navigation');
  await page.locator('#rpNavigation').waitFor();if(!(await page.locator('#rpNavigation details').evaluate(el=>el.open)))await page.locator('#rpNavigation summary').click();
  const airport=page.locator('#rpProcedureAirport'),load=page.locator('#rpLoadProcedureSegments'),select=page.locator('#rpProcedureSegment'),insert=page.locator('#rpInsertProcedureSegment'),status=page.locator('#rpNavigationStatus');
  await airport.fill('KFAR');await load.click();await select.locator('option').nth(1).waitFor({state:'attached'});await select.selectOption('0');
  assert.equal(await insert.isDisabled(),false);assert(await page.locator('#rpProcedureLegs tr').count()>1);
  await select.selectOption('');assert.equal(await insert.isDisabled(),true);
  await select.selectOption('0');assert.equal(await insert.isDisabled(),false);
  procedureMode='quota';await advance();await load.click();
  await page.waitForFunction(()=>document.querySelector('#rpNavigationStatus').textContent.includes('HTTP 429'));
  assert.equal(await insert.isDisabled(),true);
  assert.equal(await select.locator('option').count(),1);
  assert.equal(await page.locator('#rpProcedureLegs tr').count(),0);
  // Out-of-order responses from a previous airport cannot repopulate stale data.
  procedureMode='hold';await advance();await load.click();
  for(let i=0;!oldRequestStarted&&i<100;i++)await new Promise(r=>setTimeout(r,20));
  assert(oldRequestStarted,'Earlier request must actually be pending');
  await airport.press('Control+a');await airport.press('Backspace');await airport.fill('KMSP');assert.equal(await airport.inputValue(),'KMSP');await load.click();
  await select.locator('option').filter({hasText:'FIXTURE KMSP'}).waitFor({state:'attached'});
  await select.selectOption('0');assert.equal(await insert.isDisabled(),false);
  await resolveOld();await page.waitForTimeout(100);
  assert.match(await select.locator('option').nth(1).textContent(),/FIXTURE KMSP/);
  assert(!((await status.textContent()).includes('KFAR')));
  await page.getByRole('button',{name:'Close planning tool',exact:true}).click();
  if(await page.locator('#rpCanvasDrawer').isHidden())await page.locator('#rpEditorToggle').click();
  await page.locator('#rpRouteActions').selectOption('rpReverse');assert.equal(await page.locator('#rpRoute').inputValue(),'KFAR KGFK');
  await page.waitForFunction(()=>document.querySelector('#rpInsertProcedureSegment').disabled);assert.equal(await insert.isDisabled(),true);assert.equal(await select.locator('option').count(),1);
  assert.deepEqual(errors,[]);
  console.log(`PASS quota/retry, no stale route/procedure geometry, out-of-order procedures and preserved draft at ${width}px`);
  await page.close();
 }
}finally{await browser.close()}
