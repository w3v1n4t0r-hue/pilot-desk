import {airportCycle,airportCycleMatches,airportCycleCurrent,airportCycleUnavailable,airportCycleUrl} from './airport-cycle.mjs';
let manifest,manifestCycle;
const packages=new Map();
async function json(url){const r=await fetch(url,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Airport data unavailable');return r.json()}
export async function airportIndex(){
 const cycle=airportCycle();if(!cycle)throw Error(airportCycleUnavailable);
 if(manifestCycle!==cycle.effective){manifest=null;manifestCycle=cycle.effective;packages.clear()}
 if(!manifest){
  const request=json(airportCycleUrl(cycle,'manifest.json')).then(value=>{
   if(!airportCycleMatches(value,cycle)||!value.aliases||!Array.isArray(value.locations))throw Error(airportCycleUnavailable);
   return value;
  }).catch(error=>{if(manifest===request)manifest=null;throw error});
  manifest=request;
 }
 const value=await manifest;if(!airportCycleCurrent(value))throw Error(airportCycleUnavailable);return value;
}
export async function airportDetails(ident){
 const index=await airportIndex(),cycle=airportCycle();if(!airportCycleMatches(index,cycle))throw Error(airportCycleUnavailable);
 const id=index.aliases[String(ident).trim().toUpperCase()];if(!id)return null;
 const prefix=id.slice(0,2),key=cycle.effective+':'+prefix;
 if(!packages.has(key)){const request=json(airportCycleUrl(cycle,prefix+'.json')).catch(e=>{if(packages.get(key)===request)packages.delete(key);throw e});packages.set(key,request);if(packages.size>12)packages.delete(packages.keys().next().value)}
 const data=await packages.get(key);if(!airportCycleCurrent(index))throw Error(airportCycleUnavailable);
 return data[id]?{...data[id],effective:index.effective,expires:index.expires,source:index.source,schema:index.schema}:null;
}
export function runwayWind(end,metar){
 const direction=Number(metar?.wdir),speed=Number(metar?.wspd);if(end.trueHeading==null||metar?.wdir==null||metar?.wdir==='VRB'||metar?.wspd==null||!Number.isFinite(direction)||!Number.isFinite(speed))return null;
 const angle=(direction-end.trueHeading)*Math.PI/180;return {head:speed*Math.cos(angle),cross:speed*Math.sin(angle)};
}
