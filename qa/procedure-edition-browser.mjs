import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist'),baseline=process.env.PILOTDESK_BASELINE==='1';
const cycle=(c,station)=>({station,cycle:c,effective:c==='2612'?'0901Z  11/26/26 — 0901Z  12/24/26':'0901Z  12/24/26 — 0901Z  01/21/27',effectiveFrom:c==='2612'?'2026-11-26T09:01:00.000Z':'2026-12-24T09:01:00.000Z',effectiveUntil:c==='2612'?'2026-12-24T09:01:00.000Z':'2027-01-21T09:01:00.000Z',procedures:[['APD','Fixture diagram','DIAGRAM.PDF'],['IAP','Fixture requested plate','REQUEST.PDF']].map(([type,name,pdfName])=>({type,name,pdfName,pdfUrl:`https://aeronav.faa.gov/d-tpp/${c}/${pdfName}`,viewUrl:`/api/procedure-pdf?cycle=${c}&file=${pdfName}`}))});
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
try{
 for(const width of [320,390,1366]){
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
  let responseCycle='2612',pause=null,release;
  await context.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.hostname!=='pd.test')return route.abort();
   if(u.pathname==='/api/procedures'){
    if(pause)await pause;
    return route.fulfill({json:cycle(responseCycle,u.searchParams.get('ident'))});
   }
   if(u.pathname==='/api/procedure-pdf')return route.fulfill({contentType:'text/html',body:'<p>Fictional PDF stand-in</p>'});
   if(u.pathname.startsWith('/api/'))return route.fulfill({status:503,json:{error:'Fixture only'}});
   const file=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
   return route.fulfill({path:file,contentType:/\.(mjs|js)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined});
  });
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-12-24T09:00:59Z'));
  await page.goto('https://pd.test/procedures.html?ident=KQA1&plate=REQUEST.PDF');
  await page.locator('#procViewer').waitFor({state:'visible'});
  const title=await page.locator('#procViewerTitle').textContent();
  if(baseline){
   await page.clock.setFixedTime(new Date('2026-12-24T09:01:00Z'));
   await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
   console.log('baseline',width,title,'old plate visible',await page.locator('#procViewer').isVisible());
   await context.close();continue;
  }
  assert.equal(title,'Fixture requested plate');
  assert.match(await page.locator('#procViewer').getAttribute('src'),/2612.*REQUEST.PDF/);
  await page.locator('#procAttachSelected').click();
  const saved=await page.evaluate(()=>localStorage.getItem('pd-route-procedures'));
  assert.equal(JSON.parse(saved)[0].cycle,'2612');
  await page.clock.setFixedTime(new Date('2026-12-24T09:01:00Z'));
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  assert(await page.locator('#procViewer').isHidden(),'expired active plate hidden');
  assert(await page.locator('#procOpenSource').isHidden(),'expired source link hidden');
  assert.equal(await page.locator('#procOpenSource').getAttribute('href'),null);
  assert.equal(await page.locator('#procViewer').getAttribute('src'),null);
  assert(await page.locator('#procAttachSelected').isHidden(),'expired active attach hidden');
  assert.equal(await page.locator('#procResults [data-view]').count(),0);
  assert.equal(await page.evaluate(()=>localStorage.getItem('pd-route-procedures')),saved,'saved attachments remain');
  assert.match(await page.locator('#procStatus').textContent(),/edition unavailable/);
  // An upstream stale 200 after the clock boundary must not reopen a plate.
  await page.locator('#procLookup').click();
  await page.locator('#procLookup').waitFor({state:'visible'});
  await page.waitForFunction(()=>!document.querySelector('#procLookup').disabled);
  assert(await page.locator('#procViewer').isHidden());
  responseCycle='2613';
  await page.locator('#procLookup').click();
  await page.locator('#procViewer').waitFor({state:'visible'});
  assert.match(await page.locator('#procViewer').getAttribute('src'),/2613.*REQUEST.PDF/);
  // A different airport's lookup must not leave old plate/attach active.
  pause=new Promise(r=>release=r);
  await page.locator('#procIdent').fill('KQA2');
  await page.locator('#procLookup').click();
  assert(await page.locator('#procViewer').isHidden());
  assert(await page.locator('#procAttachSelected').isHidden());
  release();pause=null;
  await page.locator('#procViewer').waitFor({state:'visible'});
  assert.match(await page.locator('#procViewerMeta').textContent(),/KQA2/);
  assert.equal(await page.locator('#procViewerTitle').textContent(),'Fixture diagram');
  await page.goto('https://pd.test/procedures.html?ident=KQA2&plate=REMOVED.PDF');
  await page.waitForFunction(()=>!document.querySelector('#procLookup').disabled&&document.querySelector('#procStatus').textContent.includes('requested plate is not listed'));
  assert(await page.locator('#procViewer').isHidden(),'missing requested plate never silently substitutes diagram');
  assert(await page.locator('#procAttachSelected').isHidden());
  assert.equal(await page.locator('#procResults [data-view]').count(),2,'current documents remain selectable');
  assert.deepEqual(errors,[]);
  console.log('PASS requested plate, expiry, stale response, new airport, saved attachment',width);
  await context.close();
 }
}finally{await browser.close()}
