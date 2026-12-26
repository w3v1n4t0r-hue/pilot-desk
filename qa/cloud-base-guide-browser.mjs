import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const baseline=process.env.PILOTDESK_BASELINE_ROOT?path.resolve(process.env.PILOTDESK_BASELINE_ROOT):null;
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
const url='https://pd.test/guides/cloud-base-estimate.html';
async function open(dir,width){
 const page=await browser.newPage({viewport:{width,height:880},reducedMotion:'reduce'}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{
  const u=new URL(route.request().url());if(u.hostname!=='pd.test')return route.abort();
  if(/^\/assets\/supabase-client(?:\.[0-9a-f]+)?\.js$/.test(u.pathname))return route.fulfill({contentType:'application/javascript',body:'export async function getPilotDeskClient(){return {auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({})}}}'});
  const file=path.resolve(dir,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
  return file.startsWith(dir+path.sep)&&fs.existsSync(file)?route.fulfill({path:file,contentType:/\.(js|mjs)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined}):route.fulfill({status:404});
 });
 await page.goto(url);await page.evaluate(()=>document.fonts.ready);return {page,errors};
}
const box=async locator=>{const b=await locator.boundingBox();assert.ok(b);return b};
try{
 for(const width of [320,390,1366]){
  let old;
  if(baseline){
   const {page}=await open(baseline,width);
   old={formula:Math.round((await box(page.getByRole('heading',{name:'Common training shortcut'}))).y),cta:Math.round((await box(page.locator('main a[href="/calculators/cloud-base/"]'))).y)};
   await page.close();
  }
  const {page,errors}=await open(root,width);
  const formula=page.locator('[data-pd-cloud-base-formula]'),heading=formula.getByRole('heading'),caution=page.locator('[data-pd-cloud-base-caution]'),cta=page.locator('[data-pd-cloud-base-calculator]');
  assert.match(await formula.innerText(),/°C × 400/);assert.match(await formula.innerText(),/°F ÷ 4\.4 × 1,000/);
  const next={formula:Math.round((await box(heading)).y),cta:Math.round((await box(cta)).y)};
  assert.ok((await box(caution)).y<(await box(cta)).y,'safety boundary before handoff');
  assert.ok((await box(cta)).height>=44,'touch target');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),true,'horizontal overflow');
  if(old){assert.ok(next.formula<old.formula,'formula earlier than baseline');assert.ok(next.cta<old.cta,'calculator link earlier than baseline');}
  console.log(width,old?'baseline '+JSON.stringify(old):'', 'candidate '+JSON.stringify(next));
  await cta.focus();await cta.press('Enter');await page.waitForURL('https://pd.test/calculators/cloud-base/');
  await page.getByRole('heading',{name:'Estimated Cloud Base Calculator'}).waitFor({state:'visible'});
  assert.deepEqual(errors,[]);await page.close();
 }
}finally{await browser.close()}
console.log('Cloud-base guide browser checks passed at 320/390/1366; caution, touch target, keyboard link and no horizontal overflow.');
