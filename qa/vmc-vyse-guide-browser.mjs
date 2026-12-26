import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const origin='https://pd.test';
const guide='/guides/vmc-vs-vyse.html';
const hub='/guides/multiengine-checkride-study-guide.html';
const sitemap=fs.readFileSync(path.join(root,'sitemap.xml'),'utf8');
const browser=await chromium.launch({headless:true});
try {
  for(const width of [320,390,1366]){
    const context=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block',reducedMotion:'reduce'});
    await context.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin)return route.abort();
      if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,json:{error:'Offline fixture'}});
      const file=path.resolve(root,'.'+url.pathname+(url.pathname.endsWith('/')?'index.html':''));
      if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
      return route.fulfill({path:file,contentType:/\.(mjs|js)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined});
    });
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    assert.equal((await page.goto(origin+guide)).status(),200);
    await page.evaluate(()=>document.fonts.ready);
    const main=page.locator('main');
    const first=main.locator('p').filter({hasText:'VMC (red line)'}).first();
    assert.match(await first.innerText(),/VMC \(red line\).*minimum control speed.*critical engine inoperative.*VYSE \(blue line\).*best single-engine rate of climb/);
    assert.equal(await main.getByRole('heading',{level:1}).count(),1);
    assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://www.pilot-desk.com'+guide);
    const article=JSON.parse(await page.locator('script[data-pd-guide-schema]').textContent());
    assert.ok(sitemap.includes('<loc>https://www.pilot-desk.com'+guide+'</loc><lastmod>'+article.dateModified+'</lastmod>'));
    assert.match(await main.innerText(),/What does VMC mean\?/);
    assert.match(await main.innerText(),/What does VYSE mean\?/);
    const table=main.locator('table.source-table');
    assert.equal(await table.locator('thead th[scope=col]').count(),3);
    assert.equal(await table.locator('tbody th[scope=row]').count(),3);
    assert.match(await table.locator('tbody tr').last().innerText(),/Guarantees climb\?\s+No\s+No/);
    assert.match(await main.innerText(),/steady climb at constant airspeed requires positive excess power: power available minus power required/);
    assert.doesNotMatch(await main.innerText(),/drag exceeds the excess power/);
    assert.match(await main.innerText(),/Training reference only/);
    const early=main.getByRole('link',{name:'free multi-engine study guide',exact:true});
    assert.equal(await early.getAttribute('href'),hub);
    const metrics=await page.evaluate(()=>{
      const top=e=>Math.round(e.getBoundingClientRect().top+window.scrollY);
      const p=[...document.querySelectorAll('main p')].find(p=>p.textContent.includes('VMC (red line)'));
      const link=[...document.querySelectorAll('main a')].find(a=>a.textContent==='free multi-engine study guide');
      const table=document.querySelector('main .source-table');
      return {answerY:top(p),linkY:top(link),tableWidth:table.clientWidth,tableScrollWidth:table.scrollWidth,docWidth:document.documentElement.scrollWidth,viewport:innerWidth};
    });
    assert.ok(metrics.docWidth<=width+1,JSON.stringify(metrics));
    assert.ok(metrics.tableScrollWidth<=metrics.tableWidth+1,JSON.stringify(metrics));
    assert.ok(metrics.answerY<metrics.linkY&&metrics.linkY<880,JSON.stringify(metrics));
    assert.equal(await main.getByRole('link',{name:/Airplane Flying Handbook, Chapter 13/}).count(),1);
    assert.equal(await main.getByRole('link',{name:/Chapter 4, page 4-18/}).count(),1);
    await early.focus();
    assert.equal(await early.evaluate(e=>document.activeElement===e),true);
    await early.press('Enter');
    await page.waitForURL(origin+hub);
    assert.match(await page.locator('main h1').innerText(),/Multi-Engine Checkride Study Guide/i);
    assert.deepEqual(errors,[]);
    console.log(width,JSON.stringify(metrics));
    await context.close();
  }
} finally {await browser.close();}
