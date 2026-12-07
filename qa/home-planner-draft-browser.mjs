import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const leaflet={js:process.env.PILOTDESK_LEAFLET_JS,css:process.env.PILOTDESK_LEAFLET_CSS};
assert(leaflet.js&&leaflet.css,'Provide Leaflet fixture paths');
const origin='https://pd.test',key='pd-route-draft-v1';
const draftRoute='DRAFT-A,40,-90 DRAFT-B,40.5,-90';
const savedRoute='SAVED-A,41,-91 SAVED-B,41.5,-91';
const draft=JSON.stringify({values:{rpRoute:draftRoute,rpTas:'95'},savedAt:12345});
const saved=JSON.stringify([{id:'fixture-flight',name:'Saved test flight',route:savedRoute,createdAt:1234,updatedAt:2345}]);
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
try {
 for(const width of [320,390,1366]){
  const context=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block',reducedMotion:'reduce'});
  const exposed=[],errors=[];
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(/DRAFT-A|SAVED-A|fixture-flight/.test(url.href+(route.request().postData()||''))&&!(url.origin===origin&&url.pathname==='/route-planner.html'))exposed.push(url.pathname);
   if(url.hostname==='unpkg.com'&&url.pathname.includes('/leaflet@1.9.4/dist/'))return route.fulfill({path:leaflet[url.pathname.endsWith('.js')?'js':'css']});
   if(url.origin!==origin)return route.abort();
   if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,json:{error:'Synthetic test; no live aviation data'}});
   const file=path.resolve(root,'.'+url.pathname+(url.pathname.endsWith('/')?'index.html':''));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
   return route.fulfill({path:file,contentType:/\.(mjs|js)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined});
  });
  const page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  const go=p=>page.goto(origin+p,{waitUntil:'domcontentloaded'});
  await go('/');
  const hero=page.locator('[data-hero-prototype]');
  await hero.locator('[data-slide]').first().waitFor({state:'attached'});
  const link=hero.locator('[data-slide] [data-planner-draft-link]');
  assert.equal(await link.textContent(),'Open route planner');
  await page.evaluate(saved=>localStorage.setItem('pd-saved-flights',saved),saved);
  const refresh=async value=>page.evaluate(({key,value})=>{
   if(value===null)localStorage.removeItem(key);else localStorage.setItem(key,value);
   window.dispatchEvent(new StorageEvent('storage',{key}));
  },{key,value});
  for(const value of ['not-json','{"values":{"rpRoute":" "},"savedAt":12345}', '{"values":{"rpRoute":"STALE"}}',null]){
   await refresh(value);
   assert.equal(await link.textContent(),'Open route planner');
  }
  await refresh(draft);
  assert.equal(await link.textContent(),'Resume planner draft');
  assert.equal(await link.getAttribute('href'),'/route-planner.html');
  assert.equal(await hero.locator('[data-hero-clone] [data-planner-draft-link]').textContent(),'Resume planner draft');
  await page.evaluate(({key,draft})=>{
   localStorage.removeItem(key);window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
   if(document.querySelector('[data-slide] [data-planner-draft-link]').textContent!=='Open route planner')throw Error('Stale history label');
   localStorage.setItem(key,draft);window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
  },{key,draft});
  await link.waitFor({state:'visible'});
  await link.focus();
  const rect=await link.boundingBox();
  assert.ok(rect&&rect.x>=0&&rect.x+rect.width<=width&&rect.height>=44,'Supported layout and target size');
  assert.equal(await link.evaluate(e=>e===document.activeElement),true);
  await link.press('Enter');
  await page.waitForURL(url=>url.origin===origin&&url.pathname==='/route-planner.html'&&!url.search);
  await page.waitForFunction(expected=>document.querySelector('#rpRoute')?.value===expected,draftRoute);
  assert.equal(await page.locator('#rpRoute').inputValue(),draftRoute);
  assert.equal(await page.locator('#rpTas').inputValue(),'95');
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),draft);
  assert.equal(await page.evaluate(()=>localStorage.getItem('pd-saved-flights')),saved);
  await go('/route-planner.html?flight=fixture-flight');
  await page.waitForFunction(expected=>document.querySelector('#rpRoute')?.value===expected,savedRoute);
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),draft,'Opening the saved flight does not overwrite the draft');
  assert.deepEqual(exposed,[]);
  assert.deepEqual(errors,[]);
  await context.close();
  console.log(`PASS ${width}px: default/stale links, draft keyboard handoff, separate saved flight, no data disclosure`);
 }
 const noJs=await browser.newPage({javaScriptEnabled:false});
 await noJs.route('**/*',route=>new URL(route.request().url()).origin!==origin?route.abort():route.fulfill({path:path.join(root,'index.html'),contentType:'text/html'}));
 await noJs.goto(origin);
 assert.equal(await noJs.getByRole('link',{name:'Open route planner',exact:true}).getAttribute('href'),'/route-planner.html');
 await noJs.close();
 console.log('PASS usable no-JavaScript planner link');
} finally {await browser.close()}
