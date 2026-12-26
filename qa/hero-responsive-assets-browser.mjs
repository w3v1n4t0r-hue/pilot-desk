import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const mobile='/assets/hero-scenes/orlando-sectional-mobile.webp',desktop='/assets/hero-scenes/orlando-sectional.webp',model='/assets/hero-scenes/cessna-172-sp.glb';
const browser=await chromium.launch({headless:true,args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'],...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
async function fixture(width,{fallback=false,holdModel=false,saveData=false}={}){
 const page=await browser.newPage({viewport:{width,height:900}}),requests=[],errors=[];
 let releaseModel=()=>{},pending=Promise.resolve();if(holdModel)pending=new Promise(resolve=>{releaseModel=resolve});
 if(saveData)await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{configurable:true,value:{saveData:true}}));
 if(fallback)await page.addInitScript(()=>{const context=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(kind,...args){return /^webgl/.test(kind)?null:context.call(this,kind,...args)}});
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());if(url.hostname!=='pd.test')return route.abort();
  let file=path.resolve(root,'.'+(url.pathname==='/'?'/index.html':url.pathname));
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404});
  requests.push(url.pathname);if(url.pathname===model)await pending;
  return route.fulfill({path:file,contentType:/\.m?js$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':undefined});
 });
 await page.goto('https://pd.test/');
 await page.locator('.hp.is-ready').waitFor();
 return {page,requests,errors,releaseModel};
}
const waitScene=async(page,index)=>page.waitForFunction(i=>{const root=document.querySelector('.hp');return root?.dataset.heroIndex===String(i)&&root.dataset.transitioning!=='true'},index);
try{
 for(const width of [390,1366]){
  const {page,requests,errors,releaseModel}=await fixture(width,{holdModel:true});
  try{
   await page.locator('.hp').focus(); // Hold automatic slide rotation without pausing the renderer.
   await page.locator('.hp-plan-scene.has-webgl').waitFor();
   // Baseline at this point (first Plan, ~3.6 seconds) prewarmed every world
   // including the aircraft. In the candidate no Learn request is permitted.
   await page.waitForTimeout(2300);
   assert.equal(await page.locator('.hp').getAttribute('data-hero-index'),'0');
   assert(requests.includes(width<=650?mobile:desktop));
   assert(!requests.includes(width<=650?desktop:mobile),'Do not download the other viewport chart');
   assert(!requests.includes(model),'Initial Plan should not download Learn model');
   assert.equal(await page.locator('.hp-plan-scene canvas.hp-webgl').count(),1);
   if(width===390){
    await Promise.all([page.waitForRequest(request=>new URL(request.url()).pathname===desktop,{timeout:10000}),page.setViewportSize({width:1366,height:900})]);
    await page.waitForFunction(()=>document.querySelector('.hp-plan-scene.has-webgl canvas')?.width>1000);
    await page.setViewportSize({width:390,height:900});
   }
   await page.getByRole('button',{name:'Next slide',exact:true}).click();await waitScene(page,1);
   await page.getByRole('button',{name:'Next slide',exact:true}).click();await waitScene(page,2);
   await page.waitForFunction(()=>document.querySelector('.hp-learn-scene img')?.complete);
   const poster=page.locator('[data-slide] .hp-learn-scene img');
   assert(await poster.evaluate(img=>getComputedStyle(img).visibility==='visible'&&img.naturalWidth>0),'Delayed Learn model must retain a visible poster');
   assert(requests.includes(model),'Learn request begins when needed');
   releaseModel();await page.locator('[data-slide] .hp-learn-scene.has-webgl canvas').waitFor({timeout:20000});
   assert.equal(await page.locator('.hp').evaluate(e=>e._heroSceneStats.scene),'learn');
   assert.equal(await page.locator('[data-slide] .hp-cta').nth(2).getAttribute('href'),'/flight-training.html');
   assert.deepEqual(errors,[]);
   console.log(width,'initial chart responsive, Learn model deferred, poster fallback and actual Learn renderer verified');
  }finally{releaseModel();await page.close()}
 }
 const metered=await fixture(390,{saveData:true});
 try{
  const {page,requests,errors}=metered;
  await page.locator('.hp').focus();await page.locator('.hp-plan-scene.has-webgl').waitFor();
  await page.getByRole('button',{name:'Next slide',exact:true}).click();await waitScene(page,1);
  await page.locator('.hp-tools-scene.has-webgl').waitFor();
  await page.locator('.hp').focus();await page.waitForTimeout(2200);
  assert.equal(await page.locator('.hp').getAttribute('data-hero-index'),'1');
  assert(!requests.includes(model),'Save-Data should not prewarm the next large scene');
  await page.getByRole('button',{name:'Next slide',exact:true}).click();await waitScene(page,2);
  await page.locator('.hp-learn-scene.has-webgl canvas').waitFor({timeout:20000});
  assert(requests.includes(model),'Save-Data still supports explicitly selected Learn');
  assert.deepEqual(errors,[]);
 }finally{await metered.page.close()}
 for(const width of [320,650,651]){
  const {page,requests,errors}=await fixture(width,{fallback:true});
  try{
   await page.waitForFunction(()=>document.querySelector('.hp')?.dataset.webgl==='unavailable');
   assert(requests.includes(width<=650?mobile:desktop));
   assert(!requests.includes(width<=650?desktop:mobile));
   assert(!requests.includes(model));
   assert.equal(await page.locator('[data-slide] .hp-plan-scene').evaluate((el,asset)=>getComputedStyle(el.querySelector('.hp-paper-face')).backgroundImage.includes(asset),width<=650?mobile:desktop),true);
   assert.deepEqual(errors,[]);
  }finally{await page.close()}
 }
 console.log('Hero responsive asset QA passed: mobile/desktop WebGL, delayed model, responsive resize, no-WebGL breakpoint fallback.');
}finally{await browser.close()}
