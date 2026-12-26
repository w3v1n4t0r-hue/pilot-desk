import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const origin='https://pd.test',key='pd-saved-flights';
const base={id:'qa-flight',name:'QA saved draft',route:'QA-A,47,-97 QA-B,46,-97',aircraftId:'',tas:100,burn:8,windDir:270,windSpeed:0,variation:0,createdAt:1000,updatedAt:2000};
const baseline=process.env.PD_BRIEF_INPUT_BASELINE==='1';
const browser=await chromium.launch({headless:true});
try{
 for(const width of baseline?[390]:[320,390,1366]){
  const context=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block',reducedMotion:'reduce'});
  let reads=0;
  await context.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==origin)return route.abort();
   if(['/api/weather','/api/procedures','/api/navdata'].includes(u.pathname))reads++;
   if(u.pathname==='/api/weather')return route.fulfill({json:{source:'Fixture',station:'QA',metar:{rawOb:'FICTIONAL',obsTime:Date.now()-60000}}});
   if(u.pathname==='/api/procedures')return route.fulfill({json:{procedures:[]}});
   if(/^\/assets\/supabase-client(?:\.[a-f0-9]+)?\.js$/.test(u.pathname))return route.fulfill({contentType:'application/javascript',body:'export async function getPilotDeskClient(){return {auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({})}}}'});
   if(u.pathname.startsWith('/api/'))return route.fulfill({status:503,json:{error:'Offline fixture'}});
   const file=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
   return route.fulfill({path:file,contentType:/\.(mjs|js)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined});
  });
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+'/flights.html',{waitUntil:'load'});
  await page.locator('#flightName').fill(base.name);
  await page.locator('#flightRoute').fill(base.route);
  await page.locator('#flightTas').fill('');await page.locator('#flightBurn').fill('');
  await page.locator('#flightWindDir').fill('');await page.locator('#flightWindSpeed').fill('');await page.locator('#flightVariation').fill('');
  await page.locator('#flightForm button[type=submit]').click();
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)||'[]').length===1,key);
  const saved=await page.evaluate(key=>JSON.parse(localStorage.getItem(key))[0],key);
  assert.equal(saved.tas,'');assert.equal(saved.burn,'');assert.equal(saved.windDir,'');assert.equal(saved.windSpeed,'');assert.equal(saved.variation,'');
  const id=saved.id,before=reads;
  await page.getByRole('link',{name:'Free brief',exact:true}).click();
  await page.waitForFunction(()=>/Flight brief generated|Planning inputs needed/.test(document.querySelector('#briefStatus')?.textContent||''));
  const body=await page.locator('#briefContent').innerText();
  if(baseline){
   assert.match(body,/Planning TAS\s+120 kt/);
   assert.match(body,/Fuel burn\s+10\.0 GPH/);
   assert.match(body,/Planning wind\s+270° \/ 20 kt/);
   assert.ok(reads>before);console.log('BASELINE: draft saved with five empty fields, then displays 120 kt/10 GPH/270°20 kt/0° estimates');
   await context.close();continue;
  }
  const checkBlocked=async (names,oldReads)=>{
   await page.getByRole('heading',{name:'Planning inputs needed'}).waitFor();
   const content=await page.locator('#briefContent').innerText();
   for(const name of names)assert.ok(content.includes(name),'Missing field name: '+name);
   assert.ok(!/Estimated time|Planned fuel|Route \+ navlog/.test(content));assert.equal(await page.locator('#briefPrint').count(),0);
   assert.equal(reads,oldReads,'Missing inputs should not trigger context requests');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  };
  await checkBlocked(['Planning TAS','Fuel burn','Wind direction','Wind speed','Magnetic variation'],before);
  assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key))[0],key),saved,'No auto-filled or reviewed local data');
  assert.equal(await page.evaluate(id=>localStorage.getItem('pd-flight-progress:'+id),id),null);
  const handoff=page.getByRole('link',{name:'Edit in My Flights'});
  await handoff.focus();await handoff.press('Enter');assert.equal(new URL(page.url()).pathname,'/flights.html');
  await page.locator('button[data-edit]').click();
  await page.locator('#flightTas').fill('101');await page.locator('#flightBurn').fill('0');
  await page.locator('#flightWindDir').fill('0');await page.locator('#flightWindSpeed').fill('0');await page.locator('#flightVariation').fill('0');
  await page.locator('#flightForm button[type=submit]').click();
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)||'[]')[0]?.tas===101,key);
  await page.getByRole('link',{name:'Free brief',exact:true}).click();
  await page.getByRole('heading',{name:base.name,exact:true}).waitFor();
  assert.match(await page.locator('#briefContent').innerText(),/Planning TAS\s+101 kt/);
  assert.match(await page.locator('#briefContent').innerText(),/Fuel burn\s+0\.0 GPH/);
  assert.match(await page.locator('#briefContent').innerText(),/Planning wind\s+0° \/ 0 kt/);
  // A profile must not silently replace an incomplete snapshot.
  for(const [label,bad,names] of [
   ['profile-fallback',{...base,aircraftId:'qa-plane',tas:'',burn:''},['Planning TAS','Fuel burn']],
   ['invalid-values',{...base,tas:-1,burn:'not numeric',windDir:361,windSpeed:-5,variation:null},['Planning TAS','Fuel burn','Wind direction','Wind speed','Magnetic variation']],
   ['legacy-missing',{...base,tas:undefined,windSpeed:undefined},['Planning TAS','Wind speed']],
   ['invalid-types',{...base,tas:true,burn:[],variation:{}},['Planning TAS','Fuel burn','Magnetic variation']]
  ]){
   await page.evaluate(({key,bad})=>{localStorage.setItem(key,JSON.stringify([bad]));localStorage.setItem('pd-aircraft',JSON.stringify([{id:'qa-plane',name:'Fixture plane',tas:120,fuelBurn:10}]))},{key,bad});
   const n=reads;await page.goto(origin+'/flight-brief.html?id='+base.id,{waitUntil:'domcontentloaded'});
   await checkBlocked(names,n);assert.deepEqual(await page.evaluate(key=>JSON.parse(localStorage.getItem(key))[0],key),JSON.parse(JSON.stringify(bad)),label);
  }
  // Missing or invalid quick-link inputs must not use demo defaults or record review.
  const q='/flight-brief.html?route='+encodeURIComponent(base.route),n=reads;
  await page.goto(origin+q+'&tas=bad&burn=0&windDir=0&windSpeed=0',{waitUntil:'domcontentloaded'});
  await checkBlocked(['Planning TAS','Magnetic variation'],n);
  await page.goto(origin+q+'&tas=100&burn=0&windDir=0&windSpeed=0&variation=0',{waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'Quick brief',exact:true}).waitFor();
  assert.match(await page.locator('#briefContent').innerText(),/Fuel burn\s+0\.0 GPH/);
  // A recent-route legacy record must also retain missing-versus-zero semantics.
  await page.evaluate(route=>localStorage.setItem('pd-route-last',JSON.stringify({route,tas:100,burn:0,wd:0,ws:0})),base.route);
  const recentReads=reads;await page.goto(origin+'/flight-brief.html',{waitUntil:'domcontentloaded'});
  await checkBlocked(['Magnetic variation'],recentReads);
  assert.deepEqual(errors,[]);
  await context.close();
  console.log(width,'blank draft → edit/reopen, explicit zero, profile fallback, invalid/legacy and quick-link cases passed');
 }
}finally{await browser.close()}
