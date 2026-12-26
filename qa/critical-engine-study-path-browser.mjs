import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist'),origin='https://pd.test';
const critical='/guides/critical-engine-multiengine.html',past='/guides/past-critical-engine.html';
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
try{
 for(const width of [320,390,1366]){
  const context=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block',reducedMotion:'reduce'});
  await context.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.hostname!=='pd.test')return route.abort();
   const file=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
   return route.fulfill({path:file,contentType:/\.(mjs|js)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined});
  });
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  assert.equal((await page.goto(origin+critical,{waitUntil:'domcontentloaded'})).status(),200);
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://www.pilot-desk.com'+critical);
  const answer=page.locator('[data-pd-critical-answer]'),limit=page.locator('main .safety-strip'),link=page.locator('[data-pd-critical-next] a');
  const a=await answer.boundingBox(),l=await limit.boundingBox(),n=await link.boundingBox();
  assert(a&&l&&n);
  assert(a.y+a.height<=l.y,'definition first');
  assert(l.y+l.height<=n.y,'aircraft-specific limitation before study handoff');
  assert(n.y+n.height<=880,'PAST study link visible in first screen');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.match(await limit.textContent(),/POH\/AFM.*instructor guidance/);
  assert.match(await page.locator('[data-pd-critical-comparison]').textContent(),/centerline CG.*equal thrust.*not an aircraft performance calculation/);
  assert.match(await page.locator('[data-pd-critical-comparison] + ul').innerText(),/Left engine fails:.*right engine remains operating.*larger adverse yawing moment.*Right engine fails:.*left engine remains operating.*smaller adverse yawing moment/s);
  assert.equal(await page.getByRole('link',{name:'FAA Airplane Flying Handbook, Chapter 13, Figure 13-12'}).getAttribute('href'),'https://www.faa.gov/sites/faa.gov/files/regulations_policies/handbooks_manuals/aviation/airplane_handbook/14_afh_ch13.pdf#page=24');
  await link.focus();await Promise.all([page.waitForURL(origin+past),page.keyboard.press('Enter')]);
  assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://www.pilot-desk.com'+past);
  assert.match(await page.locator('h1').textContent(),/PAST and the Critical Engine/);
  for(const text of ['P-factor','Accelerated slipstream','Spiraling slipstream','Torque'])assert.equal(await page.getByRole('heading',{name:text,exact:true}).count(),1);
  const back=page.locator('main a[href="'+critical+'"]');await back.focus();await Promise.all([page.waitForURL(origin+critical),page.keyboard.press('Enter')]);
  assert.deepEqual(errors,[]);
  console.log(`PASS ${width}px: definition y=${Math.round(a.y)}, limitation y=${Math.round(l.y)}, PAST link y=${Math.round(n.y)}; keyboard round trip`);
  await context.close();
 }
}finally{await browser.close()}
