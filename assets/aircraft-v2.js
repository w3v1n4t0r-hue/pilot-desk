(()=>{
'use strict';
if(location.pathname!=='/aircraft.html')return;
const qs=(s,r=document)=>r.querySelector(s),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const toast=m=>window.toast?.(m);
async function proState(){try{return await window.PilotDeskProAccess?.snapshot?.()||{isPro:false,limits:{aircraft:1}}}catch{return{isPro:false,limits:{aircraft:1}}}}
function proHref(){return window.PilotDeskProAccess?.upgradeUrl?.('aircraft-limit')||'/pricing.html?from=aircraft-limit'}
async function canAddAircraft(count){try{return await window.PilotDeskProAccess?.canCreate?.('aircraft',count)??count<1}catch{return count<1}}
function load(){try{return JSON.parse(localStorage.getItem('pd-aircraft')||'[]')}catch{return[]}}
function save(v){try{localStorage.setItem('pd-aircraft',JSON.stringify(v));document.dispatchEvent(new CustomEvent('pilotdesk:aircraft-changed'));return true}catch{return false}}
function uuid(){return globalThis.crypto?.randomUUID?.()||('ac'+Date.now().toString(36)+Math.random().toString(36).slice(2))}
function numOrBlank(v){if(String(v??'').trim()==='')return '';const n=Number(v);return Number.isFinite(n)?String(v).trim():null}
function parseStations(text){let bad=[];String(text||'').split(/\r?\n/).forEach((line,i)=>{if(!line.trim())return;const p=line.split(',').map(x=>x.trim());if(p.length<3||!p[0]||!Number.isFinite(Number(p[1]))||!Number.isFinite(Number(p[2])))bad.push(i+1)});return bad}
function parseEnvelope(text){const lines=String(text||'').split(/\r?\n/).filter(x=>x.trim());if(!lines.length)return {ok:true,count:0};const bad=[];lines.forEach((line,i)=>{const p=line.split(',').map(x=>x.trim());if(p.length<2||!Number.isFinite(Number(p[0]))||!Number.isFinite(Number(p[1])))bad.push(i+1)});return {ok:!bad.length&&lines.length>=3,count:lines.length,bad}}
function run(){const form=qs('#aircraftForm'),list=qs('#aircraftList'),warning=qs('#aircraftFormWarning'),title=qs('#aircraftFormTitle'),state=qs('#aircraftEditState'),count=qs('#aircraftCount');if(!form||!list)return;let editing=null,editSnapshot=null,pending=false,revision=0;
const formSubmit=qs('button[type=submit]',form),clearButton=qs('#aircraftCancelEdit'),importInput=qs('#aircraftImport');
function syncBusy(){if(formSubmit){formSubmit.disabled=pending;formSubmit.textContent=pending?'Working…':'Save aircraft'}if(clearButton)clearButton.disabled=pending;if(importInput){importInput.disabled=pending;qs('label[for=aircraftImport]')?.setAttribute('aria-disabled',String(pending))}list.querySelectorAll('button').forEach(b=>{b.disabled=pending})}
function showWarning(message){warning.textContent=message;warning.classList.add('show')}
function limitWarning(){warning.innerHTML='Free includes 1 aircraft profile. Your existing aircraft is unchanged. <a href="'+proHref()+'">Get PilotDesk Pro</a> to add more.';warning.classList.add('show');window.pdTrack?.('Pro Limit Reached',{feature:'aircraft'})}
async function mutate(work){if(pending)return;pending=true;syncBusy();try{await work()}catch(e){showWarning(e.message||'Could not update the Hangar in this browser.')}finally{pending=false;syncBusy()}}
async function latestForCreate(){for(let i=0;i<3;i++){const before=load();if(before.length>=50){showWarning('This Hangar is at its 50 aircraft profile device limit. Export a backup before removing an aircraft to make room.');return null}const allowed=await canAddAircraft(before.length),latest=load();if(latest.length!==before.length)continue;if(!allowed){limitWarning();return null}return latest}showWarning('The Hangar changed while checking your plan. Try again; no aircraft was saved.');return null}
function activeAfterSave(id,force=false){try{if(force||!localStorage.getItem('pd-aircraft-active'))localStorage.setItem('pd-aircraft-active',id);return true}catch{return false}}
form.addEventListener('input',()=>revision++);
function clear(){editing=null;editSnapshot=null;revision++;form.reset();warning.textContent='';warning.classList.remove('show');title.textContent='Add an aircraft';state.textContent='NEW';qs('#acName')?.focus()}
async function renderPlan(arr){const note=qs('#aircraftPlanNote');if(!note)return;const p=await proState();note.innerHTML=p.isPro?'PilotDesk Pro · no Free-plan aircraft cap · manual cloud backup/restore available. Planning data does not sync automatically.':'Free includes 1 aircraft profile. Existing profiles are preserved; <a href="'+proHref()+'">Pro removes the cap and adds manual cloud backup/restore</a>. Planning data does not sync automatically.'}
function render(){const arr=load(),active=localStorage.getItem('pd-aircraft-active');if(count)count.textContent=`${arr.length} saved aircraft${arr.length===1?'':'s'} · stored only on this device.`;renderPlan(arr);list.innerHTML=arr.length?arr.map(p=>`<article class="pd-card"><div class="pd-card-head"><div><h3>${esc(p.name||'Aircraft')} ${active===p.id?'<span class="pd-flightcat">ACTIVE</span>':''}</h3><p>${[p.tailNumber,p.type,p.sourceNote].filter(Boolean).map(esc).join(' · ')||'Aircraft profile'}</p></div><div class="pd-actions"><button class="pd-btn secondary" type="button" data-use="${esc(p.id)}">Use</button><button class="pd-btn secondary" type="button" data-edit="${esc(p.id)}">Edit</button><button class="pd-btn secondary" type="button" data-copy="${esc(p.id)}">Duplicate</button><button class="pd-btn secondary" type="button" data-del="${esc(p.id)}">Delete</button></div></div><div class="pd-kv"><div><small>Cruise TAS</small><b>${esc(p.cruiseTas||'—')} ${p.cruiseTas?'kt':''}</b></div><div><small>Fuel burn</small><b>${esc(p.fuelBurn||'—')} ${p.fuelBurn?'GPH':''}</b></div><div><small>Usable fuel</small><b>${esc(p.usableFuel||'—')} ${p.usableFuel?'gal':''}</b></div><div><small>Home airport</small><b>${esc(p.homeAirport||'—')}</b></div></div><p>${p.wbStations?`${String(p.wbStations).split(/\r?\n/).filter(Boolean).length} W&B stations saved`: 'No W&B stations saved'}${p.wbEnvelope?' · CG envelope saved':''}${p.reserveMinutes?` · ${esc(p.reserveMinutes)} min default reserve`:''}</p>${p.notes?`<p class="fine">${esc(p.notes)}</p>`:''}<div class="pd-actions"><a class="pd-btn secondary" href="/flights.html?aircraft=${encodeURIComponent(p.id)}">New flight</a>${p.homeAirport?`<a class="pd-btn secondary" href="/airport.html?id=${encodeURIComponent(p.homeAirport)}">${esc(p.homeAirport)} airport</a>`:''}</div></article>`).join(''):'<div class="pd-empty-state"><h3>Your Hangar is empty</h3><p>Add an aircraft once, then PilotDesk can carry its cruise and fuel defaults into saved flights and planning tools.</p></div>';syncBusy()}
function values(){const data=Object.fromEntries(new FormData(form));const numeric=['fuelBurn','fuelPpg','maxWeight','va','tirePsi','maxLandingWeight','emptyWeight','emptyArm','cruiseTas','usableFuel','reserveMinutes'];for(const k of numeric){const x=numOrBlank(data[k]);if(x===null)return {error:`${k} must be a valid number.`};data[k]=x}data.name=String(data.name||'').trim();data.tailNumber=String(data.tailNumber||'').trim().toUpperCase().slice(0,20);data.type=String(data.type||'').trim();data.sourceNote=String(data.sourceNote||'').trim();data.homeAirport=String(data.homeAirport||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);data.notes=String(data.notes||'').trim();data.wbStations=String(data.wbStations||'').trim();data.wbEnvelope=String(data.wbEnvelope||'').trim();if(!data.name)return {error:'Give this aircraft profile a name.'};if(data.homeAirport&&!/^[A-Z0-9]{3,4}$/.test(data.homeAirport))return{error:'Home airport should be a 3- or 4-character identifier.'};const badStations=parseStations(data.wbStations);if(badStations.length)return {error:`Check W&B station line${badStations.length>1?'s':''}: ${badStations.join(', ')}. Use Name, weight, arm.`};const env=parseEnvelope(data.wbEnvelope);if(!env.ok)return {error:env.count<3?'An entered CG envelope needs at least three boundary points.':`Check CG envelope line${env.bad.length>1?'s':''}: ${env.bad.join(', ')}. Use CG inches, weight pounds.`};const checks=[['cruiseTas',1,1000,'Cruise TAS'],['usableFuel',0,10000,'Usable fuel'],['reserveMinutes',0,600,'Default reserve'],['fuelBurn',0,10000,'Fuel burn'],['fuelPpg',.1,20,'Fuel density'],['maxWeight',1,2000000,'Reference/max weight'],['va',1,1000,'Va'],['tirePsi',1,500,'Tire pressure'],['maxLandingWeight',1,2000000,'Max landing weight'],['emptyWeight',0,2000000,'Empty weight'],['emptyArm',-10000,10000,'Empty arm']];for(const [k,min,max,label] of checks){if(data[k]!==''&&(Number(data[k])<min||Number(data[k])>max))return {error:`${label} is outside the allowed sanity range. Recheck the value.`}}return {data}}
function exportProfiles(){const profiles=load(),data={format:'PilotDesk-aircraft-profiles',version:2,exportedAt:new Date().toISOString(),aircraft:profiles,profiles,active:localStorage.getItem('pd-aircraft-active')};const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='pilotdesk-hangar.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);toast('Hangar backup exported')}
async function importProfiles(file){
 if(!file)return;
 const before=localStorage.getItem('pd-aircraft');
 await mutate(async()=>{
  const j=JSON.parse(await file.text()),incoming=Array.isArray(j)?j:Array.isArray(j.profiles)?j.profiles:Array.isArray(j.aircraft)?j.aircraft:[];
  if(!incoming.length)throw new Error('No aircraft profiles found in that file.');
  if(incoming.length>50)throw new Error('This backup contains more than 50 aircraft. Choose a backup with 50 or fewer profiles.');
  const safe=incoming.filter(x=>x&&typeof x==='object'&&!Array.isArray(x)).map(x=>({...x,id:String(x.id||uuid()),name:String(x.name||x.type||'Imported aircraft').slice(0,80)}));
  if(!safe.length||safe.length!==incoming.length||new Set(safe.map(x=>x.id)).size!==safe.length)throw new Error('The backup contains invalid or duplicate aircraft profiles. Nothing was imported.');
  const paid=(await proState()).isPro;
  if(!paid&&safe.length>1)throw new Error('Free includes 1 aircraft profile. Import a one-aircraft backup or upgrade to Pro before importing a larger Hangar.');
  if(localStorage.getItem('pd-aircraft')!==before)throw new Error('The Hangar changed while reading this backup. Review the current profiles and retry the import.');
  if(!save(safe))throw new Error('Could not import the backup. Your existing Hangar was not changed.');
  const active=safe.some(x=>x.id===j.active)?j.active:safe[0].id;
  const selected=activeAfterSave(active,true);warning.textContent='';warning.classList.remove('show');render();toast('Hangar backup imported');
  if(!selected)showWarning('Backup imported, but the active aircraft selection could not be updated.');
 });
}
form.addEventListener('submit',e=>{
 e.preventDefault();if(pending)return;
 const v=values();if(v.error){showWarning(v.error);return}
 const targetId=editing,originalEdit=editSnapshot,submittedRevision=revision;
 void mutate(async()=>{
  let arr=load(),old=targetId&&arr.find(x=>x.id===targetId);
  if(targetId){
   if(!old||JSON.stringify(old)!==originalEdit){showWarning('This aircraft changed in another tab. Reopen its profile to review the latest values before saving.');return}
  }else{arr=await latestForCreate();if(!arr)return}
  const obj={...(old||{}),...v.data,id:targetId||uuid(),updatedAt:Date.now()};
  arr=targetId?arr.map(x=>x.id===targetId?obj:x):[obj,...arr];
  if(!save(arr)){showWarning('Could not save aircraft in this browser. Your form is preserved; try again.');return}
  const selected=activeAfterSave(obj.id);
  document.dispatchEvent(new CustomEvent('pilotdesk:aircraft-changed',{detail:{id:obj.id,action:targetId?'updated':'saved'}}));
  if(revision===submittedRevision)clear();
  else{editing=obj.id;editSnapshot=JSON.stringify(obj);title.textContent='Edit aircraft';state.textContent='EDITING';showWarning('Aircraft saved. Your newer form edits are still here; save again to update it.')}
  render();toast('Aircraft saved to My Hangar');
  if(!selected)showWarning('Aircraft saved, but the active selection could not be updated.');
 });
});
clearButton?.addEventListener('click',()=>{if(!pending)clear()});
qs('#aircraftExport')?.addEventListener('click',exportProfiles);
importInput?.addEventListener('change',e=>{const file=e.target.files?.[0];e.target.value='';if(!pending)void importProfiles(file)});
list.addEventListener('click',e=>{
 const btn=e.target.closest('button');if(!btn||pending)return;
 const id=btn.dataset.use||btn.dataset.edit||btn.dataset.copy||btn.dataset.del;if(!id)return;
 const arr=load(),p=arr.find(x=>x.id===id);if(!p)return;
 if(btn.dataset.use){if(!activeAfterSave(id,true)){showWarning('Could not change the active aircraft.');return}document.dispatchEvent(new CustomEvent('pilotdesk:aircraft-changed',{detail:{id,action:'active'}}));render();toast('Active aircraft changed');return}
 if(btn.dataset.edit){clear();editing=id;editSnapshot=JSON.stringify(p);Object.entries(p).forEach(([k,v])=>{const el=form.elements[k];if(el)el.value=v??''});title.textContent='Edit aircraft';state.textContent='EDITING';scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});return}
 if(btn.dataset.copy){void mutate(async()=>{
  const latest=await latestForCreate();if(!latest)return;
  const source=latest.find(x=>x.id===id);if(!source){showWarning('That aircraft was removed while checking your plan. Nothing was duplicated.');return}
  const c={...source,id:uuid(),name:`${source.name} copy`,updatedAt:Date.now()};
  if(!save([c,...latest])){showWarning('Could not duplicate aircraft. Your existing Hangar was not changed.');return}
  document.dispatchEvent(new CustomEvent('pilotdesk:aircraft-changed',{detail:{id:c.id,action:'duplicated'}}));warning.textContent='';warning.classList.remove('show');render();toast('Aircraft duplicated');
 });return}
 if(btn.dataset.del){if(!confirm(`Delete ${p.name}?`))return;const latest=load();if(!latest.some(x=>x.id===id&&JSON.stringify(x)===JSON.stringify(p))){showWarning('That aircraft changed while confirming deletion. Review it and try again.');return}
  const remaining=latest.filter(x=>x.id!==id);
  if(!save(remaining)){showWarning('Could not delete aircraft. Your existing Hangar was not changed.');return}
  try{if(localStorage.getItem('pd-aircraft-active')===id){if(remaining[0])localStorage.setItem('pd-aircraft-active',remaining[0].id);else localStorage.removeItem('pd-aircraft-active')}}catch{showWarning('Aircraft deleted, but the active selection could not be updated.')}
  document.dispatchEvent(new CustomEvent('pilotdesk:aircraft-changed',{detail:{id,action:'deleted'}}));render();toast('Aircraft deleted');
 }
});
window.addEventListener('storage',e=>{if(e.key==='pd-aircraft'||e.key==='pd-aircraft-active'||e.key===null)render()});

render();}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',run,{once:true});else run();
})();
