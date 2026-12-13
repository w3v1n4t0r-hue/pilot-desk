import assert from 'node:assert/strict';
import { readFile, readdir, stat } from 'node:fs/promises';
import worker from '../hosting/cloudflare/worker.mjs';

const origin = process.env.PD_PREVIEW_ORIGIN;
const staging = process.env.PD_CUTOVER_CANDIDATE !== '1';
const dist = staging ? 'dist' : '.cloudflare-production';
const fixtureOrigin = 'https://pilotdesk-fixture.invalid';
const api = (path, options) => worker.fetch(new Request(fixtureOrigin + path, options), {});
const cases = [
  ['/api/airport-search?q=A', 400], ['/api/airport-search/?q=A&pdLookup=navigation', 400],
  ['/api/nearby-airports', 400], ['/api/navigation', 400], ['/api/navigation/', 400],
  ['/api/navigation-lookup', 404], ['/api/weather?station=1', 400], ['/api/aviation-layers?product=no', 400],
  ['/api/winds-aloft', 405], ['/api/chart-tile?chart=bad', 400], ['/api/faa-map-features?product=no', 400],
  ['/api/navdata', 400], ['/api/notams?capabilities=1', 200], ['/api/procedures', 400],
  ['/api/procedure-pdf', 400], ['/api/tfrs', 400], ['/api/client-error', 405], ['/api/missing', 404],
];

for (const [path, status] of cases) {
  const result = await api(path);
  assert.equal(result.status, status, path);
  assert.equal(result.headers.get('X-Robots-Tag'), 'noindex');
}
const large = 'x'.repeat(256 * 1024 + 1);
assert.equal((await api('/api/navigation', { method: 'POST', body: large })).status, 413);
const valid = await api('/api/winds-aloft', {
  method: 'POST', body: JSON.stringify({ points: [], altitude: 6500 }),
  headers: { 'Content-Type': 'application/json' },
});
assert.equal(valid.status, 400);
assert.match((await valid.json()).error, /Build a route/);

const oldFetch = globalThis.fetch;
let pdfRequests = 0;
globalThis.fetch = async (url, init) => {
  const u = new URL(url);
  if (u.host === 'aviationweather.gov' && u.pathname === '/data/cache/stations.cache.json.gz') {
    return Response.json([{ icaoId:'KQAA', site:'QA airport', lat:44, lon:-97, elev:120 }]);
  }
  assert.equal(u.href, 'https://aeronav.faa.gov/d-tpp/2612/TEST.PDF');
  pdfRequests++;
  const headers = { 'Content-Type': 'application/pdf', 'Accept-Ranges': 'bytes' };
  if (init.method === 'HEAD') return new Response(null, { headers });
  assert.equal(init.headers.Range, 'bytes=0-3');
  return new Response(new Uint8Array([37,80,68,70]), {
    status: 206, headers: { ...headers, 'Content-Range': 'bytes 0-3/4' },
  });
};
try {
  const search = await api('/api/airport-search?q=KQAA');
  assert.equal(search.status, 200);
  assert.equal((await search.json()).results[0].name, 'QA airport');
  const path = '/api/procedure-pdf?cycle=2612&file=TEST.PDF';
  const range = await api(path, { headers: { Range: 'bytes=0-3' } });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get('Content-Range'), 'bytes 0-3/4');
  assert.equal(await range.text(), '%PDF');
  const head = await api(path, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  assert.equal(pdfRequests, 2);
} finally {
  globalThis.fetch = oldFetch;
}
console.log('Worker adapter: API route, validation, airport fixture, PDF range, and HEAD checks passed.');

const stale = ['/metar-decoder.html','/poh-chart-studio.html','/chart-studio.html','/hosting/cloudflare/worker.mjs'];
const urls = (await readFile(dist+'/sitemap-auto.xml','utf8')).matchAll(/<loc>(.*?)<\/loc>/g);
const canonical = Array.from(urls, match => match[1]);
const redirects = (await readFile(dist+'/_redirects','utf8')).split('\n').filter(line => line && !line.startsWith('#')).map(line => line.split(' '));
const routeMap = new Map(redirects.map(([source,dest,status]) => [source,{dest,status}]));
const seen = new Set();
assert.equal(canonical.length,156);
for (const address of canonical) {
  const path = new URL(address).pathname;
  assert(!seen.has(path)); seen.add(path);
  const rule = routeMap.get(path);
  assert(!rule || rule.status === '200',address);
  const target = rule?.dest ?? path;
  assert.match(await readFile(dist + target,'utf8'),new RegExp('<link[^>]*rel=["\']canonical["\'][^>]*href=["\']'+address.replace(/[.*+?^$${}()|[\]\\]/g,'\\$&')+'["\']','i'),address);
}
for (const path of stale) {
  await assert.rejects(stat(dist+path), { code:'ENOENT' });
  assert(!routeMap.has(path));
}
const content = await readdir(dist, { recursive: true, withFileTypes: true });
assert(content.filter(entry => entry.isFile()).length < 20000);
assert(!content.some(entry => entry.name === 'worker.mjs'));
console.log('Build: 156 sitemap URLs resolve to matching canonicals; removed tools and Worker source are absent.');

if (origin) {
  const get = (path, options={}) => fetch(new URL(path, origin), { redirect:'manual', ...options });
  for (const [path, status] of cases) {
    const result = await get(path);
    assert.equal(result.status, status, path);
    assert.equal(result.headers.get('X-Robots-Tag'), 'noindex', path);
    await result.body?.cancel();
  }
  for (const address of canonical) {
    const path = new URL(address).pathname;
    const result = await get(path);
    assert.equal(result.status,200,path);
    assert.equal(result.headers.get('X-Robots-Tag'),staging?'noindex':null,path);
    const csp=result.headers.get('Content-Security-Policy');
    assert(csp?.includes(staging?"connect-src 'self';":"connect-src 'self' https:;"),path);
    assert((await result.text()).includes('href="'+address+'"'),path);
  }
  for (const [source,dest,status] of redirects.filter(rule => rule[2]!=='200')) {
    const result = await get(source);
    assert.equal(result.status,Number(status),source);
    const target = new URL(result.headers.get('Location'),origin);
    assert.equal(target.pathname+target.hash,dest,source);
    await result.body?.cancel();
  }
  const workerScript = await get('/sw.js');
  assert.equal(workerScript.status,200);
  assert.equal(workerScript.headers.get('Service-Worker-Allowed'),'/');
  assert.match(workerScript.headers.get('Cache-Control'),/must-revalidate/);
  await workerScript.body?.cancel();
  const index = await get('/__pd-cifp/manifest.json');
  assert.equal(index.headers.get('X-Robots-Tag'),'noindex');
  await index.body?.cancel();
  for (const path of stale) {
    const result = await get(path);
    assert.equal(result.status,404,path);
    await result.body?.cancel();
  }
  console.log('Cloudflare runtime: canonical routes, legacy redirects, retired routes and API contract passed.');
}
