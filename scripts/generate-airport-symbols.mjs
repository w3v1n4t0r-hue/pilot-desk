import fs from 'node:fs';
import path from 'node:path';
import {symbolRecord} from '../assets/airport-symbol-core.mjs';
import {airportCycles,airportCycleMatches} from '../assets/airport-cycle.mjs';
export function generate(directory='data/airports'){
 const manifest=JSON.parse(fs.readFileSync(path.join(directory,'manifest.json'))),records=[];
 for(const file of fs.readdirSync(directory).filter(f=>/^[A-Z0-9]{2}\.json$/.test(f)).sort()){
  for(const a of Object.values(JSON.parse(fs.readFileSync(path.join(directory,file)))))if(Number.isFinite(a.lat)&&Number.isFinite(a.lon))records.push(symbolRecord(a));
 }
 const result={schema:1,effective:manifest.effective,expires:manifest.expires,source:manifest.source,towerBasis:'FAA NASR local-control frequency service; not real-time tower hours',records};
 fs.writeFileSync(path.join(directory,'symbols.json'),JSON.stringify(result));
 console.log('Generated '+records.length+' FAA airport symbols.');
}
if(process.argv[1]?.replaceAll('\\','/').endsWith('/generate-airport-symbols.mjs')){
 if(process.argv[2])generate(process.argv[2]);
 else for(const cycle of airportCycles){
  const directory=cycle.base.slice(1);
  const manifest=JSON.parse(fs.readFileSync(path.join(directory,'manifest.json')));
  if(!airportCycleMatches(manifest,cycle))throw Error('Airport cycle catalog disagrees with source manifest: '+directory);
  generate(directory);
 }
}
