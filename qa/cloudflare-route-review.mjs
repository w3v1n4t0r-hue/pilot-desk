import assert from 'node:assert/strict';
import worker from '../hosting/cloudflare/worker.mjs';
import { bucket } from '../hosting/cloudflare/cifp-index.mjs';

const originalFetch = globalThis.fetch, originalNow = Date.now;
const origin = 'https://pilotdesk-preview.invalid';
const edition = (date, validFrom, validUntil) => ({ date, validFrom, validUntil });
const editions = [
  edition('261126', '2026-11-26T09:01:00Z', '2026-12-24T09:01:00Z'),
  edition('261224', '2026-12-24T09:01:00Z', '2027-01-21T09:01:00Z'),
];
const station = (id, lat, lon) => ({ id, lat, lon, type: 'PA' });
const start = station('KQAA', 47.9, -97.2), end = station('KQAB', 47.8, -97.4);
const readPaths = new Set(), calls = [];
const env = {
  ASSETS: {
    async fetch(url) {
      const path = url.pathname;
      readPaths.add(path);
      if (path === '/__pd-cifp/manifest.json') return Response.json(editions);
      if (!path.endsWith('/identifiers-' + bucket(start.id) + '.json')) return new Response(null, { status:404 });
      return Response.json({ [start.id]: [path.includes('/261224/') ? { ...start, lat:48 } : start] });
    },
  },
};
const call = (action, data, method='POST') => worker.fetch(new Request(origin + '/api/navigation-lookup?pdLookup=route-review-' + action, {
  method,
  ...(method === 'POST' ? { body:JSON.stringify(data), headers:{ 'content-type':'application/json' } } : {}),
}), env);

try {
  Date.now = () => Date.parse('2026-12-24T08:00:00Z');
  globalThis.fetch = async url => {
    const target = new URL(url);
    calls.push(target);
    if (target.hostname === 'www.pilot-desk.com') return new Response('DEPLOYMENT_DISABLED', { status:402 });
    assert.equal(target.hostname, 'aviationweather.gov');
    switch (target.pathname) {
      case '/api/data/metar': return Response.json([{ icaoId:start.id, rawOb:'SIMULATED OBSERVATION' }]);
      case '/api/data/taf': return new Response(null, { status:503 });
      case '/api/data/windtemp': return new Response('DATA BASED ON 240700Z\nVALID 241200Z FOR USE 0800-1500Z.\nFT  3000    6000    9000\nGFK 2825 2722+11 2728+05');
      case '/api/data/stationinfo': return Response.json([{ icaoId:'KGFK', lat:47.9, lon:-97.2 }]);
      default: assert.fail('Unexpected provider path: ' + target.pathname);
    }
  };

  const first = await call('resolve', { ids:[start.id, end.id, start.id] });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  const resolved = await first.json();
  assert.deepEqual(resolved.results[0], { id:start.id, point:start });
  assert.match(resolved.results[1].error, /not found/);
  assert.equal(resolved.results.length, 2);

  Date.now = () => Date.parse('2026-12-24T09:02:00Z');
  const next = await (await call('resolve', { ids:[start.id] })).json();
  assert.equal(next.results[0].point.lat, 48, 'edition change must not serve the old coordinate');
  assert(readPaths.has('/__pd-cifp/261126/identifiers-' + bucket(start.id) + '.json'));
  assert(readPaths.has('/__pd-cifp/261224/identifiers-' + bucket(start.id) + '.json'));
  const invalid = await call('resolve', { ids:['invalid airport id'] });
  assert.equal(invalid.status, 400);
  assert.equal((await call('resolve', null)).status, 400);
  assert.equal((await call('briefing', {}, 'GET')).headers.get('Allow'), 'POST');

  const reply = await call('briefing', {
    points:[start, end], altitude:6000, departureUtc:'2026-12-24T10:00Z', tas:120,
  });
  assert.equal(reply.status, 200);
  const brief = await reply.json();
  assert.equal(brief.metars.rows[0].icaoId, start.id);
  assert.match(brief.tafs.error, /unreadable/);
  assert.equal(brief.winds.error, null);
  assert.equal(brief.winds.data.legs[0].station, 'GFK');
  assert.equal(brief.winds.data.legs[0].speed, 22);
  assert.deepEqual(brief.notams.map(x=>x.station), [start.id,end.id]);
  assert(brief.notams.every(x=>x.configured === false && /not configured/.test(x.error) && x.notams.length === 0));
  Date.now = () => Date.parse('2027-01-21T09:01:00Z');
  const expired = await (await call('resolve', { ids:[start.id] })).json();
  assert.match(expired.results[0].error, /No published FAA navigation edition/);
  assert.equal(expired.results[0].point, undefined);
  assert.deepEqual([...new Set(calls.map(u=>u.hostname))], ['aviationweather.gov']);
  console.log('Route review: local FAA edition rollover, wind feed, partial weather failure and NOTAM state pass with zero canonical-host fetches.');
} finally {
  globalThis.fetch = originalFetch;
  Date.now = originalNow;
}
