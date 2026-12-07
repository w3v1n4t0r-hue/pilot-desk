import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const shots=process.env.PILOTDESK_SHOTS;
if(shots)fs.mkdirSync(shots,{recursive:true});
const browser=await chromium.launch({headless:true,args:['--disable-webgl'],...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
try{
 const page=await browser.newPage({viewport:{width:1366,height:880}});
 page.setDefaultTimeout(6500);page.setDefaultNavigationTimeout(12000);
 await page.route('**/*',route=>{
   const u=new URL(route.request().url());
   const question=index=>({id:'q'+index,index,total:2,area:'Test',prompt:'Fixture question '+index,options:['A','B','C'],difficulty:'applied'});
   if(u.pathname==='/functions/v1/written-prep'){
     const req=route.request(),data=req.method()==='POST'?req.postDataJSON():{};
     const body=data.action==='start'?{session:{id:'qa-session',mode:'learn',total:2,question:question(0)}}:data.action==='answer'?{feedback:{correct:true,correctIndex:0,correctAnswer:'A',explanation:'Fixture explanation'},nextQuestion:question(1)}:{topics:[],bankSize:2};
     return route.fulfill({json:body,headers:{'Access-Control-Allow-Origin':'*'}});
   }
   if(/^\/assets\/supabase-client(?:\.[0-9a-f]+)?\.js$/.test(u.pathname))return route.fulfill({contentType:'application/javascript',body:'export async function getPilotDeskClient(){return {auth:{getSession:async()=>({data:{session:{access_token:"fixture",user:{}}}}),onAuthStateChange:()=>({})}}}'});
   if(u.hostname==='unpkg.com'&&u.pathname.includes('/leaflet@1.9.4/dist/')){
     const file=u.pathname.endsWith('.js')?process.env.PILOTDESK_LEAFLET_JS:process.env.PILOTDESK_LEAFLET_CSS;
     if(file)return route.fulfill({path:file});
   }
   if(u.hostname!=='pd.test')return route.abort();
   const file=path.resolve(root,'.'+u.pathname+(u.pathname.endsWith('/')?'index.html':''));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});
   return route.fulfill({path:file,contentType:/\.(js|mjs)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined});
 });
 const go=p=>page.goto('https://pd.test'+p);
 const rect=locator=>locator.evaluate(el=>el.getBoundingClientRect().toJSON());
 for(const width of [320,390,1366]){
   await page.setViewportSize({width,height:880});
   await go('/flight-training.html');
   const written=page.getByRole('link',{name:'Start written practice'});
   await written.waitFor();
   assert.equal(await written.getAttribute('href'),'/written-prep.html');
   assert.equal(await page.getByRole('link',{name:'Open oral prep'}).getAttribute('href'),'/learn/oral-exam/');
   assert((await rect(written)).bottom<600,'Guest action remains above the fold on mobile');
   const resources=page.locator('.learn-resource-drawer');
   assert.equal(await resources.evaluate(el=>el.open),false);
   for(const p of ['/guides.html','/daily/','/training/acs-far-reference.html','/faa-sample-questions.html'])assert.equal(await resources.locator('a[href="'+p+'"]').count(),1,p);
   await page.evaluate(()=>localStorage.setItem('pd-written-track','cfi'));
   await page.reload();
   const resume=page.getByRole('link',{name:'Continue studying',exact:true});
   await resume.waitFor();
   assert.equal(await resume.getAttribute('href'),'/written-prep.html?track=cfi');
   assert((await rect(resume)).bottom<(await rect(written)).top,'Resume takes priority over starting over');
   await page.evaluate(()=>localStorage.removeItem('pd-written-track'));
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   if(shots&&width!==320)await page.screenshot({path:path.join(shots,'learn-'+width+'.png')});
 }
 await go('/flight-training.html#ratings');
 assert.equal(await page.locator('.learn-resource-drawer').evaluate(el=>el.open),true,'Direct links open the resource drawer');
 await page.getByRole('button',{name:'Learn',exact:true}).click();
 assert.deepEqual(await page.locator('[data-section="Learn"] .pd-nav-menu a').evaluateAll(nodes=>nodes.map(a=>a.getAttribute('href'))),['/flight-training.html','/written-prep.html','/learn/oral-exam/','/daily/']);
 await page.keyboard.press('Escape');
 await go('/written-prep.html');
 const prepResources=page.locator('.pd-prep-resources');
 for(const p of ['/faa-sample-questions.html','/learn/coverage/','/learn/study-plan/'])assert.equal(await prepResources.locator('a[href="'+p+'"]').count(),1);
 assert.equal(await prepResources.evaluate(el=>el.open),false);
 const progress=page.getByRole('progressbar',{name:'Questions answered'});
 await page.locator('#pdPrepModes [data-mode="learn"]').click();
 await progress.waitFor();
 assert.equal(await progress.getAttribute('aria-valuenow'),'0');
 await page.locator('.pd-prep-option').first().click();
 assert.equal(await page.locator('input[name="pdPrepChoice"]').first().isChecked(),true);
 await page.locator('#pdPrepAnswer').click();
 await page.locator('#pdPrepFeedback').waitFor();
 assert.equal(await progress.getAttribute('aria-valuenow'),'50');
 assert.equal(await page.locator('#pdPrepPrompt').textContent(),'Fixture question 0','Feedback remains on the answered question');
 await page.locator('#pdPrepNext').click();
 assert.equal(await page.locator('#pdPrepPrompt').textContent(),'Fixture question 1');
 assert.equal(await progress.getAttribute('aria-valuenow'),'50');

 for(const [url,field,heading] of [['/airport.html','#airportQuery','Before you use the airport data'],['/procedures.html','#procIdent','Before you brief the plate']]){
   await go(url);
   const beforeNote=await page.locator(field).evaluate((el,h)=>{const note=[...document.querySelectorAll('h2')].find(n=>n.textContent===h);return !!(el.compareDocumentPosition(note)&Node.DOCUMENT_POSITION_FOLLOWING)},heading);
   assert(beforeNote,'Lookup should precede supporting information');
   assert.equal(await page.locator('main .safety-strip').count(),1,'Operational warning retained');
 }
 await go('/calculators/crosswind/');
 const diagram=page.locator('.pd-calculator-diagram svg');
 const arrow=diagram.locator('[data-wind-bearing]');
 const bearing=page.locator('#windDir');
 await diagram.waitFor();
 const inputBearing=async value=>{await bearing.fill(value);await page.getByRole('button',{name:'Calculate',exact:true}).click()};
 const angle=async()=>Number((await arrow.getAttribute('transform')).match(/rotate\(([^)]+)\)/)[1]);
 await page.emulateMedia({reducedMotion:'reduce'});
 await inputBearing('359');
 await page.waitForFunction(()=>document.querySelector('.pd-calculator-diagram svg')?.getAttribute('aria-label')?.startsWith('Runway wind')&&document.querySelector('[data-wind-bearing]')?.getAttribute('transform')?.match(/rotate\((-1|359)\)/));
 const before=await angle();
 await page.emulateMedia({reducedMotion:'no-preference'});
 await inputBearing('1');
 const output=await page.locator('#out0').textContent();
 assert(output&&output!=='—','Numerical output must not wait for diagram motion');
 await page.waitForFunction(()=>/rotate\((1|361)\)/.test(document.querySelector('[data-wind-bearing]')?.getAttribute('transform')),null,{timeout:4000});
 assert.equal(Math.round((await angle())-before),2,'Shortest turn across north');
 await bearing.press('ControlOrMeta+a');
 await bearing.press('Backspace');
 assert.equal(await bearing.inputValue(),'','Clearing wind direction leaves no numeric input');
 await diagram.waitFor({state:'hidden'});
 await page.emulateMedia({reducedMotion:'reduce'});
 await inputBearing('250');
 await diagram.waitFor();
 assert.equal(((Math.round(await angle())%360)+360)%360,250,'Reduced motion restores the correct final wind bearing');
 if(shots)await page.screenshot({path:path.join(shots,'crosswind.png')});
 if(process.env.PILOTDESK_LEAFLET_JS&&process.env.PILOTDESK_LEAFLET_CSS){
   await page.setViewportSize({width:390,height:880});
   await go('/route-planner.html#map=-97.2/47.9/9/sectional');
   await page.locator('body.rp-canvas-ready').waitFor({state:'attached'});
   const toggle=page.locator('#rpEditorToggle'),map=page.locator('#rpMap');
   let box=await rect(toggle),chart=await rect(map);
   assert(box.height>=44&&box.bottom<=chart.top&&box.right<=390,'Primary mobile route action fits above chart');
   await toggle.click();
   await page.locator('#rpRoute').fill('A,47.9,-97.2 B,47.2,-96.8');
   await page.locator('#rpBuild').click();
   await page.waitForFunction(()=>window.pdNavlogResult?.totalDistance>0);
   await page.locator('#rpCanvasView').selectOption('navlog');
   const row=page.locator('.rp-leg-row').first();
   await row.focus();
   await page.keyboard.press('Enter');
   assert.equal(await row.getAttribute('data-active'),'true');
   await page.getByRole('button',{name:'Show selected leg on chart'}).click();
   await page.locator('#rpPlanningTool').waitFor({state:'hidden'});
   // Chromium queues the dialog close event that restores focus after hiding it.
   await page.waitForFunction(()=>document.activeElement?.id==='rpEditorToggle',null,{timeout:2000});
   assert.equal(await page.locator('.pd-route-leg-vector').first().getAttribute('stroke'),'#e6b0ff');
   chart=await rect(map);assert(chart.height>150,'The chart stays visible under the opened editor');
   if(shots)await page.screenshot({path:path.join(shots,'planner-390.png')});
   console.log('Planner mobile and keyboard navlog handoff passed.');
 }else throw Error('Set both PILOTDESK_LEAFLET_JS and PILOTDESK_LEAFLET_CSS to test the planner.');
 console.log('Visual priorities passed: guest and returning Learn at 320/390/1366 px; short Learn menu; Written Prep resource disclosure; first-task airport/procedure layouts; shortest-path crosswind, invalid inputs, and reduced motion.');
}finally{await browser.close()}
