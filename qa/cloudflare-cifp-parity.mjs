import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import cifp from '../src/server/cifp.cjs';
import worker from '../hosting/cloudflare/worker.mjs';
const origin = process.env.PD_PREVIEW_ORIGIN;
const fileContext = {
  ASSETS: { async fetch(input) {
    try { return new Response(await readFile('dist' + new URL(input).pathname)); }
    catch (error) { if (error.code === 'ENOENT') return new Response(null,{status:404}); throw error; }
  } },
};
const request = async query => {
  const path = '/api/navigation?' + new URLSearchParams(query);
  const response = origin ? await fetch(origin + path) : await worker.fetch(new Request('https://pd.test' + path), fileContext);
  assert.equal(response.headers.get('X-Robots-Tag'), 'noindex');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  return [response.status, await response.json()];
};
const sources = JSON.parse(await readFile('dist/__pd-cifp/manifest.json','utf8'));
const args = process.argv.slice(2);
assert.equal(args.length, sources.length, 'Provide the original ZIP paths in date order.');
let count = 0;
for (const [index, source] of sources.entries()) {
  const old = cifp.parse(cifp.unzip(await readFile(args[index])), source);
  const at = source.validFrom;
  const unique = ident => [...new Map((old.identifiers.get(ident)||[]).map(p=>[p.lat+','+p.lon,p])).values()];
  const points = ['KGFK','KFAR',...Array.from(old.identifiers.keys()).filter(ident=>/^[-A-Z0-9]{2,8}$/.test(ident)&&unique(ident).length>1).slice(0,2)];
  for (const ident of points) {
    const expected = unique(ident);
    const [status, payload] = await request({at, product:'point', ident});
    assert.equal(status, expected.length===1?200:expected.length?409:404,ident);
    if (expected.length===1) assert.deepEqual(payload,{source,point:expected[0]});
    count++;
  }
  for (const [ident, legs] of Array.from(old.airways).slice(0,3)) {
    assert.deepEqual(await request({at, product:'airway',ident}),[200,{source,ident,legs}]);
    count++;
  }
  for (const ident of ['KJFK','KGFK','KORD','ZZZZZZZZ']) {
    const procedures = [...old.procedures.values()].filter(p=>p.airport===ident);
    assert.deepEqual(await request({at,product:'procedures',ident}),[200,{source,procedures}]);
    count++;
  }
}
assert.deepEqual(await request({at:'2000-01-01',product:'point',ident:'KGFK'}),[503,{error:'No published FAA navigation edition covers that departure date.'}]);
assert.equal((await request({at:'bad-date',product:'point',ident:'KGFK'}))[0],503);
assert.equal((await request({at:sources[0].validFrom,product:'point',ident:'ZZZZZZZZ'}))[0],404);
console.log('FAA index parity: '+(count+3)+' queries across '+sources.length+' editions, including ambiguous points, procedure output, and expired/missing data.');
