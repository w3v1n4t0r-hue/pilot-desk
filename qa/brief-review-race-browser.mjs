import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const origin='https://pd.test',key='pd-saved-flights',progressKey='pd-flight-progress:qa-flight';
const base={id:'qa-flight',name:'Original fixture',route:'QA-A,47,-97 QA-B,46,-97',aircraftId:'',tas:100,burn:8,windDir:270,windSpeed:0,variation:0,notes:'Original notes',createdAt:1000,updatedAt:2000,lastReviewedAt:null};
const other={...base,id:'qa-other',name:'Other fixture'};
const modified={...base,name:'Edited fixture',notes:'New notes',tas:125,updatedAt:3000};
const baseline=process.env.PD_BRIEF_RACE_BASELINE==='1';
const browser=await chromium.launch({headless:true});
try{
 for(const width of baseline?[390]:[320,390,1366]){
  for(const stage of baseline?['edit','delete']:['unchanged','edit','same-time-edit','delete','other','review-only','storage-failure','quick']){
   const context=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block',reducedMotion:'reduce'});
   let release,started;
   const gate=new Promise(r=>release=r),requestStarted=new Promise(r=>started=r);
   let requests=0;
   await context.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin)return route.abort();
    if(['/api/weather','/api/procedures'].includes(u.pathname)){
     requests++;started();await gate;
     return route.fulfill({json:u.pathname==='/api/weather'?{station:'QA',source:'Fixture',metar:{rawOb:'FICTIONAL',obsTime:Date.now()-60000}}:{procedures:[]}});
    }
    if(/^\/assets\/supabase-client(?:\.[a-f0-9]+)?\.js$/.test(u.pathname))return route.fulfill({contentType:'application/javascript',body:'export async function getPilotDeskClient(){return {auth:{getSession:async()=>({data:{session:null}}),onAuthStateChange:()=>({})}}}'});
    if(u.pathname.startsWith('/api/'))return route.fulfill({status:503,json:{error:'Offline fixture'}});
    const file=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
    return route.fulfill({path:file,contentType:/\.(mjs|js)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined});
   });
   const writer=await context.newPage();
   await writer.goto(origin+'/offline.html',{waitUntil:'domcontentloaded'});
   await writer.evaluate(({key,base,other})=>{
    localStorage.setItem(key,JSON.stringify([base,other]));localStorage.setItem('pd-flight-migration-v2','true');
    localStorage.setItem('pd-active-flight',base.id);
   },{key,base,other});
   const page=await context.newPage();
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   const dest='/flight-brief.html?id='+base.id;
   // A quick brief is independent of any active saved flight.
   await page.goto(origin+(stage==='quick'?'/flight-brief.html?route='+encodeURIComponent(base.route)+'&tas=100&burn=8&windDir=270&windSpeed=0&variation=0':dest),{waitUntil:'domcontentloaded'});
   let timeout;try{await Promise.race([requestStarted,new Promise((_,r)=>{timeout=setTimeout(()=>r(Error('Brief never requested fixture context')),10000)})])}finally{clearTimeout(timeout)}
   if(stage==='edit'||stage==='same-time-edit'||stage==='delete'||stage==='other'||stage==='review-only'){
    const next=stage==='edit'?[modified,other]:stage==='same-time-edit'?[{...modified,updatedAt:base.updatedAt},other]:stage==='delete'?[other]:stage==='review-only'?[{...base,lastReviewedAt:Date.now()+60000},other]:[base,{...other,notes:'Unrelated new notes'}];
    await writer.evaluate(({key,next})=>localStorage.setItem(key,JSON.stringify(next)),{key,next});
   }
   if(stage==='storage-failure')await page.evaluate(key=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===key)throw new DOMException('Fixture quota','QuotaExceededError');return original.call(this,k,v)}},key);
   release();
   await page.waitForFunction(()=>!/Building|Resolving/.test(document.querySelector('#briefStatus').textContent));
   const saved=await writer.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
   const current=saved.find(f=>f.id===base.id),status=await page.locator('#briefStatus').textContent();
   const progress=await writer.evaluate(k=>JSON.parse(localStorage.getItem(k)||'{}'),progressKey);
   if(baseline){console.log('BASELINE',stage,{current:current?.name,notes:current?.notes,reviewed:!!current?.lastReviewedAt,progress:!!progress.review,status});assert.equal(current?.name,'Original fixture');}
   else if(stage==='edit'||stage==='same-time-edit'||stage==='delete'){
    assert.deepEqual(current,stage==='delete'?undefined:stage==='edit'?modified:{...modified,updatedAt:base.updatedAt});
    assert.match(status,/changed|removed/i);assert.equal(await page.locator('#briefPrint').count(),0);
    assert.equal(progress.review,undefined);
    if(stage!=='delete')assert.equal(await page.getByRole('link',{name:'Reload updated brief'}).getAttribute('href'),'/flight-brief.html?id='+base.id);
   }else if(stage==='storage-failure'){
    assert.deepEqual(current,base);assert.match(status,/review.*not saved/i);assert.equal(progress.review,undefined);
    assert.equal(await page.locator('#briefPrint').count(),1);
   }else if(stage==='quick'){
    assert.deepEqual(current,base);assert.equal(progress.review,undefined);
   }else{
    assert.ok(current.lastReviewedAt>base.updatedAt);if(stage==='review-only')assert.ok(current.lastReviewedAt>Date.now(),'Do not regress a newer review stamp');assert.deepEqual({...current,lastReviewedAt:null},base);
    assert.equal(saved[1].notes,stage==='other'?'Unrelated new notes':other.notes);
    assert.ok(progress.review);assert.equal(await page.locator('#briefPrint').count(),1);
   }
   assert.ok(requests>=4);assert.deepEqual(errors,[]);
   await context.close();
   console.log(width,stage,'passed');
  }
 }
}finally{await browser.close()}
