import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import { pathToFileURL } from 'node:url';
import routes from '../cloudflare-routes.json' with {type:'json'};
import {airportCycles,airportCycleUrl} from '../assets/airport-cycle.mjs';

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
const attrs=tag=>Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(m=>[m[1].toLowerCase(),m[2]??m[3]]));
function headData(html){
 const head=html.match(/<head\b[^>]*>[\s\S]*?<\/head>/i)?.[0]||'';
 const tags=[...head.matchAll(/<(?:link|meta)\b[^>]*>/gi)].map(m=>attrs(m[0]));
 return {canonicals:tags.filter(a=>a.rel==='canonical').map(a=>a.href),meta:tags.filter(a=>a.content!==undefined)};
}
const imageReplacements=new Map([['aviation-guide-reference.svg','aviation-guide-reference.png'],['pilot-math-reference.svg','social-pilot-math.png'],['social-density-altitude.svg','social-density-altitude.png'],['social-crosswind.svg','social-crosswind.png']]);
let canonicalResponses=0,shareResponses=0,expectedShareResponses=0;
const shareAssets=new Set();

async function expectStatic(p,host=publicHost,method='GET') {
  const r=await candidate.dispatchFetch(host+p,{method,redirect:'manual'});
  assert.equal(r.status,200,p);
  let body;
  if (method==='GET') {
    const expected=fs.readFileSync(path.join(dist,assetFor(p).slice(1)));
    body=Buffer.from(await r.arrayBuffer());
    assert.deepEqual(body,expected,p);
  } else assert.equal((await r.arrayBuffer()).byteLength,0,p);
  for(const {key,value} of security) assert.equal(r.headers.get(key),value,p+' '+key);
  if(host.endsWith('.workers.dev')) assert.equal(r.headers.get('X-Robots-Tag'),'noindex',p);
  else assert.equal(r.headers.get('X-Robots-Tag'),null,p);
  if(assetFor(p).endsWith('.html')){
    assert.equal(r.headers.get('Cache-Control'),'public, max-age=0, must-revalidate',p);
    assert.match(r.headers.get('Content-Type'),/^text\/html\b/,p);
  }
  staticCount++;
  return {body,headers:r.headers};
}
try {
  const sitemapFiles=fs.readdirSync(dist).filter(n=>/^sitemap(?:-.*)?\.xml$/.test(n));
  const urls=new Set(sitemapFiles.flatMap(n=>[...fs.readFileSync(path.join(dist,n),'utf8').matchAll(/<loc>(https:\/\/www\.pilot-desk\.com[^<]+)<\/loc>/g)].map(m=>new URL(m[1]).pathname)));
  // Inspect actual HTTP response semantics, not only file contents; the
  // sentinel Worker remains exhausted for every request in this section.
  for (const p of urls){
    const {body,headers}=await expectStatic(p);
    if(p.endsWith('.xml')){
      assert.match(headers.get('Content-Type'),/(?:application|text)\/xml/i,p);
      continue;
    }
    const {canonicals,meta}=headData(body.toString());
    assert.deepEqual(canonicals,[publicHost+p],p+' canonical');
    for(const a of meta.filter(a=>['robots','googlebot','bingbot'].includes(a.name?.toLowerCase())))
      assert.doesNotMatch(a.content,/\bnoindex\b/i,p+' public robots');
    canonicalResponses++;
    const values=key=>meta.filter(a=>(a.property??a.name)===key).map(a=>a.content);
    // The raster normalizer also rewrites noncanonical/noindex aliases.
    // Derive the expected subset from pre-normalized source at this exact
    // canonical route rather than treating all 142 built cards as indexed.
    const src=path.join('.astro-public',assetFor(p).slice(1));
    if(!fs.existsSync(src))continue;
    const oldImages=headData(fs.readFileSync(src,'utf8')).meta.filter(a=>a.property==='og:image').map(a=>a.content);
    const old=oldImages.length===1&&oldImages[0].startsWith(publicHost+'/assets/')?oldImages[0].slice((publicHost+'/assets/').length):'';
    const replacement=imageReplacements.get(old);
    if(!replacement)continue;
    expectedShareResponses++;
    const imagePath='/assets/'+replacement;
    const image=publicHost+imagePath;
    assert.deepEqual(values('og:image'),[image],p+' expected normalized image');
    assert.deepEqual(values('og:image:type'),['image/png'],p);
    assert.deepEqual(values('og:image:width'),['1200'],p);
    assert.deepEqual(values('og:image:height'),['630'],p);
    assert.ok(values('og:image:alt').some(Boolean),p+' alt');
    shareResponses++;shareAssets.add(imagePath);
  }
  assert.equal(canonicalResponses,156,'canonical crawler responses');
  assert.equal(shareResponses,expectedShareResponses,'normalized canonical link cards');
  assert.ok(shareResponses>100,'normalized guide cards remain represented in canonical sitemap');
  assert.equal(shareAssets.size,4,'all image families served');
  for(const p of shareAssets){
    const {body,headers}=await expectStatic(p);
    assert.match(headers.get('Content-Type'),/^image\/png\b/i,p);
    assert.equal(body.toString('hex',0,8),'89504e470d0a1a0a',p);
    assert.equal(body.readUInt32BE(16),1200,p);assert.equal(body.readUInt32BE(20),630,p);
    await expectStatic(p,previewHost);
    await expectStatic(p,publicHost,'HEAD');
  }
  // Both XML discovery and provider release-marker verification must remain
  // available during quota exhaustion. No indexing request is submitted.
  const revision=fs.readFileSync(path.join(dist,'deploy-commit.txt'),'utf8').trim();
  assert.match(revision,/^[a-f0-9]{40}$/);
  assert.equal(revision,execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),'release marker matches checked-out revision');
  const marker=await candidate.dispatchFetch(publicHost+'/deploy-commit.txt?revision='+revision,{redirect:'manual'});
  assert.equal(marker.status,200);assert.match(marker.headers.get('Content-Type'),/^text\/plain/i);assert.equal((await marker.text()).trim(),revision);
  const keyFile=fs.readdirSync(dist).find(n=>/^[a-f0-9]{32}\.txt$/.test(n));
  assert.ok(keyFile,'public IndexNow key file');
  const key=await expectStatic('/'+keyFile);
  assert.equal(key.body.toString().trim(),keyFile.slice(0,-4));
  const robots=await expectStatic('/robots.txt');
  assert.match(robots.headers.get('Content-Type'),/^text\/plain\b/i);
  const robotText=robots.body.toString();
  assert.match(robotText,/^Allow: \/$/m);assert.match(robotText,/^Disallow: \/api\/$/m);
  const sitemapDeclarations=[...robotText.matchAll(/^Sitemap: (https:\/\/www\.pilot-desk\.com[^\s]+)$/gm)].map(m=>new URL(m[1]).pathname);
  assert.ok(sitemapDeclarations.includes('/sitemap-index.xml'),'robots discovers sitemap index');
  for(const p of sitemapDeclarations)assert.ok(p==='/sitemap-index.xml'||urls.has(p),'robots declaration resolves to tested sitemap: '+p);
  await expectStatic('/sitemap-index.xml',previewHost);
  for(const p of urls)if(p.endsWith('.xml'))await expectStatic(p,previewHost);
  for(const slug of ['feathering-vs-windmilling-propeller','critical-engine-multiengine','hydroplaning-speed','aviation-conversions','accelerated-stall-load-factor','wind-triangle','vmc-vs-vyse'])
    await expectStatic('/guides/'+slug+'.html',previewHost);

  console.log('SEO delivery under simulated Worker exhaustion:',canonicalResponses,'canonical pages,',shareResponses,'raster cards, four PNGs, discovery maps and exact release marker/key.');

  for (const [source,rule] of staticRoutes) {
    if(rule.code===200 && !urls.has(source)) await expectStatic(source);
  }
  for (const p of ['/','/route-planner.html','/tools.html','/account.html','/written-prep.html','/weather.html','/daily/','/robots.txt','/ads.txt','/sitemap-index.xml','/assets/styles.css','/assets/weather-fixed.js','/sw.js','/site.webmanifest','/favicon.svg','/flights.html','/calculators/crosswind','/calculators/weight-balance-builder','/calculators/weight-balance-builder/']) await expectStatic(p);
  // Both FAA NASR editions must remain readable from static assets while the
  // Worker is quota-limited. Exercise the exact cycle-qualified URLs used by
  // the browser; compare full payloads and retain the existing security rules.
  assert.equal(airportCycles.length,2,'two FAA NASR editions');
  for (const cycle of airportCycles) {
    for (const file of ['manifest.json','symbols.json','KG.json','KJ.json']) {
      const p=cycle.base+'/'+file;
      const r=await candidate.dispatchFetch(publicHost+airportCycleUrl(cycle,file),{redirect:'manual'});
      assert.equal(r.status,200,p);
      assert.match(r.headers.get('Content-Type'),/^application\/json\b/,p);
      const body=Buffer.from(await r.arrayBuffer());
      assert.deepEqual(body,fs.readFileSync(path.join(dist,p.slice(1))),p);
      if(file==='manifest.json'||file==='symbols.json') {
        const payload=JSON.parse(body);
        assert.equal(payload.effective,cycle.effective,p);
        assert.equal(payload.expires,cycle.expires,p);
        assert.equal(payload.source,'FAA NASR',p);
      }
      for (const {key,value} of security) assert.equal(r.headers.get(key),value,p+' '+key);
      staticCount++;
    }
  }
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
