import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import cifp from '../../src/server/cifp.cjs';
import { bucket, sourceFromUrl } from './cifp-index.mjs';

const dir = 'dist/__pd-cifp';
const download = 'https://aeronav.faa.gov/Upload_313-d/cifp/';
const pairs = process.argv.slice(2);
if (!pairs.length || pairs.length % 2 || pairs.length > 4) {
  throw Error('Provide one or two pairs: <official archive URL> <local ZIP file>.');
}
const sources = [];
const indexes = [];
for (let i = 0; i < pairs.length; i += 2) {
  const [url, file] = pairs.slice(i, i+2);
  if (!url.startsWith(download)) throw Error('Expected FAA archive URL.');
  const text = cifp.unzip(await readFile(file));
  const match = text.slice(0,132).match(/\d{6}(\d{4})\s+\d{2}-[A-Z]{3}-\d{4}/);
  if (!match) throw Error('FAA dataset cycle header unavailable.');
  const source = sourceFromUrl(url, match[1]);
  if (sources.some(s => s.date === source.date)) throw Error('Duplicate FAA edition.');
  const data = cifp.parse(text, source);
  const procedures = new Map();
  for (const p of data.procedures.values()) {
    if (!procedures.has(p.airport)) procedures.set(p.airport, []);
    procedures.get(p.airport).push(p);
  }
  sources.push(source);
  indexes.push({ source, records: data.records, identifiers:data.identifiers, airways:data.airways, procedures });
}

await rm(dir, { recursive:true, force:true });
await mkdir(dir, { recursive:true });
for (const entry of indexes) {
  const out = join(dir, entry.source.date);
  await mkdir(out);
  let shardCount = 0;
  let maxBytes = 0;
  for (const kind of ['identifiers','airways']) {
    const shards = new Map();
    for (const [ident, value] of entry[kind]) {
      const bin = bucket(ident);
      if (!shards.has(bin)) shards.set(bin, Object.create(null));
      shards.get(bin)[ident] = value;
    }
    for (const [bin, values] of shards) {
      const json = JSON.stringify(values);
      maxBytes = Math.max(maxBytes, Buffer.byteLength(json));
      if (maxBytes > 1024 * 1024) throw Error('FAA index shard exceeded 1 MiB; review performance before use.');
      await writeFile(join(out, kind + '-' + bin + '.json'), json);
      shardCount++;
    }
  }
  const proceduresDir = join(out, 'procedures');
  await mkdir(proceduresDir);
  for (const [ident, procedures] of entry.procedures) {
    if (!/^[-A-Z0-9]{2,8}$/.test(ident)) continue; // Same accepted IDs as the endpoint.
    await writeFile(join(proceduresDir, ident + '.json'), JSON.stringify({ source:entry.source, procedures }));
  }
  console.log(JSON.stringify({edition:entry.source.date, records:entry.records, shards:shardCount, maxShardBytes:maxBytes, procedureAirports:entry.procedures.size}));
}
await writeFile(join(dir, 'manifest.json'), JSON.stringify(sources.sort((a,b) => a.date.localeCompare(b.date))));
