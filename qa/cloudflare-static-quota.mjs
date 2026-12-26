import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import routes from '../cloudflare-routes.json' with {type:'json'};

const miniflarePath = process.env.PILOTDESK_MINIFLARE;
if (!miniflarePath) throw new Error('Set PILOTDESK_MINIFLARE to the Miniflare entry from Wrangler 4.176.2.');
const {Miniflare} = await import(pathToFileURL(miniflarePath));
const dist = path.resolve('dist');
const config = JSON.parse(fs.readFileSync('wrangler.jsonc','utf8'));
const staticRoutes = new Map(fs.readFileSync(path.join(dist,'_redirects'),'utf8').trim().split('\n')
  .map(rule => {const [source,target,code]=rule.split(' ');return [source,{target,code:Number(code)}];}));
const publicHost='https://www.pilot-desk.com';
const bundlePath=process.env.PILOTDESK_WORKER_BUNDLE;
const previewHost='https://pilot-desk.preview-account.workers.dev';
const sentinel='Worker invoked (simulated request limit)';
function start(runWorkerFirst, workerBundle) {
  return new Miniflare({host:'127.0.0.1',workers:[{config:{
    name:'quota-local-test',compatibilityDate:config.compatibility_date,compatibilityFlags:config.compatibility_flags,
    manifest:{mainModule:'quota-test.mjs',modulesRoot:dist,modules:{'quota-test.mjs':{type:'esm',contents:workerBundle ?? `export default {fetch(){return new Response(${JSON.stringify(sentinel)},{status:429})}}`}}},
    env:{ASSETS:{type:'assets'}},
    assets:{directory:dist,hasUserWorker:true,htmlHandling:config.assets.html_handling,notFoundHandling:config.assets.not_found_handling,runWorkerFirst}
  }}]});
}
const old = start(true);
try {
  for (const p of ['/','/route-planner.html','/robots.txt','/assets/styles.css']) {
    const r=await old.dispatchFetch(publicHost+p,{redirect:'manual'});
    assert.equal(r.status,429,p); assert.equal(await r.text(),sentinel,p);
  }
} finally {await old.dispose();}

const candidate=start(config.assets.run_worker_first);
const security=routes.headers.find(rule=>rule.source==='/(.*)').headers;
const assetFor = p => staticRoutes.get(p)?.code===200?staticRoutes.get(p).target:p;
let staticCount=0;
async function expectStatic(p,host=publicHost,method='GET') {
  const r=await candidate.dispatchFetch(host+p,{method,redirect:'manual'});
  assert.equal(r.status,200,p);
  if (method==='GET') {
    const expected=fs.readFileSync(path.join(dist,assetFor(p).slice(1)));
    assert.deepEqual(Buffer.from(await r.arrayBuffer()),expected,p);
  } else assert.equal((await r.arrayBuffer()).byteLength,0,p);
  for(const {key,value} of security) assert.equal(r.headers.get(key),value,p+' '+key);
  if(host.endsWith('.workers.dev')) assert.equal(r.headers.get('X-Robots-Tag'),'noindex',p);
  else assert.equal(r.headers.get('X-Robots-Tag'),null,p);
  if(assetFor(p).endsWith('.html')){
    assert.equal(r.headers.get('Cache-Control'),'public, max-age=0, must-revalidate',p);
    assert.match(r.headers.get('Content-Type'),/^text\/html\b/,p);
  }
  staticCount++;
}
try {
  const sitemapFiles=fs.readdirSync(dist).filter(n=>/^sitemap(?:-.*)?\.xml$/.test(n));
  const urls=new Set(sitemapFiles.flatMap(n=>[...fs.readFileSync(path.join(dist,n),'utf8').matchAll(/<loc>(https:\/\/www\.pilot-desk\.com[^<]+)<\/loc>/g)].map(m=>new URL(m[1]).pathname)));
  for (const p of urls) await expectStatic(p);
  for (const [source,rule] of staticRoutes) {
    if(rule.code===200 && !urls.has(source)) await expectStatic(source);
  }
  for (const p of ['/','/route-planner.html','/tools.html','/account.html','/written-prep.html','/weather.html','/daily/','/robots.txt','/ads.txt','/sitemap-index.xml','/assets/styles.css','/assets/weather-fixed.js','/sw.js','/site.webmanifest','/favicon.svg','/flights.html','/calculators/crosswind','/calculators/weight-balance-builder','/calculators/weight-balance-builder/']) await expectStatic(p);
  await expectStatic('/',previewHost);
  await expectStatic('/route-planner.html',previewHost);
  await expectStatic('/assets/styles.css',previewHost);
  await expectStatic('/robots.txt',previewHost);
  await expectStatic('/route-planner.html',publicHost,'HEAD');
  for (const {source,destination,permanent} of routes.redirects) {
    const r=await candidate.dispatchFetch(publicHost+source+'?pdtest=1',{redirect:'manual'});
    const target=new URL(destination,publicHost);target.search='?pdtest=1';
    assert.equal(r.status,permanent?308:302,source);
    assert.equal(new URL(r.headers.get('location'),publicHost).href,target.href,source);
  }
  for (const p of ['/api','/api/weather?station=KJFK','/api/airport-search?query=JFK','/api/airport-search/','/api/nearby-airports','/api/navigation','/api/analytics','/api/navdata','/api/notams','/api/unknown']) {
    // No upstream call: the sentinel Worker substitutes for the real backend.
    const r=await candidate.dispatchFetch(publicHost+p,{redirect:'manual'});
    assert.equal(r.status,429,p);assert.equal(await r.text(),sentinel,p);
  }
  for (const p of ['/metar-decoder.html','/chart-studio.html','/not-an-existing-pilotdesk-page']) {
    const r=await candidate.dispatchFetch(publicHost+p,{redirect:'manual'});
    assert.equal(r.status,404,p);
    assert.notEqual(await r.text(),sentinel,p);
  }
  for (const p of ['/route-planner','/route-planner/','/tools','/guides/hydroplaning-speed','/guides/hydroplaning-speed/']) await expectStatic(p);
  for (const [p,value] of [['/assets/styles.css','public, max-age=3600, stale-while-revalidate=86400'],['/assets/weather-fixed.js','public, max-age=0, must-revalidate'],['/sw.js','public, max-age=0, must-revalidate'],['/ads.txt','public, max-age=300, must-revalidate']]) {
    const r=await candidate.dispatchFetch(publicHost+p,{redirect:'manual'});assert.equal(r.headers.get('Cache-Control'),value,p);
    if(p==='/sw.js')assert.equal(r.headers.get('Service-Worker-Allowed'),'/');
    await r.arrayBuffer();
  }
  console.log(`Cloudflare local quota simulation passed: ${staticCount} static responses (including ${urls.size} sitemap paths), ${routes.redirects.length} redirects preserving query and fragments, security/cache headers, preview noindex and Worker-only API paths.`);
}finally{await candidate.dispose();}

// Dry-run-bundled Worker itself, with only invalid/read-only requests that
// terminate before any upstream fetch or analytics write.
if(bundlePath){
  const healthy=start(config.assets.run_worker_first,fs.readFileSync(bundlePath,'utf8'));
  try {
    for(const [p,status,method] of [
      ['/api/weather?station=!',400,'GET'],
      ['/api/weather',405,'POST'],
      ['/api/airport-search?q=x',400,'GET'],
      ['/api/airport-search/?q=x',400,'GET'],
      ['/api/nearby-airports',400,'GET'],
      ['/api/navigation?ident=!',400,'GET'],
      ['/api/analytics',405,'GET']
    ]){
      const r=await healthy.dispatchFetch(publicHost+p,{method,redirect:'manual'});
      assert.equal(r.status,status,p+' '+await r.clone().text());
      assert.notEqual(await r.text(),sentinel,p);
    }
    console.log('Bundled Worker API validation and legacy alias dispatch passed without upstream calls.');
  }finally{await healthy.dispose();}
}
