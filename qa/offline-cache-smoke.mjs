import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const failures=[];
const check=(ok,msg)=>{if(!ok)failures.push(msg)};
const read=p=>fs.readFileSync(p,'utf8');

const sw=read('sw.js');
const bootstrap=read('assets/app-bootstrap.js');
const manifestPath='dist/assets/offline-precache.js';
check(fs.existsSync(manifestPath),'build must emit dist/assets/offline-precache.js');

const expectedRoutes=[];
function collect(dir){
  for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
    const p=path.join(dir,entry.name);
    if(entry.isDirectory()) collect(p);
    else if(entry.name==='index.html'){
      const rel=path.relative(process.cwd(),p).split(path.sep).join('/');
      expectedRoutes.push('/'+rel.replace(/index\.html$/,''));
    }
  }
}
collect(path.join(process.cwd(),'calculators'));
expectedRoutes.sort();

let generatedRoutes=[];
let generatedAssets=[];
if(fs.existsSync(manifestPath)){
  const sandbox={self:{}};
  vm.runInNewContext(read(manifestPath),sandbox,{filename:manifestPath});
  generatedRoutes=[...(sandbox.self.PILOTDESK_OFFLINE_CALCULATORS||[])].sort();
  generatedAssets=[...(sandbox.self.PILOTDESK_OFFLINE_ASSETS||[])].sort();
}

check(generatedRoutes.length===expectedRoutes.length,`offline manifest has ${generatedRoutes.length} calculator routes; expected ${expectedRoutes.length}`);
for(const route of expectedRoutes) check(generatedRoutes.includes(route),`offline manifest missing ${route}`);
for(const route of generatedRoutes) check(fs.existsSync(path.join('dist',route.slice(1),'index.html')),`built offline calculator route missing from dist: ${route}`);

for(const asset of ['/assets/styles.css','/assets/hub.css','/assets/site.js','/assets/safety.js','/assets/app-bootstrap.js']){
  check(generatedAssets.includes(asset),`generated calculator asset manifest missing ${asset}`);
}

for(const asset of ['/assets/styles-legacy.css','/assets/hub.css','/assets/experience.css','/assets/design-tokens.css','/assets/site.js','/assets/safety.js','/assets/app-bootstrap.js','/assets/navigation-core.js','/assets/global-nav.js','/assets/theme.js','/assets/features.js','/assets/calculator-ux.js','/assets/experience.js','/assets/update.js']){
  check(sw.includes(`'${asset}'`),`service worker CORE missing ${asset}`);
}
check(!sw.includes("'/assets/navigation-data.js'"),'offline core must not precache the full navigation/search/inventory bundle');
check(!sw.includes("'/assets/flight-store.js'"),'offline calculator core must not precache unrelated saved-flight storage');

check(sw.includes("importScripts('/assets/offline-precache.js')"),'service worker must import the generated calculator manifest');
check(sw.includes('...GENERATED_CALCULATORS'),'service worker must precache every generated calculator route');
check(sw.includes('migrateCalculatorEntries'),'service worker must preserve cached calculator pages during cache-version activation');
check(sw.includes("pathname.startsWith('/api/')")&&sw.includes("pathname.startsWith('/_vercel/')"),'same-origin live API paths must bypass the service-worker cache');
check(bootstrap.includes("serviceWorker.register('/sw.js')")&&bootstrap.includes('requestIdleCallback'),'app bootstrap must schedule service-worker registration shortly after load');

if(failures.length){
  console.error(`Offline cache checks failed with ${failures.length} issue(s):`);
  failures.forEach(x=>console.error(' - '+x));
  process.exit(1);
}
console.log(`Offline cache checks passed: ${generatedRoutes.length} calculator routes are deterministically precached with shared dependencies and cache migration safeguards.`);

const builtWorker=read('dist/sw.js');
const assetMap=JSON.parse(read('dist/assets/release-manifest.json')).assets;
async function simulateInstall({failPath, useAliases=true}={}){
  const urls=[], stored=new Map();
  let install;
  const worker={
    self:{addEventListener(name,handler){if(name==='install')install=handler;}},
    caches:{open:async()=>({put:async(url,response)=>{
      if(response.bodyUsed)throw new Error('Cache.put response body already consumed');
      stored.set(url,await response.text());
    }})},
    importScripts(){
      vm.runInContext(read(manifestPath),context,{filename:manifestPath});
      if(!useAliases) delete worker.self.PILOTDESK_OFFLINE_ASSET_ALIASES;
    },
    fetch:async(url,options)=>{
      urls.push(url);
      if(options?.cache!=='reload')throw new Error('Precache must fetch a fresh release');
      if(url===failPath)return new Response(null,{status:503});
      const type=url.endsWith('/')?url+'index.html':url;
      const file=path.join('dist',type.slice(1));
      return fs.existsSync(file)?new Response(read(file)):new Response(null,{status:404});
    }
  };
  const context=vm.createContext(worker);
  vm.runInContext(builtWorker,context,{filename:'dist/sw.js'});
  let installed;
  install({waitUntil(result){installed=result;}});
  await installed;
  return {urls,stored};
}

const normal=await simulateInstall();
const pairs=Object.entries(assetMap).filter(([old,versioned])=>normal.stored.has(old)&&normal.stored.has(versioned));
const verify=(ok,msg)=>{if(!ok)throw new Error(msg);};
verify(pairs.length>0,'expected cached legacy names and versioned counterparts');
for(const [old,versioned] of pairs){
  verify(!normal.urls.includes(old)&&normal.urls.includes(versioned),`redundant fetch or missing fingerprint: ${old}`);
  verify(normal.stored.get(old)===normal.stored.get(versioned)&&normal.stored.get(old)===read(path.join('dist',old.slice(1))),`cached bytes differ for ${old}`);
}
for(const route of expectedRoutes)verify(normal.stored.has(route),`install did not cache calculator ${route}`);
const [legacy,versioned]=pairs[0];
const fallback=await simulateInstall({failPath:versioned});
verify(fallback.urls.includes(legacy)&&fallback.stored.has(legacy)&&!fallback.stored.has(versioned),'failed fingerprint must retain the original asset request and response');
const baseline=await simulateInstall({useAliases:false});
verify(baseline.urls.length-normal.urls.length===pairs.length,'request reduction should match the number of compatible aliases');
verify(baseline.stored.size===normal.stored.size&&[...baseline.stored].every(([key,value])=>normal.stored.get(key)===value),'cache contents must not change');
console.log(`Verified ${baseline.urls.length} → ${normal.urls.length} install fetches, identical cache bytes, and failure fallback.`);

// Keep the provider outage distinct from revoked access, removed pages, and normal HTTP errors.
async function outageRead({route='/',mode='navigate',status=402,code='DEPLOYMENT_DISABLED',pack=false,warm=true,preload=false}={}){
  const origin='https://www.pilot-desk.test';
  const saved=new Map(warm?[
    ['/offline.html','offline landing'],
    ['/tools.html','cached tools'],
    ['/calculators/density-altitude/','cached calculator'],
    ['/assets/styles.css','cached core asset'],
    [assetMap['/assets/styles.css'],'cached core asset'],
    ['/route-planner.html','should not use cached planner'],
    ['/weather.html','should not use cached weather'],
    ['/account.html','should not use cached account'],
    ['/api/weather','should not use cached weather data']
  ]:[]);
  const cache={match:async key=>{
    const p=typeof key==='string'?key:new URL(key.url).pathname;
    return saved.has(p)?new Response(saved.get(p)):undefined;
  }};
  let handler, outcome, networkRequests=0;
  const native=new Response('origin response',{status,headers:code?{'x-vercel-error':code}:{}});
  const worker={
    URL,Response,
    self:{location:{origin},addEventListener(name,callback){if(name==='fetch')handler=callback;}},
    caches:{open:async name=>name.startsWith('pd-flight-pack-')?{
      match:async key=>key==='/__pilotdesk_pack_manifest__'?
        Response.json({complete:true,expires:'2999-01-01T00:00:00Z'}):
        new Response('explicit flight pack')
    }:cache,keys:async()=>pack?['pd-flight-pack-fixture']:[]},
    importScripts(){vm.runInContext(read(manifestPath),context,{filename:manifestPath});},
    fetch:async()=>{networkRequests++;return native;}
  };
  const context=vm.createContext(worker);
  vm.runInContext(builtWorker,context,{filename:'dist/sw.js'});
  handler({request:{url:origin+route,method:'GET',mode},preloadResponse:preload?Promise.resolve(native):undefined,respondWith(result){outcome=result;},waitUntil(){}});
  if(!outcome)return {body:'passed directly to network',status:null,networkRequests};
  const response=await outcome;
  return {body:await response.text(),status:response.status,networkRequests};
}
const outageCases=[
  [{preload:true},'offline landing',200,0],
  [{route:'/tools.html'},'cached tools',200,1],
  [{route:'/calculators/density-altitude/?from=offline'},'cached calculator',200,1],
  [{route:assetMap['/assets/styles.css'],mode:'no-cors'},'cached core asset',200,1],
  [{route:'/assets/styles.css',mode:'no-cors'},'cached core asset',200,1],
  [{route:'/',status:503,code:'DEPLOYMENT_PAUSED'},'offline landing',200,1],
  [{route:'/',status:503,code:null},'origin response',503,1],
  [{route:'/',status:402,code:null},'origin response',402,1],
  [{route:'/',status:200,code:null},'origin response',200,1],
  [{route:'/',warm:false},'origin response',402,1],
  [{route:'/',pack:true},'explicit flight pack',200,1],
  [{route:'/weather.html'},'origin response',402,1],
  [{route:'/route-planner.html'},'origin response',402,1],
  [{route:'/account.html'},'origin response',402,1],
  [{route:'/api/weather',mode:'cors'},'passed directly to network',null,0],
  [{route:'/api/procedure-pdf',mode:'cors'},'origin response',402,1],
  [{route:'/metar-decoder.html'},'Not found',404,0],
  [{route:'/poh-chart-studio.html'},'Not found',404,0]
];
for(const [input,body,status,networkRequests] of outageCases){
  const actual=await outageRead(input);
  verify(actual.body===body&&actual.status===status&&actual.networkRequests===networkRequests,
    `Unexpected host outage response for ${JSON.stringify(input)}: ${JSON.stringify(actual)}`);
}
console.log(`Verified ${outageCases.length} host-outage cache, auth boundary, and network behavior cases.`);
