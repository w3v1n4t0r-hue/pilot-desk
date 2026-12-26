import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'.');
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
try{
 for(const width of [320,390,1366]){
  const page=await browser.newPage({viewport:{width,height:900},serviceWorkers:'block'}),errors=[];
  await page.addInitScript(()=>{localStorage.setItem('pd-aircraft',JSON.stringify([{id:'qa-aircraft',name:'Test aircraft',cruiseTas:105,fuelBurn:8}]));localStorage.setItem('pd-route-draft-v1',JSON.stringify({savedAt:Date.now(),values:{rpRoute:'A,47.9,-97.2 B,47.2,-96.8'}}))});
  page.on('pageerror',error=>errors.push(error.stack||error.message));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.hostname==='unpkg.com')return route.fulfill({path:url.pathname.endsWith('.js')?process.env.PILOTDESK_LEAFLET_JS:process.env.PILOTDESK_LEAFLET_CSS});
    if(url.hostname!=='pd.test')return route.abort();
    if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,contentType:'application/json',body:'{}'});
    const file=path.resolve(root,'.'+url.pathname);
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
    return route.fulfill({path:file,contentType:/\.(?:mjs|js)$/.test(file)?'application/javascript':file.endsWith('.json')?'application/json':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':undefined});
  });
  await page.goto('https://pd.test/route-planner.html#map=-97.2/47.9/9/sectional');
  const drawer=page.locator('#rpCanvasDrawer'), measure=page.locator('#rpMeasurePanel');
  await page.locator('body.rp-canvas-ready').waitFor();
  if(!await drawer.isVisible())await page.locator('#rpEditorToggle').click();
  const route=await page.locator('#rpRoute').inputValue();
  assert.match(route,/A,47\.9/);
  const draft=await page.evaluate(()=>localStorage.getItem('pd-route-draft-v1'));
  const actions=page.getByLabel('Route actions',{exact:true});
  await actions.selectOption('rpMeasure');await measure.waitFor();
  await page.keyboard.press('Shift');
  assert.ok(await measure.isVisible());
  await page.keyboard.press('Escape');
  assert.ok(await drawer.isVisible(), 'Escape must keep the route editor open at '+width);
  assert.equal(await measure.isVisible(),false);
  assert.equal(await actions.evaluate(el=>document.activeElement===el),true);
  await actions.selectOption('rpMeasure');await measure.waitFor();
  await page.evaluate(()=>{const map=window.PilotDeskRoutePlanner.getMap();map.fire('click',{latlng:{lat:0,lng:0}});map.fire('click',{latlng:{lat:0,lng:1}})});
  assert.match(await page.locator('#rpMeasureResult').textContent(),/60\.0 NM · 090° true/);
  await measure.getByRole('button',{name:'Done'}).click();
  assert.equal(await actions.evaluate(el=>document.activeElement===el),true);
  assert.equal(await page.locator('#rpRoute').inputValue(),route);
  assert.equal(await page.evaluate(()=>localStorage.getItem('pd-route-draft-v1')),draft);
  await page.keyboard.press('Escape');assert.equal(await drawer.isVisible(),false);
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log('Chart ruler: Escape and Done preserve the route and return focus at 320, 390 and 1366px.');
}finally{await browser.close()}
