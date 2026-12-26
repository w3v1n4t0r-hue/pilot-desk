import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist'),origin='https://pd.test';
const guide='/guides/hydroplaning-speed.html',target='/calculators/hydroplaning/';
assert.equal(Math.round(8.6*Math.sqrt(24)),42);
assert.equal(Number((8.6*Math.sqrt(36)).toFixed(1)),51.6);
const browser=await chromium.launch({headless:true});
try{
 for(const width of [320,390,1366]){
  const context=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block',reducedMotion:'reduce'});
  await context.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin!==origin||u.pathname.startsWith('/api/'))return r.abort();
   const f=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
   if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.fulfill({status:404,body:''});
   return r.fulfill({path:f,contentType:/\.(mjs|js)$/.test(f)?'application/javascript':f.endsWith('.css')?'text/css':undefined});
  });
  const p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
  assert.equal((await p.goto(origin+guide)).status(),200);
  await p.evaluate(()=>document.fonts.ready);
  const formula=p.getByText('Vp (knots) ≈ 8.6 × √(main-tire pressure in PSI)',{exact:true});
  const caution=p.getByText(/A main-tire pressure of 24 PSI gives an estimated onset of about 42 knots/);
  assert.match(await caution.innerText(),/not a safe-speed threshold or a braking-distance calculation/);
  const cta=p.getByRole('link',{name:'Open the hydroplaning calculator',exact:true});
  assert.equal(await cta.getAttribute('href'),target);
  const y=async e=>e.evaluate(x=>Math.round(x.getBoundingClientRect().top+scrollY));
  const a=await y(formula),b=await y(caution),c=await y(cta);
  assert.ok(a<b&&b<c&&c<880,'Formula, caveat and calculator must appear in that order before the fold');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.equal(await p.locator('link[rel=canonical]').getAttribute('href'),'https://www.pilot-desk.com'+guide);
  await cta.focus();await cta.press('Enter');await p.waitForURL(origin+target);
  assert.equal(await p.locator('link[rel=canonical]').getAttribute('href'),'https://www.pilot-desk.com'+target);
  assert.deepEqual(errors,[]);await context.close();
  console.log(width,'hydroplaning formula/caveat/link positions',a,b,c);
 }
}finally{await browser.close()}
