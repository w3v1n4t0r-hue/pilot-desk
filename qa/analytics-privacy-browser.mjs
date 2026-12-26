import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const origin='https://pd.test';
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
try{
 for(const width of [390,1366]){
  const context=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block',reducedMotion:'reduce'});
  const events=[],retired=[];
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.pathname.startsWith('/_vercel/'))retired.push(url.pathname);
   if(url.hostname!=='pd.test')return route.abort();
   if(url.pathname==='/api/analytics'){
    const headers=await req.allHeaders();
    events.push({headers,payload:JSON.parse(req.postData()),method:req.method()});
    // Same origin contract, mirroring the production Worker's origin check.
    return route.fulfill({status:headers.origin===origin?204:403,body:''});
   }
   if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,json:{error:'Offline fixture'}});
   const file=path.resolve(root,'.'+url.pathname+(url.pathname.endsWith('/')?'index.html':''));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
   return route.fulfill({path:file,contentType:/\.(mjs|js)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined,
    headers:{'Referrer-Policy':'strict-origin-when-cross-origin'}});
  });
  const page=await context.newPage();page.setDefaultTimeout(10000);
  const pricing='/pricing.html?from=route-planner&route=TEST-A%20TEST-B&flight=fixture-flight&code=fixture-code#private';
  await page.goto(origin+pricing,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.__pilotDeskAnalytics&&typeof window.pdTrack==='function');
  // Explicitly call the same event used by the weather favorite button, with
  // synthetic data only. Positive browser assertions ensure the Worker can accept it.
  const response=page.waitForResponse(r=>r.url()===origin+'/api/analytics'&&r.request().postData()?.includes('Weather Favorite'));
  await page.evaluate(()=>window.pdTrack('Weather Favorite',{action:'saved',station:'TEST-A',flightId:'fixture-flight'}));
  assert.equal((await response).status(),204);
  assert.equal(page.url(),origin+pricing);
  assert.equal(events.find(x=>x.payload.name==='Pricing Viewed')?.payload.data.source,'route-planner');
  for(const {headers,payload,method} of events){
   assert.equal(method,'POST');assert.equal(headers.origin,origin,'Worker origin check must still pass');
   assert.equal(headers.referer,origin+'/','Referer must exclude the page path and query');
   assert.doesNotMatch(JSON.stringify(payload),/TEST-A|TEST-B|fixture-flight|fixture-code|private/);
  }
  assert.deepEqual(events.find(x=>x.payload.name==='Weather Favorite')?.payload.data,{});
  assert.deepEqual(retired,[]);
  await context.close();
  console.log('PASS '+width+'px: actual page event POST retains Origin, sends only origin Referer and permitted dimensions.');
 }
}finally{await browser.close()}
