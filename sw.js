importScripts('/assets/offline-precache.js');

const CACHE='pilotdesk-v67';
const GENERATED_CALCULATORS=Array.isArray(self.PILOTDESK_OFFLINE_CALCULATORS)?self.PILOTDESK_OFFLINE_CALCULATORS:[];
const GENERATED_ASSETS=Array.isArray(self.PILOTDESK_OFFLINE_ASSETS)?self.PILOTDESK_OFFLINE_ASSETS:[];
const CORE=[...new Set([
  '/','/index.html','/offline.html','/404.html','/tools.html',
  ...GENERATED_CALCULATORS,
  '/assets/styles.css','/assets/styles-legacy.css','/assets/hub.css','/assets/experience.css','/assets/consistency.css','/assets/visual-system.css','/assets/pilotdesk-navigation-2026.css','/assets/calculators-2026.css','/assets/planning-2026.css','/assets/learn-2026.css','/assets/step6-2026.css','/assets/design-tokens.css',
  '/assets/calculator-access.js',
  '/assets/site.js','/assets/safety.js','/assets/app-bootstrap.js','/assets/billing.js','/assets/pro-access.js','/assets/calculation-account.js','/assets/home-desk.js','/assets/home-desk.css','/assets/navigation-core.js','/assets/global-nav.js','/assets/theme.js','/assets/features.js','/assets/calculator-ux.js','/assets/crosswind-mfd.js','/assets/pilotdesk-plus.js','/assets/experience.js','/assets/errors.js','/assets/analytics.js','/assets/update.js','/assets/ad-config.js','/assets/ads.js','/assets/share-enhance.js','/assets/inventory-data.js',
  ...GENERATED_ASSETS,
  '/favicon.svg','/assets/hero-flightline.svg','/site.webmanifest'
])];
const CORE_PATHS=new Set(CORE);
const MAX_RUNTIME_ENTRIES=140;
const NETWORK_FIRST_ASSETS=new Set([
  '/assets/app-bootstrap.js','/assets/navigation-core.js','/assets/navigation-search.js','/assets/inventory-data.js','/assets/global-nav.js','/assets/crosswind-mfd.js','/assets/calculation-account.js','/assets/efb-layers.js','/assets/map-density.js','/assets/map-tools.js','/assets/cloud-backup.js','/assets/route-performance.js','/assets/flight-brief.js','/assets/pricing-billing.js','/assets/supabase-client.js','/favicon.svg',
  '/assets/styles.css','/assets/styles-legacy.css','/assets/hub.css','/assets/experience.css','/assets/consistency.css','/assets/pilotdesk-navigation-2026.css','/assets/calculators-2026.css','/assets/planning-2026.css','/assets/design-tokens.css',
  '/assets/analytics.js','/assets/billing.js','/assets/pro-access.js','/assets/training-standards-data.js','/assets/training-coverage.js','/assets/training-coverage.css','/assets/study-plan.js','/assets/study-plan.css','/assets/pro-preflight.js','/assets/pro-preflight.css','/assets/checkride-lab-data.js','/assets/checkride-lab.js','/assets/checkride-lab.css','/assets/share-enhance.js','/assets/page-share.js','/assets/learn-step7.js','/assets/weather.css','/assets/weather-fixed.js','/assets/weather-extra.js','/assets/offline-weather.js','/assets/learn-shell.js','/assets/learn-2026.css','/assets/step6-2026.css','/assets/user-preferences.js','/assets/system-states.js','/assets/written-prep.js','/assets/written-prep.css','/assets/daily.js','/assets/daily.css','/assets/skill-gap.js','/assets/account.js','/assets/account.css'
]);
const cacheable=r=>r&&r.ok&&(r.type==='basic'||r.type==='default');
const pathOf=req=>{try{return new URL(typeof req==='string'?req:req.url,self.location.origin).pathname}catch{return String(req||'')}};
const keyFor=req=>{if(typeof req==='string')return req;const u=new URL(req.url);if(req.mode==='navigate'){u.search='';u.hash='';return u.pathname}return req};
const networkOnlyPath=pathname=>pathname.startsWith('/api/')||pathname.startsWith('/_vercel/');

async function trim(cache){
  const keys=await cache.keys();
  const runtime=keys.filter(req=>!CORE_PATHS.has(new URL(req.url).pathname));
  const overflow=runtime.length-MAX_RUNTIME_ENTRIES;
  if(overflow>0) await Promise.all(runtime.slice(0,overflow).map(req=>cache.delete(req)));
}

async function put(cache,req,res){
  if(cacheable(res)){
    await cache.put(keyFor(req),res.clone());
    if(!CORE_PATHS.has(pathOf(req))) trim(cache).catch(()=>{});
  }
  return res;
}

async function match(cache,req){
  return (await cache.match(keyFor(req)))||(await cache.match(pathOf(req)));
}

async function precache(){
  const cache=await caches.open(CACHE);
  const aliases=self.PILOTDESK_OFFLINE_ASSET_ALIASES||{};
  const groups=new Map();
  for(const url of CORE){
    const versioned=Object.prototype.hasOwnProperty.call(aliases,url)?aliases[url]:null;
    const fetchKey=typeof versioned==='string'&&CORE_PATHS.has(versioned)?versioned:url;
    if(!groups.has(fetchKey)) groups.set(fetchKey,[]);
    groups.get(fetchKey).push(url);
  }
  const load=async url=>{
    try{
      const response=await fetch(url,{cache:'reload'});
      return cacheable(response)?response:null;
    }catch{return null}
  };
  await Promise.allSettled([...groups].map(async ([fetchKey,cacheKeys])=>{
    const response=await load(fetchKey);
    if(response){
      // Cache.put consumes the body; each compatible name needs its own copy.
      await Promise.allSettled(cacheKeys.map((key,index)=>cache.put(key,index===cacheKeys.length-1?response:response.clone())));
    }else{
      // A failed release fetch must not prevent the previous-name fallback.
      await Promise.allSettled(cacheKeys.filter(key=>key!==fetchKey).map(async key=>{
        const fallback=await load(key);
        if(fallback) await cache.put(key,fallback);
      }));
    }
  }));
}

async function migrateCalculatorEntries(cache,oldCacheNames){
  for(const cacheName of oldCacheNames){
    const oldCache=await caches.open(cacheName);
    for(const request of await oldCache.keys()){
      const pathname=new URL(request.url).pathname;
      if(!pathname.startsWith('/calculators/')) continue;
      if(await cache.match(pathname)) continue;
      const response=await oldCache.match(request);
      if(cacheable(response)) await cache.put(pathname,response.clone());
    }
  }
}

/* New workers wait. PilotDesk only switches versions after the user explicitly accepts the update,
   so an open page can never jump into a new shell halfway through a session. */
self.addEventListener('install',event=>event.waitUntil(precache()));
self.addEventListener('message',event=>{if(event.data?.type==='SKIP_WAITING')self.skipWaiting();if(event.data?.type==='OFFLINE_PACK_SUPPORT')event.ports?.[0]?.postMessage({version:1})});
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  const keys=await caches.keys();
  const oldPilotDeskCaches=keys.filter(k=>k.startsWith('pilotdesk-')&&k!==CACHE);
  const current=await caches.open(CACHE);
  await migrateCalculatorEntries(current,oldPilotDeskCaches);
  await Promise.all(oldPilotDeskCaches.map(k=>caches.delete(k)));
  if(self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(()=>{});
  await self.clients.claim();
})()));

async function networkFirst(req,preloadPromise){
  const cache=await caches.open(CACHE);
  try{
    if(preloadPromise){
      const pre=await preloadPromise.catch(()=>null);
      if(cacheable(pre)) return put(cache,req,pre);
    }
    const res=await fetch(req,{cache:'no-store'});
    return put(cache,req,res);
  }catch{
    return (await match(cache,req))||(req.mode==='navigate'?((await cache.match('/offline.html'))||(await cache.match('/index.html'))):Response.error());
  }
}

async function staleWhileRevalidate(event,req){
  const cache=await caches.open(CACHE),hit=await match(cache,req);
  const fresh=fetch(req,{cache:'no-store'}).then(r=>put(cache,req,r)).catch(()=>null);
  if(hit){
    event.waitUntil(fresh.then(()=>{}));
    return hit;
  }
  return (await fresh)||(await flightPackMatch(req))||Response.error();
}

async function cacheFirst(req){
  const cache=await caches.open(CACHE),hit=await match(cache,req);
  if(hit) return hit;
  try{return put(cache,req,await fetch(req))}catch{return Response.error()}
}

const PACK_METADATA=new Map();
async function flightPackMatch(req){
  const url=new URL(req.url),key=req.mode==='navigate'?url.origin+url.pathname:req.url;
  for(const name of (await caches.keys()).filter(n=>n.startsWith('pd-flight-pack-')).reverse()){
    const cache=await caches.open(name);let manifest=PACK_METADATA.get(name);if(!manifest){const r=await cache.match('/__pilotdesk_pack_manifest__');if(!r)continue;try{manifest=await r.json();PACK_METADATA.set(name,{complete:manifest.complete,expires:manifest.expires})}catch{continue}}
    if(!manifest.complete||!(Date.parse(manifest.expires)>Date.now()))continue;
    const hit=await cache.match(key);if(hit)return hit;
  }
  return null;
}
async function packFirst(req){try{const response=await fetch(req);if(response.ok)return response;return (await flightPackMatch(req))||response}catch{return (await flightPackMatch(req))||Response.error()}}
async function hostingOutageFallback(req,response){
  const code=response.headers.get('x-vercel-error');
  if(!((response.status===402&&code==='DEPLOYMENT_DISABLED')||(response.status===503&&code==='DEPLOYMENT_PAUSED')))return null;
  const path=pathOf(req);
  if(networkOnlyPath(path))return null;
  if(req.mode==='navigate'){
    if(path==='/'||path==='/index.html')return (await caches.open(CACHE)).match('/offline.html');
    if(path!=='/offline.html'&&path!=='/tools.html'&&!GENERATED_CALCULATORS.includes(path))return null;
  }else if(!CORE_PATHS.has(path))return null;
  return match(await caches.open(CACHE),req);
}
async function networkWithPack(req,preloadPromise){
  try{
    const preload=preloadPromise?await preloadPromise.catch(()=>null):null;
    const response=preload||await fetch(req);
    if(response.ok)return response;
    return (await flightPackMatch(req))||(await hostingOutageFallback(req,response).catch(()=>null))||response;
  }catch{return (await flightPackMatch(req))||await networkFirst(req,preloadPromise)}
}
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET') return;
  const url=new URL(req.url);
  if(url.origin!==self.location.origin){if((url.origin==='https://tiles.arcgis.com'&&url.pathname.startsWith('/tiles/ssFJjBXIUyZDrSYZ/arcgis/rest/services/'))||(url.origin==='https://unpkg.com'&&url.pathname.startsWith('/leaflet@1.9.4/dist/')))event.respondWith(packFirst(req));return;}
  // Do not serve retired tools or their scripts from cache, even offline.
  if (/^\/(?:metar-decoder|poh-chart-studio)(?:\.html)?\/?$/.test(url.pathname) || /^\/assets\/(?:metar-decoder|poh-chart-studio)(?:\.[^/]+)?\.js$/.test(url.pathname)) {
    event.respondWith(Promise.resolve(new Response('Not found',{status:404,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}})));
    return;
  }
  if(url.pathname==='/api/procedure-pdf'){event.respondWith(networkWithPack(req));return;}
  if(networkOnlyPath(url.pathname)) return;
  if(req.mode==='navigate'){
    event.respondWith(networkWithPack(req,event.preloadResponse));
    return;
  }
  if(NETWORK_FIRST_ASSETS.has(url.pathname)){
    event.respondWith(networkWithPack(req));
    return;
  }
  if(/\.(?:js|css|svg|png|jpg|jpeg|webp|woff2?)$/i.test(url.pathname)){
    event.respondWith((async()=>{try{return await staleWhileRevalidate(event,req)}catch{return (await flightPackMatch(req))||Response.error()}})());
    return;
  }
  event.respondWith(cacheFirst(req));
});
