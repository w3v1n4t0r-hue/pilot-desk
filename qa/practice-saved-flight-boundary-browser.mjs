import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist'),origin='https://pd.test';
const sample={id:'sample',name:'Fictional exercise',route:'PRACTICE-NORTH,47.5,-98 PRACTICE-SOUTH,46.5,-98',updatedAt:100};
const mixed={id:'mixed',name:'Mixed legacy exercise',route:'KGFK practice-mid,47,-98',updatedAt:90};
const real={id:'real',name:'Normal route',route:'KGFK KFAR',updatedAt:10};
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
try{
 for(const width of [320,390,1366]){
  const context=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block',reducedMotion:'reduce'});
  let isPro=true,missingClassifier=false;const aviation=[],errors=[];
  await context.addInitScript(({sample,mixed,real})=>{
   if(sessionStorage.getItem('seeded'))return;sessionStorage.setItem('seeded','1');
   localStorage.setItem('pd-saved-flights',JSON.stringify([sample,mixed,real]));localStorage.setItem('pd-active-flight',sample.id);
   localStorage.setItem('pd-route-last',JSON.stringify({route:sample.route}));
  },{sample,mixed,real});
  await context.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.hostname!=='pd.test')return route.abort();
   if(missingClassifier&&/^\/assets\/navlog-core(?:\.[0-9a-f]+)?\.js$/.test(u.pathname))return route.fulfill({status:404,body:''});
   if(/^\/assets\/billing(?:\.[0-9a-f]+)?\.js$/.test(u.pathname))return route.fulfill({contentType:'application/javascript',body:`window.PilotDeskBilling={ready:Promise.resolve(),snapshot:()=>({isPro:${isPro}})};`});
   if(u.pathname.startsWith('/api/')){
    if(/^\/api\/(weather|notams|tfrs|navdata|navigation|procedures|winds-aloft)$/.test(u.pathname))aviation.push(u.pathname+u.search);
    return route.fulfill({status:503,json:{error:'Local fixture only'}});
   }
   const file=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
   return route.fulfill({path:file,contentType:/\.(mjs|js)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined});
  });
  const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
  const go=p=>page.goto(origin+p,{waitUntil:'domcontentloaded'});
  await go('/flights.html');
  const sampleCard=page.locator('.pd-saved-flight-card').filter({hasText:sample.name});await sampleCard.waitFor();
  const realCard=page.locator('.pd-saved-flight-card').filter({hasText:real.name});await realCard.waitFor();
  assert.equal(await page.locator('[data-practice-flight]').count(),2,'Both exact and mixed-case legacy practice routes are identified');
  for(const [name,id] of [[sample.name,sample.id],[mixed.name,mixed.id]]){
   const card=page.locator('.pd-saved-flight-card').filter({hasText:name});
   assert.match(await card.innerText(),/Fictional practice waypoints.*Not for flight planning/s);
   assert.equal(await card.locator('a').count(),1);
   assert.equal(await card.getByRole('link',{name:'Reopen practice navlog'}).getAttribute('href'),'/route-planner.html?flight='+id);
   assert.equal(await card.getByRole('button',{name:'Delete',exact:true}).count(),1);
  }
  assert.equal(await page.locator('#pdSavedFlightResume').getByRole('link',{name:'Reopen practice navlog'}).getAttribute('href'),'/route-planner.html?flight=sample');
  assert.equal(await realCard.getByRole('link',{name:'Free brief'}).getAttribute('href'),'/flight-brief.html?id=real');
  assert.equal(await realCard.getByRole('link',{name:'Pro preflight'}).getAttribute('href'),'/preflight-brief.html?id=real');
  assert.equal(await realCard.getByRole('button',{name:'Copy for tomorrow'}).count(),1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  for(const plan of [true,false]){
   isPro=plan;await go('/preflight-brief.html?id=sample');
   const access=page.locator('#pdPreflightAccess');
   await access.getByRole('heading',{name:'Practice navlog'}).waitFor();
   assert.match(await access.innerText(),/Not for flight planning/);
   assert.equal(await access.getByRole('link',{name:'Reopen practice navlog'}).getAttribute('href'),'/route-planner.html?flight=sample');
   assert.equal(await page.locator('#pdPreflightControls').isVisible(),false);
   assert.equal(await page.locator('#pdPreflightOutput').isVisible(),false);
   assert.deepEqual(aviation,[],'Direct sample preflight must never issue aviation requests');
  }
  isPro=true;await go('/preflight-brief.html');
  const controls=page.locator('#pdPreflightControls');await controls.waitFor();
  const select=page.locator('#pdPreflightFlight');
  assert.deepEqual(await select.locator('option').evaluateAll(os=>os.map(o=>o.value)),['real'],'Practice saves and legacy recent route are excluded');
  await page.locator('#pdBuildPreflight').click();
  await page.getByText('Pro preflight workspace ready.',{exact:false}).waitFor();
  assert.ok(aviation.some(x=>x==='/api/weather?station=KGFK'),'Normal Pro route still reaches its expected fixture endpoint');
  assert.ok(!aviation.some(x=>/practice/i.test(x)));
  const realCalls=aviation.length;
  // The selected flight can change after the dropdown is populated; guard the build itself too.
  await page.evaluate(()=>{const all=JSON.parse(localStorage.getItem('pd-saved-flights'));all.find(f=>f.id==='real').route='KGFK practice-mid,47,-98';localStorage.setItem('pd-saved-flights',JSON.stringify(all))});
  await page.locator('#pdBuildPreflight').click();
  await page.locator('#pdPreflightStatus').getByText('Not for flight planning.',{exact:false}).waitFor();
  assert.equal(aviation.length,realCalls,'A selection changed into practice cannot issue new aviation calls');
  assert.equal(await page.locator('#pdPreflightOutput').isVisible(),false,'Previous real result cannot remain on a rejected sample');
  await go('/preflight-brief.html');await controls.waitFor();
  assert.equal(await select.locator('option').count(),0);
  assert.equal(await page.locator('#pdBuildPreflight').isDisabled(),true);
  assert.match(await page.locator('#pdPreflightStatus').innerText(),/No real saved route/);
  assert.equal(aviation.length,realCalls);
  missingClassifier=true;await go('/flights.html');
  await page.getByRole('heading',{name:'Saved flight actions could not load'}).waitFor();
  assert.equal(await page.locator('#savedFlights a').count(),0);
  await go('/preflight-brief.html?id=sample');
  await page.getByRole('heading',{name:'Preflight route checks unavailable'}).waitFor();
  assert.equal(await controls.isVisible(),false);
  assert.equal(aviation.length,realCalls);
  assert.deepEqual(errors,[]);
  console.log('PASS '+width+'px: sample-only resume, real card controls, Pro/Free direct guard, filtered selector, stale-selection guard and no fictional aviation requests.');
  await context.close();
 }
}finally{await browser.close()}
