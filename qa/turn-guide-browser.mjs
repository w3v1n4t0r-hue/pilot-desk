import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const builtBaseline=process.env.PILOTDESK_BASELINE==='1';
const browser=await chromium.launch({headless:true});
try{
 for(const width of [320,390,1366]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.hostname!=='pd.test')return route.abort();const file=path.resolve(root,'.'+u.pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404});return route.fulfill({path:file,contentType:/\.(mjs|js)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined})});
  await page.goto('https://pd.test/guides/turn-radius-rate.html');
  const p=await page.evaluate(()=>{const pos=e=>e?Math.round(e.getBoundingClientRect().top+scrollY):null;return {formula:pos(document.querySelector('#turn-formulas')),rate:pos([...document.querySelectorAll('strong')].find(x=>x.textContent.includes('turn rate (°/sec)')||x.textContent.includes('Turn rate (°/sec)'))),safety:pos(document.querySelector('.safety-strip')),cta:pos(document.querySelector('main a[href="/calculators/rate-of-turn/"]')),overflow:document.documentElement.scrollWidth>innerWidth+1}});
  assert.equal(p.overflow,false);
  if(builtBaseline){assert.equal(p.formula,null);assert.ok(p.cta<p.safety);console.log('baseline',width,p)}
  else{
   assert.ok(p.formula!=null&&p.rate!=null&&p.formula<p.cta&&p.rate<p.cta&&p.safety<p.cta);
   const link=page.getByRole('link',{name:'Open Aircraft Turn Calculator'});await link.focus();assert.equal(await link.evaluate(e=>e===document.activeElement),true);
   assert.equal(await link.getAttribute('href'),'/calculators/rate-of-turn/');
   await page.goto('https://pd.test/guides/turn-radius-rate.html#standard-rate-turn');assert.match(await page.locator('#standard-rate-turn').innerText(),/18\.3°.*26\.3°/s);
   console.log('candidate',width,p)
  }
  assert.deepEqual(errors,[]);await page.close();
 }
}finally{await browser.close()}
