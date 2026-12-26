import assert from 'node:assert/strict';
import fs from 'node:fs';
import {csv,assemble} from '../scripts/import-airport-data.mjs';
import {runwayWind} from '../assets/airport-data.mjs';
assert.deepEqual(csv('a,b\n"x,y","line 1\nline ""2"""\n'),[{a:'x,y',b:'line 1\nline "2"'}]);assert.throws(()=>csv('a\n"bad'));
const blank={EFF_DATE:'2026/10/01',SITE_NO:'1',SITE_TYPE_CODE:'A',ARPT_ID:'AAA',ICAO_ID:'KAAA',LAT_DECIMAL:'0',LONG_DECIMAL:'0',ELEV:'0',MAG_VARN:'',MAG_HEMIS:'W'};
const j=assemble({APT_BASE:[blank],APT_RWY:[{...blank,RWY_ID:'18/36',RWY_LEN:'2000',RWY_WIDTH:'60'}],APT_RWY_END:[{...blank,RWY_ID:'18/36',RWY_END_ID:'18',TRUE_ALIGNMENT:'185'}],FRQ:[{SERVICED_FACILITY:'AAA',SERVICED_SITE_TYPE:'AIRPORT',FREQ:'123.45',FREQ_USE:'CTAF'},{SERVICED_FACILITY:'AAA',SERVICED_SITE_TYPE:'VOR',FREQ:'111.1'}]});
assert.equal(j.airports.KAAA.elevationFt,0);assert.equal(j.airports.KAAA.variationEast,null);assert.equal(j.aliases.AAA,'KAAA');assert.equal(j.airports.KAAA.frequencies.length,1);assert.equal(j.airports.KAAA.runways[0].ends[0].trueHeading,185);
assert.equal(runwayWind({trueHeading:180},{wdir:'VRB',wspd:5}),null);assert.equal(runwayWind({trueHeading:null},{wdir:180,wspd:5}),null);assert.equal(runwayWind({trueHeading:180},{wdir:180,wspd:10}).head,10);assert.ok(Math.abs(runwayWind({trueHeading:180},{wdir:270,wspd:10}).cross-10)<.001);
const index=JSON.parse(fs.readFileSync('data/airports/manifest.json')),airports=JSON.parse(fs.readFileSync('data/airports/KG.json'));assert.equal(index.aliases.GFK,'KGFK');assert.equal(index.count,index.locations.length);assert.equal(airports.KGFK.runways.filter(r=>r.id.includes('/')).length,4);assert.ok(airports.KGFK.frequencies.some(f=>f.sector.includes('17R/35L')));assert.ok(airports.KGFK.runways.some(r=>r.ends.some(e=>e.trueHeading!==null)));console.log('Airport import passed: quoted CSV, source joins, zero/missing fields, aliases, service filtering, per-end headings, true wind components, and published airport records.');

// Real packaged editions must agree with the selection catalog and never overlap.
const {airportCycles,airportCycle,airportCycleCurrent,airportCycleMatches,airportCycleUrl}=await import('../assets/airport-cycle.mjs');
assert.equal(airportCycles.length,2);
const [current,next]=airportCycles;
const at=(day,time)=>Date.parse(day+'T'+time+'Z');
assert.equal(airportCycle(at(current.effective,'09:00:59')),null);
assert.equal(airportCycle(at(current.effective,'09:01:00')),current);
assert.equal(airportCycle(at(next.effective,'09:00:59')),current);
assert.equal(airportCycle(at(next.effective,'09:01:00')),next);
assert.equal(airportCycle(at(next.expires,'09:00:59')),next);
assert.equal(airportCycle(at(next.expires,'09:01:00')),null);
assert.equal(airportCycleMatches({schema:1,source:'FAA NASR',effective:'2026-10-01',expires:'2026-10-29'},current),false);
assert.equal(airportCycleUrl(next,'manifest.json'),'/data/airports/next/manifest.json?cycle=2026-12-24');
for(const cycle of airportCycles){
 const dir=cycle.base.slice(1),manifest=JSON.parse(fs.readFileSync(dir+'/manifest.json')),symbols=JSON.parse(fs.readFileSync(dir+'/symbols.json'));
 assert(airportCycleMatches(manifest,cycle));assert(airportCycleMatches(symbols,cycle));
 assert(airportCycleCurrent(manifest,at(cycle.effective,'09:01:00')));
 assert.equal(airportCycleCurrent(manifest,at(cycle.expires,'09:01:00')),false);
 const records={};
 for(const name of fs.readdirSync(dir).filter(n=>/^[A-Z0-9]{2}\.json$/.test(n))){
  for(const [id,a] of Object.entries(JSON.parse(fs.readFileSync(dir+'/'+name)))){
   assert.equal(id,a.id);assert.equal(name.slice(0,2),id.slice(0,2));assert(!records[id]);records[id]=a;
  }
 }
 assert.equal(Object.keys(records).length,manifest.count);
 assert.equal(manifest.locations.length,manifest.count);
 assert.equal(symbols.records.length,manifest.count);
 assert.equal(new Set(symbols.records.map(a=>a.id)).size,manifest.count);
 for(const [id,latitude,longitude] of manifest.locations){
  assert.equal(records[id].lat,latitude);assert.equal(records[id].lon,longitude);
  assert(latitude>=-90&&latitude<=90&&longitude>=-180&&longitude<=180);
 }
 for(const id of Object.values(manifest.aliases))assert(records[id]);
 for(const symbol of symbols.records){assert.equal(symbol.lat,records[symbol.id].lat);assert.equal(symbol.lon,records[symbol.id].lon)}
 console.log(cycle.effective,'verified',manifest.count,'airport records, shards, aliases, locations and symbols.');
}

// Exercise the actual loader with controlled clock and transport; mismatched
// cache contents must never give a false current cycle or fetch a shard.
const {airportIndex,airportDetails}=await import('../assets/airport-data.mjs');
const realNow=Date.now,realFetch=globalThis.fetch;
let now=at(current.effective,'12:00:00'),wrong=true,urls=[];
Date.now=()=>now;
globalThis.fetch=async url=>{
 urls.push(String(url));
 const cycle=String(url).includes('/next/')?next:current;
 const manifest=JSON.parse(fs.readFileSync(cycle.base.slice(1)+'/manifest.json','utf8'));
 if(String(url).includes('manifest.json')){
  if(wrong){wrong=false;return {ok:true,json:async()=>({...manifest,effective:'2026-10-01'})}}
  return {ok:true,json:async()=>manifest};
 }
 return {ok:true,json:async()=>JSON.parse(fs.readFileSync(cycle.base.slice(1)+'/KG.json','utf8'))};
};
try{
 await assert.rejects(airportDetails('KGFK'),/Current FAA airport information unavailable/);
 assert.equal(urls.length,1,'mismatched manifest cannot fetch a shard');
 const old=await airportDetails('KGFK');
 assert.equal(old.effective,current.effective);
 now=at(next.effective,'09:01:00');
 const fresh=await airportDetails('KGFK');
 assert.equal(fresh.effective,next.effective);
 assert.ok(urls.some(u=>u===airportCycleUrl(next,'KG.json')));
 now=at(next.expires,'09:01:00');
 const before=urls.length;
 await assert.rejects(airportIndex(),/Current FAA airport information unavailable/);
 assert.equal(urls.length,before,'no retired or future-source request outside packaged editions');
}finally{Date.now=realNow;globalThis.fetch=realFetch}
