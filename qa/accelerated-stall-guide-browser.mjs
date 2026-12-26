import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const baseline=process.env.PILOTDESK_BASELINE==='1';
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
try {
 for(const width of [320,390,1366]){
  const context=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block',reducedMotion:'reduce'});
  await context.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.hostname!=='pd.test'||u.pathname.startsWith('/api/'))return route.abort();
   const file=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
   return route.fulfill({path:file,contentType:/\.(mjs|js)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined});
  });
  const page=await context.newPage();
  await page.goto('https://pd.test/guides/accelerated-stall-load-factor.html');
  await page.evaluate(()=>document.fonts.ready);
  const formula=page.locator('.formula').filter({hasText:'√n'});
  const example=page.locator('.formula').filter({hasText:'70.7 kt'});
  const link=page.getByRole('link',{name:'Accelerated Stall Calculator',exact:true});
  const limit=page.locator('.safety-strip').first();
  const [f,e,l,b]=await Promise.all([formula.boundingBox(),example.boundingBox(),link.boundingBox(),limit.boundingBox()]);
  assert(f&&e&&l&&b);
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
  console.log(width,JSON.stringify({formulaY:Math.round(f.y),exampleY:Math.round(e.y),calculatorY:Math.round(l.y),boundaryY:Math.round(b.y),overflow,linkHeight:l.height}));
  if(!baseline){
   const rows=await page.locator('.source-table tbody tr').evaluateAll(nodes=>nodes.map(row=>Array.from(row.cells,cell=>cell.textContent.trim())));
   assert.equal(rows.length,4);
   for (const [angle,load,mult] of rows) {
    const bank=parseFloat(angle),n=1/Math.cos(bank*Math.PI/180);
    assert(Math.abs(parseFloat(load)-n)<.0006,angle+' load factor');
    assert(Math.abs(parseFloat(mult)-Math.sqrt(n))<.0006,angle+' multiplier');
   }
   assert.equal((50*Math.sqrt(2)).toFixed(1),'70.7');
   assert.match(await example.textContent(),/50 × √2 = 70\.7 kt/);
   assert.match(await limit.textContent(),/not a safe operating speed/);
   assert.equal(await page.locator('.source-table th[scope="col"]').count(),3);
   assert(!overflow,'horizontal page overflow');
   assert(f.y+f.height<880,'stall formula in first viewport');
   assert(e.y+e.height<880,'worked example in first viewport');
   assert(b.y<l.y,'boundary precedes calculator link');
   assert(l.height>=44,'calculator target');
   assert.equal(await link.getAttribute('href'),'/calculators/accelerated-stall/');
   await link.focus();assert(await link.evaluate(el=>document.activeElement===el),'keyboard focus');
   await link.press('Enter');
   await page.waitForURL('**/calculators/accelerated-stall/');
   assert.match(await page.title(),/Accelerated Stall/i);
   await page.goBack();
   const secondary=page.getByRole('link',{name:'Load Factor Calculator',exact:true});
   assert.equal(await secondary.getAttribute('href'),'/calculators/load-factor/');
   await secondary.focus();await secondary.press('Enter');
   await page.waitForURL('**/calculators/load-factor/');
   assert.match(await page.title(),/Load Factor/i);
  }
  await context.close();
 }
}finally{await browser.close()}
