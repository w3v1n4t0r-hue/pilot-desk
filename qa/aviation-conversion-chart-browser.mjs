import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const source='https://pd.test/guides/aviation-conversions.html';
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
const round=(number,digits)=>Number(number.toFixed(digits));
const hrefs=['speed','distance','temperature','pressure','volume','weight','vertical-speed'].map(slug=>'/calculators/'+slug+'-conversion/');
for(const href of hrefs){const html=fs.readFileSync(path.join(root,href.slice(1),'index.html'),'utf8');assert(html.includes('https://www.pilot-desk.com'+href),href)}
const factors=[String(round(1852/1609.344,5)),'1.852','1,852',String(round(1852/0.3048,2)).replace(/\B(?=(\d{3})+\.)/g,','),'1.8 + 32','÷ 1.8',String(round(3386.389/100,4)),String(round(231*0.0254**3*1000,5)),'4.54609',String(round(0.45359237,6)),String(round(1/0.45359237,5)),String(round(0.3048/60,5))];
try{
 for(const width of [320,390,1366]){
  const page=await browser.newPage({viewport:{width,height:880},reducedMotion:'reduce'}),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{const u=new URL(route.request().url());if(u.hostname!=='pd.test')return route.abort();const file=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404});return route.fulfill({path:file,contentType:/\.(js|mjs)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined})});
  await page.goto(source);
  const chart=page.locator('.pd-conversion-quick-table');
  assert.equal(await chart.locator('tbody tr').count(),7);
  const text=await chart.innerText();for(const factor of factors)assert(text.includes(factor),factor);
  assert.deepEqual(await chart.locator('tbody a').evaluateAll(links=>links.map(a=>a.getAttribute('href'))),hrefs);
  assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://www.pilot-desk.com/guides/aviation-conversions.html');
  const measurements=await page.evaluate(()=>({heading:document.querySelector('#quick-conversions').getBoundingClientRect().top,first:document.querySelector('[data-conversion=speed] a').getBoundingClientRect().top,pressure:document.querySelector('[data-conversion=pressure] a').getBoundingClientRect().top,overflow:document.documentElement.scrollWidth>innerWidth,chartOverflow:document.querySelector('.pd-conversion-quick-table').scrollWidth>document.querySelector('.pd-conversion-quick-table').clientWidth+2,warningBefore:[...document.querySelectorAll('main p')].some(p=>p.textContent.includes('do not change airspeed type or turn fuel volume into mass')&&Boolean(p.compareDocumentPosition(document.querySelector('#quick-conversions'))&Node.DOCUMENT_POSITION_FOLLOWING))}));
  assert(measurements.heading<600&&measurements.first<700&&measurements.pressure<880,JSON.stringify(measurements));
  assert(!measurements.overflow&&!measurements.chartOverflow,JSON.stringify(measurements));assert(measurements.warningBefore);
  const speed=chart.getByRole('link',{name:'Open speed converter'});await speed.focus();
  assert(await speed.evaluate(a=>a===document.activeElement&&getComputedStyle(a).textDecorationLine.includes('underline')));
  await page.keyboard.press('Enter');await page.waitForURL('**/calculators/speed-conversion/');
  assert.equal(await page.locator('h1').count(),1);
  await page.goBack();await page.locator('#quick-conversions').waitFor();
  assert.deepEqual(errors,[]);console.log(width,JSON.stringify(measurements));
  await page.close();
 }
}finally{await browser.close()}
