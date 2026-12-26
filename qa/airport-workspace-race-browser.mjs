import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'.');
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
const A='KQAA',B='KQBB';
const names={[A]:'Synthetic Alpha',[B]:'Synthetic Bravo'};
const json=(route,body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}};
const within=async(promise,label)=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Timed out: '+label)),10000)})])}finally{clearTimeout(timer)}};
const gate=()=>({entered:deferred(),released:deferred(),finished:deferred()});
const makeWeather=id=>({station:id,resolvedStation:id,metar:{icaoId:id,name:names[id],rawOb:id+' SYNTHETIC WEATHER',lat:id===A?44:45,lon:-95,elev:100,obsTime:Date.now()/1000,wdir:40,wspd:8,visib:10,fltCat:'VFR'},airport:{icaoId:id,name:names[id]}});
const makeProc=id=>({station:id,cycle:'2613',procedures:[{type:'APD',name:id+' SYNTHETIC DIAGRAM',pdfName:id+'.PDF'}]});
async function run(width,scenario){
 const page=await browser.newPage({viewport:{width,height:900}});const errors=[];page.on('pageerror',error=>errors.push(error.message));
 const wait=gate(),requestLog=[];
 const selected=(pathname,id)=>id===A&&((['search','typing'].includes(scenario)&&pathname==='/api/airport-search')||(['weather','new-failure'].includes(scenario)&&pathname==='/api/weather')||(scenario==='procedure'&&pathname==='/api/procedures')||(scenario==='nearby'&&pathname==='/api/nearby-airports')||(scenario==='failure'&&pathname==='/api/airport-search'));
 await page.route('**/*',async route=>{
  const u=new URL(route.request().url());if(u.hostname!=='pd.test')return route.abort();
  const p=u.pathname;
  if(p.startsWith('/api/')){
   const id=u.searchParams.get('q')||u.searchParams.get('station')||u.searchParams.get('ident')||u.searchParams.get('exclude');
   requestLog.push([p,id]);const held=selected(p,id);if(held){wait.entered.resolve();await wait.released.promise}
   try{
    if(p==='/api/airport-search'){
     if((scenario==='failure'&&id===A)||id==='failed search')return await json(route,{error:'Synthetic old failure'},503);
     if(id==='no match')return await json(route,{results:[]});
     if(id==='two airports')return await json(route,{results:[{id:A,name:names[A]},{id:B,name:names[B]}]});
     return await json(route,{results:[{id,name:names[id]}]});
    }
    if(p==='/api/weather')return await json(route,makeWeather(id));
    if(p==='/api/procedures')return await json(route,makeProc(id));
    if(p==='/api/nearby-airports')return await json(route,{results:[{id:id===A?'KQAC':'KQBC',distanceNm:12}]});
    return await json(route,{error:'Fixture unavailable'},503);
   }finally{if(held)wait.finished.resolve()}
  }
  const file=path.resolve(root,'.'+p);
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404});
  return route.fulfill({path:file,contentType:/\.(mjs|js)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined});
 });
 const submit=async q=>{await page.locator('#airportQuery').fill(q);await page.locator('#airportForm button').click()};
 const ready=async id=>{await page.waitForFunction(id=>document.querySelector('#airportDashboard h1')?.textContent===id,id);assert.match(await page.locator('#airportStatus').textContent(),new RegExp(id+' workspace ready'))};
 const verify=async id=>{
  await ready(id);
  assert.equal(await page.locator('#airportDashboard h1').textContent(),id);
  assert.match(await page.locator('#airportDashboard .pd-raw-report').textContent(),new RegExp(id+' SYNTHETIC WEATHER'));
  assert.match(await page.locator('#airportDashboard').textContent(),new RegExp(id+' SYNTHETIC DIAGRAM'));
  assert.equal(new URL(page.url()).searchParams.get('id'),id);
  assert.equal(await page.evaluate(()=>localStorage.getItem('pd-last-airport')),id);
  assert.equal(await page.locator('#airportDashboard a[href*="route-planner"]').getAttribute('href'),'/route-planner.html?route='+encodeURIComponent(id+' '));
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow');
 };
 try{
  if(['weather','nearby','procedure'].includes(scenario)){
   await page.addInitScript(([A,B])=>localStorage.setItem('pd-favorite-airports',JSON.stringify([{id:A,name:'Alpha'},{id:B,name:'Bravo'}])),[A,B]);
  }
  await page.goto('https://pd.test/airport.html');
  if(scenario==='typing'){
   await submit(A);await within(wait.entered.promise,'fixture request');
   await page.locator('#airportQuery').fill('unsubmitted query');
   wait.released.resolve();await within(wait.finished.promise,'released fixture response');
   await verify(A);assert.equal(await page.locator('#airportQuery').inputValue(),'unsubmitted query');
   await submit(B);await verify(B);
  }else if(scenario==='new-failure'){
   await submit(A);await within(wait.entered.promise,'fixture request');await submit('failed search');
   await page.waitForFunction(()=>document.querySelector('#airportStatus').textContent.includes('Synthetic old failure'));
   wait.released.resolve();await within(wait.finished.promise,'released fixture response');await page.waitForTimeout(350);
   assert.equal(await page.locator('#airportDashboard h1').count(),0,'old airport rendered after the newest search failed');
   assert.match(await page.locator('#airportStatus').textContent(),/Synthetic old failure/);
   assert.equal(new URL(page.url()).searchParams.get('q'),'failed search');
   assert.equal(await page.evaluate(()=>localStorage.getItem('pd-last-airport')),null);
   await submit(B);await verify(B);
  }else if(scenario==='empty'){
   await submit(B);await verify(B);await submit('no match');
   await page.waitForFunction(()=>document.querySelector('#airportStatus').textContent.includes('No matching'));
   assert.equal(await page.locator('#airportDashboard h1').count(),0,'old workspace after an empty search');
   assert.equal(await page.locator('#airportDashboard a[href*="route-planner"]').count(),0,'old action after an empty search');
   assert.equal(new URL(page.url()).searchParams.get('q'),'no match');
   assert.equal(await page.evaluate(()=>localStorage.getItem('pd-last-airport')),B,'empty search should not erase last successful airport');
   await submit('failed search');await page.waitForFunction(()=>document.querySelector('#airportStatus').textContent.includes('Synthetic old failure'));
   assert.equal(await page.locator('#airportDashboard h1').count(),0,'old workspace after a failed search');
   await submit('two airports');await page.locator('[data-airport="'+A+'"]').waitFor();
   assert.equal(await page.locator('#airportDashboard h1').count(),0,'old workspace behind new results');
   await page.locator('[data-airport="'+A+'"]').click();await verify(A);await page.reload();await verify(A);
  }else{
   if(['weather','nearby','procedure'].includes(scenario))await page.locator('[data-fav="'+A+'"]').click();else await submit(A);
   await within(wait.entered.promise,'fixture request');
   if(scenario==='nearby')await page.locator('[data-fav="'+B+'"]').click();else await submit(B);
   await verify(B);
   wait.released.resolve();await within(wait.finished.promise,'released fixture response');
   // Let fetch completion and all follow-on Promise continuations run.
   await page.waitForTimeout(350);
   assert.equal(await page.locator('#airportDashboard h1').textContent(),B,'older airport replaced latest selection');
   assert.match(await page.locator('#airportStatus').textContent(),new RegExp(B+' workspace ready'),'older failure/status replaced latest selection');
   await verify(B);
   if(scenario==='search')assert.ok(!requestLog.some(([p,id])=>p==='/api/weather'&&id===A),'superseded result launched a new load');
   if(['weather','procedure'].includes(scenario))assert.ok(!requestLog.some(([p,id])=>p==='/api/nearby-airports'&&id===A),'superseded load launched nearby lookup');
   assert.equal(await page.locator('#airportQuery').inputValue(),B,'search field did not follow selected airport');
   await page.locator('#airportFavorite').click();
   const favorites=await page.evaluate(()=>JSON.parse(localStorage.getItem('pd-favorite-airports')||'[]').map(x=>x.id));
   if(['weather','nearby','procedure'].includes(scenario))assert.deepEqual(favorites,[A]);else assert.deepEqual(favorites,[B]);
  }
  assert.deepEqual(errors,[]);console.log(width,scenario,'passed');
 }finally{wait.released.resolve();await page.close()}
}
try{for(const width of [320,390,1366])for(const scenario of ['search','weather','procedure','nearby','failure','new-failure','empty','typing'])await run(width,scenario)}finally{await browser.close()}
