(()=>{
'use strict';
if(window.__pilotDeskAnalytics)return;window.__pilotDeskAnalytics=true;
const queued=Array.isArray(window.__pdTrackQueue)?window.__pdTrackQueue.slice():[];
if(typeof window.va!=='function')window.va=function(){(window.vaq=window.vaq||[]).push(arguments)};
if(typeof window.si!=='function')window.si=function(){(window.siq=window.siq||[]).push(arguments)};
const attributionKeys=new Set(['utm_source','utm_medium','utm_campaign','utm_term','utm_content']);
const pricingSources=new Set(['aircraft-limit','checkride-lab','chart-weather','route-brief','saved-flights','oral-exam','oral-topic','preflight-brief','route-save','study-plan','route-planner','after-saved-brief','after-sample-oral','feature']);
function redactUrl(value){
 const url=new URL(value,location.origin);
 for(const key of [...url.searchParams.keys()])if(!attributionKeys.has(key))url.searchParams.delete(key);
 url.hash='';
 return url.href;
}
function redactTelemetry(event){
 try{
  const safe={...event,url:redactUrl(event.url)};
  if(event.referrer)safe.referrer=redactUrl(event.referrer);
  return safe;
 }catch{return null}
}
window.va('beforeSend',redactTelemetry);
window.si('beforeSend',redactTelemetry);
const load=(src,key)=>{if(document.querySelector(`script[data-${key}]`))return;const s=document.createElement('script');s.defer=true;s.src=src;s.setAttribute(`data-${key}`,'1');document.head.appendChild(s)};
load('/_vercel/insights/script.js','pd-vercel-analytics');load('/_vercel/speed-insights/script.js','pd-speed-insights');
const clean=v=>String(v??'').slice(0,80),recent=new Map(),blockedKey=/^(?:query|search|term|text|name|email|tail|tailnumber|passenger|departure|destination|flightId|route|airport|notes?)$/i;
window.pdTrack=(name,data={})=>{try{const safe={};Object.entries(data).slice(0,8).forEach(([k,v])=>{const key=clean(k);if(blockedKey.test(key))return;safe[key]=clean(v)});const n=clean(name),finger=n+'|'+JSON.stringify(safe),now=Date.now(),last=recent.get(finger)||0;if(now-last<700)return;recent.set(finger,now);if(recent.size>80)for(const [k,t] of recent)if(now-t>10000)recent.delete(k);window.va('event',{name:n,data:safe})}catch{}};
queued.splice(0,50).forEach(([name,data])=>window.pdTrack(name,data));window.__pdTrackQueue=[];
const path=location.pathname,slug=()=>document.body.dataset.calc||path.split('/').filter(Boolean).pop()||'home';
const pageKind=()=>path.startsWith('/calculators/')?'calculator':path.startsWith('/guides/')?'guide':path.startsWith('/training/')?'training':path==='/weather.html'?'weather':path.includes('planner')||path==='/flights.html'||path==='/flight-brief.html'?'planning':path==='/aircraft.html'||path==='/weight-balance.html'?'aircraft':path==='/pricing.html'?'pricing':path==='/for-flight-schools.html'||path==='/for-cfis.html'?'business':'other';
try{const key='pd-analytics-open:'+path;if(!sessionStorage.getItem(key)){sessionStorage.setItem(key,'1');window.pdTrack('Tool Opened',{type:pageKind(),tool:slug()})}}catch{}if(path==='/pricing.html'){const from=new URL(location.href).searchParams.get('from');window.pdTrack('Pricing Viewed',{source:pricingSources.has(from)?from:'direct'})}
try{const k='pd-visit-stats',today=new Date().toISOString().slice(0,10),v=JSON.parse(localStorage.getItem(k)||'{}'),returning=Boolean(v.firstDay&&v.firstDay!==today);v.firstDay=v.firstDay||today;v.lastDay=today;v.sessions=(Number(v.sessions)||0)+1;localStorage.setItem(k,JSON.stringify(v));if(returning)window.pdTrack('Returning Visitor',{pageType:pageKind()})}catch{}
try{const ref=new URL(document.referrer||location.href);if(ref.hostname!==location.hostname){const source=/google\./i.test(ref.hostname)?'google':/bing\./i.test(ref.hostname)?'bing':/duckduckgo\./i.test(ref.hostname)?'duckduckgo':/yahoo\./i.test(ref.hostname)?'yahoo':'referral';window.pdTrack('External Visit',{source,pageType:pageKind()})}}catch{}
let calcDirty=false,calcDone=false;
document.addEventListener('input',e=>{if(path.startsWith('/calculators/')&&e.target?.matches?.('[data-calc-input]'))calcDirty=true},{passive:true});
document.addEventListener('click',e=>{const el=e.target.closest('a,button');if(!el)return;if(el.matches('[data-calculate]'))window.pdTrack('Calculator Start',{tool:slug()});else if(el.matches('#pdInstallHome,.pd-install'))window.pdTrack('Install Prompt',{page:path});else if(el.matches('#pdExportAircraft'))window.pdTrack('Aircraft Export',{page:'aircraft'});else if(el.matches('[data-wb-print]'))window.pdTrack('WB Print',{page:'weight-balance'});else if(el.matches('[data-wb-copy]'))window.pdTrack('WB Copy',{page:'weight-balance'});else if(el.matches('[data-copy-link],[data-pd-copy-link],[data-pd-share],[data-pd-share-card],#workspaceShare'))window.pdTrack('Share Action',{tool:slug()});else if(el.matches('[data-save-scenario],#workspaceSave,.pd-star'))window.pdTrack('Save Action',{tool:slug()});else if(el.matches('[data-pd-home-cta]'))window.pdTrack('Home CTA',{action:el.getAttribute('data-pd-home-cta')||'unknown'});else if(el.matches('[data-pd-account-action]'))window.pdTrack('Account Dashboard Action',{action:el.getAttribute('data-pd-account-action')||'unknown'});else if(el.matches('[data-pd-pricing-cta]'))window.pdTrack('Pricing CTA',{plan:el.getAttribute('data-pd-pricing-cta')||'unknown'});else if(el.matches('[data-pd-school-cta]'))window.pdTrack('Flight School CTA',{action:el.getAttribute('data-pd-school-cta')||'unknown'});else if(el.matches('[data-pd-first-goal]'))window.pdTrack('Home Goal Selected',{goal:el.getAttribute('data-pd-first-goal')||'unknown'});else if(el.tagName==='A'&&path.startsWith('/guides/')&&el.getAttribute('href')?.startsWith('/calculators/'))window.pdTrack('Guide To Calculator',{guide:slug()});else if(el.tagName==='A'&&/^https?:/.test(el.href)&&new URL(el.href).hostname!==location.hostname){const h=new URL(el.href).hostname;window.pdTrack('Outbound Link',{source:/faa\.gov$|aviationweather\.gov$|notams\.aim\.faa\.gov$/i.test(h)?'official':'external',pageType:pageKind()})}},true);
document.addEventListener('submit',e=>{if(e.target?.id==='weatherForm')window.pdTrack('Weather Search',{source:'weather'});if(e.target?.id==='aircraftForm')window.pdTrack('Aircraft Saved',{source:'aircraft'})},true);
document.addEventListener('change',e=>{if(e.target?.id==='pdImportAircraft')window.pdTrack('Aircraft Import',{source:'aircraft'})},true);
document.addEventListener('pilotdesk:calculated',()=>{calcDone=true;window.pdTrack('Calculation Completed',{tool:slug()})});
document.addEventListener('pilotdesk:weatherloaded',e=>window.pdTrack('Weather Result',{freshness:e.detail?.stale?'stale':'fresh',source:e.detail?.fallback?'backup':'primary'}));
addEventListener('pagehide',()=>{if(path.startsWith('/calculators/')&&calcDirty&&!calcDone)window.pdTrack('Calculator Abandoned',{tool:slug(),device:matchMedia('(max-width:760px)').matches?'mobile':'desktop'})},{once:true});
})();
