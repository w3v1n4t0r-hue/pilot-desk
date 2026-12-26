// FAA chart/product changeover is 0901 UTC. Keep both packaged editions
// available and never select a preview before its effective time.
export const airportCycles=Object.freeze([
  Object.freeze({effective:'2026-11-26',expires:'2026-12-24',base:'/data/airports'}),
  Object.freeze({effective:'2026-12-24',expires:'2027-01-21',base:'/data/airports/next'})
]);
const boundary=date=>/^\d{4}-\d{2}-\d{2}$/.test(date||'')?Date.parse(date+'T09:01:00Z'):NaN;
export function airportCycle(now=Date.now()){
  return airportCycles.find(c=>now>=boundary(c.effective)&&now<boundary(c.expires))||null;
}
export function airportCycleMatches(payload,cycle){
  return Boolean(cycle&&payload?.schema===1&&payload.source==='FAA NASR'&&
    payload.effective===cycle.effective&&payload.expires===cycle.expires);
}
export function airportCycleCurrent(payload,now=Date.now()){
  return airportCycleMatches(payload,airportCycle(now));
}
export const airportCycleUnavailable='Current FAA airport information unavailable. Verify airport data in the current FAA Chart Supplement.';
export const airportCycleUrl=(cycle,file)=>cycle.base+'/'+file+'?cycle='+cycle.effective;
