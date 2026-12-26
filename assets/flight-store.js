/* One store for planner, saved flights and briefs. Legacy data stays as backup. */
(()=>{'use strict';const key='pd-saved-flights';
function read(k,fallback=[]){try{return JSON.parse(localStorage.getItem(k)||JSON.stringify(fallback))}catch{return fallback}}
function list(){const v=read(key);return Array.isArray(v)?v:[]}
function write(v){localStorage.setItem(key,JSON.stringify(v));document.dispatchEvent(new CustomEvent('pilotdesk:flights-changed'))}
function migrate(){if(read('pd-flight-migration-v2',false))return;const current=list(),old=read('pd-flights-v1');if(Array.isArray(old))for(const f of old){if(!f?.id||current.some(x=>x.id===f.id))continue;current.push({...f,burn:f.burn??f.fuelBurn??'',createdAt:f.createdAt||f.updatedAt||Date.now()})}write(current);localStorage.setItem('pd-flight-migration-v2','true')}
try{migrate()}catch{}
// A brief starts from a snapshot, then waits for route/weather/procedure requests.
// Only stamp the same saved record, without reordering or replacing any fields.
function reviewVersion(f){const {lastReviewedAt,...snapshot}=f;return JSON.stringify(snapshot)}
function markReviewed(snapshot,reviewedAt){
 if(!snapshot?.id||!Number.isFinite(reviewedAt))return 'unavailable';
 const all=list(),index=all.findIndex(f=>f?.id===snapshot.id);
 if(index<0)return 'removed';
 const current=all[index];
 if(reviewVersion(current)!==reviewVersion(snapshot))return 'changed';
 const lastReviewedAt=Math.max(Number(current.lastReviewedAt)||0,reviewedAt);
 try{if(lastReviewedAt!==current.lastReviewedAt){all[index]={...current,lastReviewedAt};write(all)}return 'saved'}
 catch{return 'unavailable'}
}
window.PilotDeskFlights={list,write,markReviewed,get:id=>list().find(f=>f.id===id),upsert:f=>{const all=list(),old=all.find(x=>x.id===f.id);write([{...old,...f},...all.filter(x=>x.id!==f.id)])}};
})();
