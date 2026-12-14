const DAY = 86400000;
export const BUCKETS = 512;
export function bucket(ident) {
  let hash = 2166136261;
  for (let index = 0; index < ident.length; index++) {
    hash = Math.imul(hash ^ ident.charCodeAt(index), 16777619);
  }
  return (hash >>> 0) % BUCKETS;
}
export function sourceFromUrl(url, cycle) {
  const match = /^https:\/\/aeronav\.faa\.gov\/Upload_313-d\/cifp\/CIFP_(\d{2})(\d{2})(\d{2})\.zip$/.exec(url);
  if (!match || !/^\d{4}$/.test(cycle)) throw Error('Unexpected FAA edition reference.');
  const start = Date.UTC(2000 + Number(match[1]), Number(match[2]) - 1, Number(match[3]), 9, 1);
  return {
    url, validFrom: new Date(start).toISOString(), validUntil: new Date(start + 28 * DAY).toISOString(),
    date: match.slice(1).join(''), cycle, publisher:'FAA',
    downloadPage:'https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/cifp/download/',
  };
}
export function checkCifpManifest(editions, now = Date.now()) {
  if (!Array.isArray(editions) || editions.length < 1 || editions.length > 2) {
    throw new Error('Expected one or two FAA navigation editions.');
  }
  const ordered = editions.map(edition => {
    if (!edition || typeof edition !== 'object') throw new Error('Invalid FAA navigation edition.');
    const expected = sourceFromUrl(edition.url, edition.cycle);
    if (['date', 'validFrom', 'validUntil'].some(key => edition[key] !== expected[key])) {
      throw new Error('Invalid FAA navigation edition dates.');
    }
    return expected;
  }).sort((a, b) => a.validFrom.localeCompare(b.validFrom));
  if (ordered.length === 2 && ordered[0].validUntil !== ordered[1].validFrom) {
    throw new Error('FAA navigation edition dates overlap or have a gap.');
  }
  const active = ordered.find(e => Date.parse(e.validFrom) <= now && now < Date.parse(e.validUntil));
  if (!active) throw new Error('No FAA navigation edition covers today. Rebuild the FAA navigation index.');
  return active;
}
const indexPath = '/__pd-cifp/';
export function navigationIndex(request, assets) {
  const file = (path) => assets.fetch(new URL(indexPath + path, request.url));
  async function read(path) {
    const response = await file(path);
    if (response.status === 404) { await response.body?.cancel(); return null; }
    if (!response.ok) throw Error('FAA navigation index is temporarily unavailable.');
    return response.json();
  }
  async function edition(at) {
    const time = typeof at === 'number' ? at : Date.parse(at);
    if (!Number.isFinite(time)) throw Error('Invalid navigation date.');
    const editions = await read('manifest.json');
    if (!Array.isArray(editions)) throw Error('FAA navigation index is temporarily unavailable.');
    const source = editions.find(s => time >= Date.parse(s.validFrom) && time < Date.parse(s.validUntil));
    if (!source) throw Error('No published FAA navigation edition covers that departure date.');
    return source;
  }
  return {
    async load(at, product, ident) {
      const source = await edition(at);
      const type = product === 'point' ? 'identifiers' : 'airways';
      const shard = await read(source.date + '/' + type + '-' + bucket(ident) + '.json') || {};
      const result = Object.hasOwn(shard, ident) ? shard[ident] : undefined;
      return {
        source, identifiers: new Map(product === 'point' && result ? [[ident, result]] : []),
        airways: new Map(product === 'airway' && result ? [[ident, result]] : []),
      };
    },
    async procedures(at, ident) {
      const source = await edition(at);
      const asset = await file(source.date + '/procedures/' + ident + '.json');
      if (asset.status !== 404 && !asset.ok) {
        await asset.body?.cancel();
        throw Error('FAA navigation index is temporarily unavailable.');
      }
      const headers = { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store', 'X-Robots-Tag':'noindex', 'X-Content-Type-Options':'nosniff' };
      if (asset.status === 404) {
        await asset.body?.cancel();
        return Response.json({ source, procedures:[] }, { headers });
      }
      return new Response(asset.body, { headers });
    },
  };
}
