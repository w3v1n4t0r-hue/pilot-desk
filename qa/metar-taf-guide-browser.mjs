import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const origin='https://pd.test', guide='/guides/metar-taf.html';
const browser=await chromium.launch({headless:true});
try{
 for(const width of [320,390,1366]){
  const ctx=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block',reducedMotion:'reduce'});
  const calls=[];
  await ctx.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==origin)return route.abort();
   if(u.pathname.startsWith('/api/')){calls.push(u.pathname);return route.fulfill({status:503,json:{error:'fixture only'}});}
   const file=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
   return route.fulfill({path:file,contentType:/\.(mjs|js)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined});
  });
  const page=await ctx.newPage();
  await page.goto(origin+guide,{waitUntil:'domcontentloaded'});
  const main=page.locator('main');
  assert.match(await main.locator('h1').innerText(),/How to Read a METAR & TAF/);
  assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://www.pilot-desk.com'+guide);
  const meta=await page.locator('meta[name=description]').getAttribute('content');
  assert.match(meta,/annotated METAR example and a UTC timeline/);
  const schema=JSON.parse(await page.locator('[data-pd-guide-schema]').textContent());
  assert.equal(schema.dateModified,'2026-12-26');
  assert.match(fs.readFileSync(path.join(root,'sitemap.xml'),'utf8'),/<loc>https:\/\/www\.pilot-desk\.com\/guides\/metar-taf\.html<\/loc><lastmod>2026-12-26<\/lastmod>/);
  for(const anchor of ['wind','ceiling','taf-timeline'])assert.equal(await main.locator('#'+anchor).count(),1);
  assert(!fs.existsSync(path.join(root,'metar-decoder.html')),'Retired decoder must stay absent');
  const metar=main.locator('#metar-example');
  assert(await metar.isVisible());
  const rows=await main.locator('table').first().locator('tbody tr').allTextContents();
  assert.equal(rows.length,5);
  for(const [i,expected] of [/231653Z.*16:53 UTC/,/32018G28KT.*320° true at 18 kt, gusting to 28 kt/,/10SM -RA.*10 statute miles; light rain/,/SCT015 BKN025.*Ceiling 2,500 ft AGL/,/18\/14 A2992.*18°C, dew point 14°C; altimeter 29.92 inHg/].entries())assert.match(rows[i],expected);
  const warning=main.locator('.safety-strip').first();
  assert.match(await warning.textContent(),/Training reference only/);
  assert((await warning.boundingBox()).y<(await metar.boundingBox()).y);
  await main.getByRole('link',{name:'TAF timeline example'}).press('Enter');
  assert.equal(new URL(page.url()).hash,'#taf-timeline');
  const taf=await main.locator('table').last().locator('tbody tr').allTextContents();
  assert.match(taf[0],/23rd 18:00 to 24th 00:00/);
  assert.match(taf[1],/23rd 20:00–23:00.*Wind remains 220° true at 10 kt/);
  assert.match(taf[2],/24th 00:00–18:00.*280° true/);
  assert.match(await main.innerText(),/no conditions after that time/);
  const links=['/guides/flight-categories-vfr-mvfr-ifr-lifr.html','/guides/crosswind-component.html','/guides/dew-point-spread.html'];
  for(const href of links){
   assert.equal(await main.locator('a[href="'+href+'"]').count(),1);
  }
  assert(!await page.locator('a[href*="metar-decoder"]').count());
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'page overflows at '+width);
  for(const table of await main.locator('table').all())assert(await table.evaluate(t=>t.scrollWidth<=t.clientWidth+1),'table overflows at '+width);
  console.log(width, 'example, timeline, links and no overflow passed');
  for(const href of links){
   await page.goto(origin+guide,{waitUntil:'domcontentloaded'});
   await Promise.all([page.waitForURL(origin+href,{waitUntil:'domcontentloaded'}),page.locator('main a[href="'+href+'"]').click()]);
   assert.equal(new URL(page.url()).pathname,href);
   assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://www.pilot-desk.com'+href);
  }
  assert(!calls.includes('/api/weather'),'guide should not request live weather');
  await ctx.close();
 }
}finally{await browser.close();}
