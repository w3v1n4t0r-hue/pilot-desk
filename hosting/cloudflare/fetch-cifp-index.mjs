import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceFromUrl } from './cifp-index.mjs';

const page = 'https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/cifp/download/';
async function get(url, maxBytes) {
  const response = await fetch(url, { redirect:'error', signal:AbortSignal.timeout(45000) });
  if (!response.ok || !response.body) throw Error('FAA download failed: ' + response.status);
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw Error('FAA download exceeded the expected size.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}
const listing = (await get(page, 2000000)).toString('utf8');
const now = Date.now();
const archives = [...new Set(listing.match(/https:\/\/aeronav\.faa\.gov\/Upload_313-d\/cifp\/CIFP_\d{6}\.zip/g))]
  .map(url=>sourceFromUrl(url,'0000'));
const current = archives.find(x=>Date.parse(x.validFrom)<=now&&now<Date.parse(x.validUntil));
const next = archives.find(x=>x.validFrom===current?.validUntil);
if (!current) throw Error('No current FAA edition found; refuse to prepare a stale navigation build.');
const temp = await mkdtemp(join(tmpdir(),'pilotdesk-cifp-'));
try {
  const pairs = [];
  for (const source of [current,next].filter(Boolean)) {
    const path = join(temp,source.date+'.zip');
    await writeFile(path,await get(source.url,16000000));
    pairs.push(source.url,path);
  }
  const run = spawnSync(process.execPath,[fileURLToPath(new URL('build-cifp-index.mjs',import.meta.url)),...pairs],{stdio:'inherit'});
  if (run.error || run.status !== 0) throw run.error || Error('FAA edition indexing failed.');
} finally {
  await rm(temp,{recursive:true,force:true});
}
