import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const baseline=process.env.PD_WIND_BASELINE==='1';
const guide='/guides/wind-triangle.html', calculator='/calculators/wind-triangle/';
const origin='https://pd.test';
const browser=await chromium.launch({headless:true});
try{
 for(const width of [320,390,1366]){
  const context=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block',reducedMotion:'reduce'});
  await context.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==origin)return route.abort();
   if(u.pathname.startsWith('/api/'))return route.fulfill({status:503,json:{error:'Fixture only'}});
   const file=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
   return route.fulfill({path:file,contentType:/\.(mjs|js)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined});
  });
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+guide,{waitUntil:'load'});
  await page.evaluate(()=>document.fonts.ready);
  const formula=page.locator('#correction'),example=page.getByRole('heading',{name:'Course 090°, wind from 020°',exact:true});
  const cta=page.locator('main a[href="'+calculator+'"]');
  const [f,e,c]=await Promise.all([formula.boundingBox(),example.boundingBox(),cta.boundingBox()]);
  console.log(width, {formula:Math.round(f.y),example:Math.round(e.y),calculator:Math.round(c.y),targetHeight:Math.round(c.height)});
  if(!baseline){
   assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://www.pilot-desk.com'+guide);
   assert.match(await page.locator('main').innerText(),/WCA = arcsin\(crosswind ÷ TAS\)/);
   assert.match(await page.locator('main').innerText(),/GS = TAS × cos\(WCA\) − headwind/);
   assert.match(await page.locator('main').innerText(),/111\.7 kt/);
   assert.match(await page.locator('main').innerText(),/fictional classroom example/i);
   assert.match(await page.locator('main').innerText(),/Free account required for the calculator/);
   assert.ok(c.y<e.y&&c.height>=44&&c.x>=0&&c.x+c.width<=width,'Primary calculator link must be above the worked example and tappable');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'No horizontal overflow');
   await cta.focus();
   assert.equal(await cta.evaluate(el=>el===document.activeElement),true);
   await cta.press('Enter');
   assert.equal(page.url(),origin+calculator);
   assert.match(await page.locator('h1').innerText(),/Wind Triangle/i);
   assert.deepEqual(errors,[]);
  }
  await context.close();
 }
}finally{await browser.close();}
