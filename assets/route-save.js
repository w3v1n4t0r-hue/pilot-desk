(()=>{
'use strict';
const $=s=>document.querySelector(s),read=(k,d)=>{try{return JSON.parse(localStorage.getItem(k)||JSON.stringify(d))}catch{return d}};
let currentId=new URLSearchParams(location.search).get('flight')||'',savedFingerprint='',saving=false,routeContext=0;
const store=()=>window.PilotDeskFlights;
const isPractice=route=>Boolean(window.PilotDeskRoutePlanner?.isPracticeRoute?.(route));
async function canAddFlight(count){try{return await window.PilotDeskProAccess?.canCreate?.('savedFlights',count)??count<3}catch{return count<3}}
function proHref(){return window.PilotDeskProAccess?.upgradeUrl?.('route-save')||'/pricing.html?from=route-save'}
function planningValues(){const raw={tas:$('#rpTas').value,burn:$('#rpBurn').value,windDir:$('#rpWindDir').value,windSpeed:$('#rpWindSpeed').value,variation:$('#rpVariation').value};return window.PilotDeskNavlog?.parsePlannerInputs?.(raw)||{values:{tas:null,burn:null,windDir:null,windSpeed:null,variation:null},issues:['Planning inputs unavailable; reload']}}
function inputs(){const nav=window.pdNavlogResult,route=$('#rpRoute').value.trim().toUpperCase().replace(/\s+/g,' ');return {route,aircraftId:$('#rpAircraft')?.value||'',...planningValues().values,chart:$('#rpChartLayer').value,planning:window.PilotDeskRoutePerformance?.getSettings()||{},procedures:isPractice(route)?[]:read('pd-route-procedures',[]),distance:Number.isFinite(nav?.totalDistance)?nav.totalDistance:'',course:Number.isFinite(nav?.legs?.[0]?.course)?nav.legs[0].course:''}}
function valid(f){return f.route.split(/\s+/).length>=2&&f.tas>0&&f.burn>=0&&f.windSpeed>=0&&f.windDir>=0&&f.windDir<=360&&['tas','burn','windDir','windSpeed','variation'].every(key=>Number.isFinite(f[key]))}
function status(){const e=$('#pdFlightState');if(!e)return;const f=inputs(),aircraft=read('pd-aircraft',[]).find(a=>a.id===f.aircraftId);e.textContent=[f.route||'New flight',aircraft?.name||'Manual aircraft values',savedFingerprint===JSON.stringify(f)?'Saved on this device':'Unsaved changes'].join(' · ')}
async function save(){
 if(saving)return;
 const f=inputs(),flights=store(),message=$('#rpStatus'),button=$('#rpSaveFlight');
 if(!valid(f)){const {issues}=planningValues();message.textContent=issues.length?'Enter valid planning values before saving: '+issues.join(', ')+'.':'Enter a route and valid planning values before saving.';return}
 if(!flights){message.textContent='Flight storage is unavailable. Please reload.';return}
 const context=routeContext;
 saving=true;button.disabled=true;
 try{
  const old=flights.get(currentId),id=currentId||crypto.randomUUID();
  const allowed=old||await canAddFlight(flights.list().length);
  // An import starts a new route while eligibility may still be loading.
  if(context!==routeContext)return;
  if(!allowed){message.innerHTML='Free includes up to 3 saved flights. Your current route is still usable. <a href="'+proHref()+'">Get PilotDesk Pro</a> to save more.';window.pdTrack?.('Pro Limit Reached',{feature:'saved_flights',source:'route_planner'});return}
  flights.upsert({...old,...f,id,name:old?.name||f.route.split(/\s+/)[0]+' to '+f.route.split(/\s+/).at(-1),createdAt:old?.createdAt||Date.now(),updatedAt:Date.now()});
  currentId=id;localStorage.setItem('pd-active-flight',id);savedFingerprint=JSON.stringify(f);
  const u=new URL(location.href);u.searchParams.set('flight',id);history.replaceState(null,'',u);
  $('#pdReviewFlight').href='/flight-brief.html?id='+encodeURIComponent(id);$('#pdReviewFlight').hidden=false;
  message.textContent='Flight saved on this device.';status();
 }catch{message.textContent='Could not save. Browser storage may be full or unavailable.'}
 finally{saving=false;button.disabled=false}
}
function load(){const f=store()?.get(currentId);if(!f)return;for(const [id,key] of [['rpRoute','route'],['rpTas','tas'],['rpBurn','burn'],['rpWindDir','windDir'],['rpWindSpeed','windSpeed'],['rpVariation','variation']])$('#'+id).value=f[key]??'';if($('#rpAircraft'))$('#rpAircraft').value=f.aircraftId||'';window.PilotDeskRoutePerformance?.setSettings(f.planning||{});if(f.chart){$('#rpChartLayer').value=f.chart;$('#rpChartLayer').dispatchEvent(new Event('change',{bubbles:true}))}try{if(!isPractice(f.route))localStorage.setItem('pd-route-procedures',JSON.stringify(f.procedures||[]));localStorage.setItem('pd-active-flight',f.id)}catch{}savedFingerprint=JSON.stringify(inputs());$('#pdReviewFlight').href='/flight-brief.html?id='+encodeURIComponent(f.id);$('#pdReviewFlight').hidden=false;status();setTimeout(()=>window.PilotDeskRoutePlanner?.rebuild?.(),0)}
function newFlight(){routeContext++;localStorage.removeItem('pd-active-flight');currentId='';savedFingerprint='';const u=new URL(location.href);u.searchParams.delete('flight');history.replaceState(null,'',u);$('#pdReviewFlight').hidden=true;status()}
function init(){const panel=$('.rp-panel');if(!panel||$('#rpSaveFlight'))return;const box=document.createElement('section');box.className='pd-flight-context';box.innerHTML='<b id="pdFlightState">New flight · Unsaved changes</b><div class="pd-actions"><button type="button" class="pd-btn" id="rpSaveFlight">Save flight</button><a id="pdReviewFlight" class="pd-btn secondary" hidden>Review saved flight</a><a href="/flights.html">Saved flights</a></div>';panel.append(box);$('#rpSaveFlight').addEventListener('click',save);panel.addEventListener('input',status);panel.addEventListener('change',status);document.addEventListener('pilotdesk:route-imported',newFlight);document.addEventListener('pilotdesk:route-built',status);document.addEventListener('pilotdesk:planning-changed',status);load();status();document.addEventListener('pilotdesk:experience-ready',()=>{load();status()},{once:true})}
document.readyState==='loading'?document.addEventListener('DOMContentLoaded',init,{once:true}):init();
})();
