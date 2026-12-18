import fs from 'node:fs';import path from 'node:path';import assert from 'node:assert/strict';import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright'),root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'.');
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
const metar={icaoId:'KGFK',name:'Grand Forks',rawOb:'KGFK 150931Z 33015G25KT 1 1/2SM -SN BKN007 OVC020 M02/M05 A2996',temp:-2,dewp:-5,wdir:330,wspd:15,wgst:25,visib:1.5,altim:1014.56,fltCat:'IFR',obsTime:Date.now()/1000,lat:47.95,lon:-97.18,clouds:[{cover:'BKN',base:700},{cover:'OVC',base:2000}]};
try{const page=await browser.newPage({viewport:{width:1365,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.stack||e.message));
await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.hostname==='unpkg.com')return route.fulfill({path:url.pathname.endsWith('.js')?process.env.PILOTDESK_LEAFLET_JS:process.env.PILOTDESK_LEAFLET_CSS});if(url.hostname!=='pd.test')return route.abort();
if(url.pathname==='/api/notams'&&url.searchParams.get('capabilities')==='1')return route.fulfill({contentType:'application/json',body:'{"configured":false}'});
if(url.pathname==='/api/weather')return route.fulfill({contentType:'application/json',body:JSON.stringify({station:'KGFK',resolvedStation:'KGFK',metar,taf:null,airport:{icaoId:'KGFK',name:'Grand Forks'},fetchedAt:new Date().toISOString(),source:'AWC'})});
if(url.pathname.startsWith('/api/')&&!['/api/weather'].includes(url.pathname)&&url.searchParams.get('product')!=='metar')return route.fulfill({contentType:'application/json',body:JSON.stringify({geojson:{type:'FeatureCollection',features:[]},frames:[],fetchedAt:new Date().toISOString()})});
if(url.pathname==='/api/aviation-layers'&&url.searchParams.get('product')==='metar')return route.fulfill({contentType:'application/json',body:JSON.stringify({fetchedAt:new Date().toISOString(),geojson:{type:'FeatureCollection',features:[{type:'Feature',properties:metar,geometry:{type:'Point',coordinates:[-97.18,47.95]}}]}})});
if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,contentType:'application/json',body:'{"error":"Fixture unavailable"}'});const file=path.resolve(root,'.'+url.pathname);if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404});return route.fulfill({path:file,contentType:/\.(mjs|js)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined})});

await page.goto('https://pd.test/route-planner.html#map=-97.18/47.95/4/sectional');
await page.waitForFunction(()=>window.PilotDeskRoutePlanner?.getMap());
await page.locator('#rpLayersToggle').click();
await page.getByRole('tab',{name:'Navigation',exact:true}).click();
await page.getByRole('checkbox',{name:'Navaids',exact:true}).check();
await page.waitForFunction(()=>document.querySelector('[data-source-status="aero/navaids"]').textContent==='Zoom in');
await page.getByRole('checkbox',{name:'Obstacles',exact:true}).check();
await page.waitForFunction(()=>document.querySelector('[data-source-status="obstacles"]').textContent==='Zoom in');
await page.evaluate(()=>window.PilotDeskRoutePlanner.getMap().setView([47.95,-97.18],9,{animate:false}));
await page.waitForFunction(()=>document.querySelector('[data-source-status="aero/navaids"]').textContent==='No data');
await page.waitForFunction(()=>document.querySelector('[data-layer-status="obstacles"]').textContent==='0 symbols / 0 items');
assert.equal(await page.getByRole('checkbox',{name:'Navaids',exact:true}).isChecked(),true);
assert.equal(await page.locator('[data-source-status="obstacles"]').textContent(),'');
await page.evaluate(()=>window.PilotDeskRoutePlanner.getMap().setView([47.95,-97.18],4,{animate:false}));
await page.waitForFunction(()=>document.querySelector('[data-source-status="aero/navaids"]').textContent==='Zoom in');
for(const width of [390,1365]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.equal(await page.getByRole('checkbox',{name:'Navaids',exact:true}).isChecked(),true)}
assert.deepEqual(errors,[]);
console.log('Layer zoom browser passed: wide-area guidance, automatic recovery, retained selection, obstacle zoom status, and mobile layout.');
}finally{await browser.close()}
