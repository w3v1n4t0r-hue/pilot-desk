import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const base=process.env.PILOTDESK_BASE_URL||'http://127.0.0.1:4173';
const path='/guides/feathering-vs-windmilling-propeller.html';
const target='/guides/single-engine-climb-performance.html';
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext({serviceWorkers:'block'});
 await context.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
 for(const width of [320,390,1366]){
  const page=await context.newPage();
  await page.setViewportSize({width,height:880});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  assert.equal((await page.goto(base+path)).status(),200);
  await page.locator('[data-pd-propeller-answer]').waitFor();
  assert.equal(await page.locator('h1').count(),1);
  assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://www.pilot-desk.com'+path);
  const answer=page.locator('[data-pd-propeller-answer]');
  assert.match(await answer.textContent(),/Windmilling:.*airflow.*creating drag.*Feathered:.*reduces that drag/s);
  const limit=page.locator('[data-pd-propeller-limit]');
  assert.match(await limit.textContent(),/does not guarantee a climb.*POH\/AFM/s);
  const link=page.locator('[data-pd-propeller-next] a');
  assert.equal(await link.getAttribute('href'),target);
  await page.evaluate(()=>document.fonts.ready);
  const a=await answer.boundingBox(), l=await limit.boundingBox(), n=await link.boundingBox();
  assert(a&&l&&n);
  assert(a.y+a.height<=880,'complete comparison visible');
  assert(l.y+l.height<=n.y,'performance caveat comes before next step');
  assert(n.y+n.height<=880,'next reading visible on initial screen');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const source=page.getByRole('link',{name:'Airplane Flying Handbook, Chapter 13, Figure 13-3'});
  assert.match(await source.getAttribute('href'),/^https:\/\/www\.faa\.gov\/.*14_afh_ch13\.pdf#page=5$/);
  await link.focus();
  await Promise.all([page.waitForURL(base+target),page.keyboard.press('Enter')]);
  assert.match(await page.locator('h1').textContent(),/single.engine.*climb/i);
  assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://www.pilot-desk.com'+target);
  assert.equal(await page.locator('main a[href="/guides/multiengine-checkride-study-guide.html"]').count()>0,true,'can return to the study hub');
  assert.deepEqual(errors,[]);
  console.log(`PASS ${width}px: comparison y=${Math.round(a.y)}, caveat y=${Math.round(l.y)}, next link y=${Math.round(n.y)}; keyboard handoff`);
  await page.close();
 }
 await context.close();
}finally{await browser.close();}
