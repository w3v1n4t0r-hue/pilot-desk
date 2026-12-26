(()=>{
'use strict';
const qs=(s,r=document)=>r.querySelector(s), qsa=(s,r=document)=>[...r.querySelectorAll(s)];
const KEY_DRAFT='pd-wb-v2-draft', KEY_SCEN='pd-wb-v2-scenarios';
const rowsHost=qs('#wbRows'); if(!rowsHost)return;
const depW=qs('#wbDepW'),depM=qs('#wbDepM'),depCG=qs('#wbDepCG'),ldgW=qs('#wbLdgW'),ldgM=qs('#wbLdgM'),ldgCG=qs('#wbLdgCG');
const warn=qs('#wbSafetyWarning'), depEnv=qs('#wbDepEnvelope'),ldgEnv=qs('#wbLdgEnvelope'),chart=qs('#wbChart');
const profileSelect=qs('#wbAircraftProfile'),fuelStation=qs('#wbFuelStation'),envelopeInput=qs('#wbEnvelope'),scenarioName=qs('#wbScenarioName');
let rows=[], envelope=[], autosaveTimer=0, undoRow=null;
let cgFrame=0,cgDomain='',cgPositions={};
const cgReducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');
const uid=()=>globalThis.crypto?.randomUUID?.()||('r'+Date.now().toString(36)+Math.random().toString(36).slice(2));
const n=v=>{if(String(v??'').trim()==='')return NaN;const x=Number(v);return Number.isFinite(x)?x:NaN};
const fmt=(v,d=1)=>Number.isFinite(v)?v.toLocaleString(undefined,{minimumFractionDigits:d,maximumFractionDigits:d}):'—';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const toast=m=>window.toast?.(m);
function recordRecentWb(){let a=[];try{a=JSON.parse(localStorage.getItem('pd-recent')||'[]')}catch{};const path='/weight-balance.html',title='Weight & Balance Builder';a=[{title,path,usedAt:Date.now()},...a.filter(x=>x.path!==path)].slice(0,8);saveJSON('pd-recent',a)}
function loadJSON(k,d){try{return JSON.parse(localStorage.getItem(k)||JSON.stringify(d))}catch{return d}}
function saveJSON(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true}catch{return false}}
function setWarn(m=''){warn.textContent=m;warn.classList.toggle('show',Boolean(m))}
function blankRow(name='Station',dep='',ldg='',arm=''){return {id:uid(),name,dep:String(dep),ldg:String(ldg),arm:String(arm)}}
function defaultRows(){return [blankRow('Basic Empty Weight'),blankRow('Front seats'),blankRow('Rear seats'),blankRow('Fuel'),blankRow('Baggage')]}
function profiles(){return loadJSON('pd-aircraft',[])}
function activeProfile(){const id=localStorage.getItem('pd-aircraft-active');return profiles().find(p=>p.id===id)||null}
function rowHTML(r){return `<div class="wb-row wb-data" role="row" data-id="${esc(r.id)}">
<label class="wb-cell wb-name"><span class="wb-mobile-label">Station</span><input data-k="name" value="${esc(r.name)}" maxlength="80" aria-label="Station name"></label>
<label class="wb-cell"><span class="wb-mobile-label">Departure wt</span><input data-k="dep" type="number" step="any" inputmode="decimal" value="${esc(r.dep)}" aria-label="Departure station weight in pounds"></label>
<label class="wb-cell"><span class="wb-mobile-label">Landing wt</span><input data-k="ldg" type="number" step="any" inputmode="decimal" value="${esc(r.ldg)}" aria-label="Landing station weight in pounds"></label>
<label class="wb-cell"><span class="wb-mobile-label">Arm</span><input data-k="arm" type="number" step="any" inputmode="decimal" value="${esc(r.arm)}" aria-label="Station arm in inches"></label>
<div class="wb-cell wb-number"><span class="wb-mobile-label">Dep moment</span><span data-dep-moment>—</span></div>
<div class="wb-cell wb-number"><span class="wb-mobile-label">Ldg moment</span><span data-ldg-moment>—</span></div>
<div class="wb-row-actions"><button type="button" data-duplicate aria-label="Duplicate station" title="Duplicate station">⧉</button><button type="button" data-remove aria-label="Remove station" title="Remove station">×</button></div>
</div>`}
function renderRows(){rowsHost.innerHTML=rows.map(rowHTML).join('');refreshFuelStations();calculate(false);document.dispatchEvent(new CustomEvent("pilotdesk:wb-rows-rendered"))}
function readDOM(){qsa('.wb-row',rowsHost).forEach(el=>{const r=rows.find(x=>x.id===el.dataset.id);if(!r)return;qsa('[data-k]',el).forEach(i=>r[i.dataset.k]=i.value)})}
function validRow(r){const dw=n(r.dep),lw=n(r.ldg),a=n(r.arm);if(!r.name.trim())return {ok:false,msg:'Each station needs a name.'};if(!Number.isFinite(dw)||!Number.isFinite(lw)||!Number.isFinite(a))return {ok:false,msg:`${r.name}: enter departure weight, landing weight, and arm.`};if(/^basic empty weight$/i.test(r.name.trim())&&(dw<=0||lw<=0))return {ok:false,msg:'Basic empty weight must be greater than zero.'};if(dw<0||lw<0)return {ok:false,msg:`${r.name}: station weights cannot be negative.`};if(Math.abs(a)>10000||dw>1000000||lw>1000000)return {ok:false,msg:`${r.name}: a value appears implausible. Recheck the approved loading data.`};return {ok:true,dw,lw,a}}
function totals(phase){if(profileSelect.value&&!rows.some(r=>/^basic empty weight$/i.test(r.name.trim())))return {ok:false,msg:'The selected aircraft needs a Basic Empty Weight row. Verify the current aircraft record.'};let W=0,M=0;for(const r of rows){const v=validRow(r);if(!v.ok)return {ok:false,msg:v.msg};const w=phase==='dep'?v.dw:v.lw;W+=w;M+=w*v.a}if(!(W>0))return {ok:false,msg:'Total weight must be greater than zero.'};return {ok:true,W,M,cg:M/W}}
function pointInPolygon(x,y,poly){let inside=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){const xi=poly[i][0],yi=poly[i][1],xj=poly[j][0],yj=poly[j][1],dx=xj-xi,dy=yj-yi,scale=Math.max(1,Math.hypot(dx,dy)),eps=1e-9*Math.max(1,Math.abs(x),Math.abs(y),Math.abs(xi),Math.abs(yi),Math.abs(xj),Math.abs(yj)),cross=(x-xi)*dy-(y-yi)*dx;if(Math.abs(cross)<=eps*scale&&x>=Math.min(xi,xj)-eps&&x<=Math.max(xi,xj)+eps&&y>=Math.min(yi,yj)-eps&&y<=Math.max(yi,yj)+eps)return true;const crossesRay=((yi>y)!==(yj>y))&&(x<(dx*(y-yi))/dy+xi);if(crossesRay)inside=!inside}return inside}
function envelopeState(t,el){if(!t.ok){el.textContent='Unable to evaluate';el.dataset.state='';return}if(envelope.length<3){el.textContent=envelopeInput.value.trim()?'Unable to evaluate entered envelope':'No envelope entered';el.dataset.state='';return}const inside=pointInPolygon(t.cg,t.W,envelope);el.textContent=inside?'Inside entered envelope':'Outside entered envelope';el.dataset.state=inside?'inside':'outside'}
function draw(dep,ldg){if(!chart)return;cancelAnimationFrame(cgFrame);const ctx=chart.getContext('2d');const W=chart.width,H=chart.height;ctx.clearRect(0,0,W,H);ctx.fillStyle='#090b0d';ctx.fillRect(0,0,W,H);const pts=[...envelope];if(dep?.ok)pts.push([dep.cg,dep.W]);if(ldg?.ok)pts.push([ldg.cg,ldg.W]);if(!pts.length){cgPositions={};cgDomain='';ctx.fillStyle='#777b82';ctx.font='22px system-ui';ctx.textAlign='center';ctx.fillText('Enter an envelope to graph CG',W/2,H/2);return}
let xs=pts.map(p=>p[0]),ys=pts.map(p=>p[1]),xmin=Math.min(...xs),xmax=Math.max(...xs),ymin=Math.min(...ys),ymax=Math.max(...ys);let xp=Math.max(2,(xmax-xmin)*.12),yp=Math.max(50,(ymax-ymin)*.12);xmin-=xp;xmax+=xp;ymin=Math.max(0,ymin-yp);ymax+=yp;const L=58,R=18,T=20,B=42,sx=x=>L+(x-xmin)/(xmax-xmin||1)*(W-L-R),sy=y=>H-B-(y-ymin)/(ymax-ymin||1)*(H-T-B);
ctx.strokeStyle='#2f3339';ctx.lineWidth=1;ctx.fillStyle='#8d9198';ctx.font='14px system-ui';ctx.textAlign='right';for(let i=0;i<=4;i++){let y=ymin+(ymax-ymin)*i/4,py=sy(y);ctx.beginPath();ctx.moveTo(L,py);ctx.lineTo(W-R,py);ctx.stroke();ctx.fillText(Math.round(y),L-8,py+5)}ctx.textAlign='center';for(let i=0;i<=4;i++){let x=xmin+(xmax-xmin)*i/4,px=sx(x);ctx.beginPath();ctx.moveTo(px,T);ctx.lineTo(px,H-B);ctx.stroke();ctx.fillText(x.toFixed(1),px,H-16)}ctx.save();ctx.translate(15,H/2);ctx.rotate(-Math.PI/2);ctx.fillText('Weight (lb)',0,0);ctx.restore();ctx.fillText('CG (in)',(L+W-R)/2,H-2);
if(envelope.length>=3){ctx.beginPath();envelope.forEach((p,i)=>{const x=sx(p[0]),y=sy(p[1]);i?ctx.lineTo(x,y):ctx.moveTo(x,y)});ctx.closePath();ctx.fillStyle='rgba(180,185,192,.08)';ctx.fill();ctx.strokeStyle='#9fa4ab';ctx.lineWidth=2;ctx.stroke()}
// Keep axes fixed during motion. A changed envelope or scale renders immediately.
const domain=JSON.stringify([W,H,xmin,xmax,ymin,ymax,envelope]);
const targets={};if(dep?.ok)targets.dep=[sx(dep.cg),sy(dep.W)];if(ldg?.ok)targets.ldg=[sx(ldg.cg),sy(ldg.W)];
const start=domain===cgDomain?cgPositions:{};cgDomain=domain;
const moving=!cgReducedMotion.matches&&Object.keys(targets).some(k=>start[k]&&(start[k][0]!==targets[k][0]||start[k][1]!==targets[k][1]));
const background=moving?ctx.getImageData(0,0,W,H):null;
const began=performance.now();
function paint(now){
 const progress=!moving||cgReducedMotion.matches?1:Math.min(1,(now-began)/180),ease=1-(1-progress)**3;
 if(background)ctx.putImageData(background,0,0);
 cgPositions={};
 for(const [key,target] of Object.entries(targets)){
  const from=start[key]||target,x=from[0]+(target[0]-from[0])*ease,y=from[1]+(target[1]-from[1])*ease;cgPositions[key]=[x,y];
  ctx.fillStyle=key==='dep'?'#f2f3f5':'#a9afb8';ctx.beginPath();ctx.arc(x,y,7,0,Math.PI*2);ctx.fill();ctx.font='bold 13px system-ui';ctx.textAlign='left';ctx.fillText(key==='dep'?'Departure':'Landing',x+10,y-9);
 }
 if(progress<1)cgFrame=requestAnimationFrame(paint);
}
paint(began);
}
function calculate(doSave=true){readDOM();let firstErr='';qsa('.wb-row',rowsHost).forEach(el=>{const r=rows.find(x=>x.id===el.dataset.id),v=r?validRow(r):{ok:false};el.classList.toggle('wb-invalid',!v.ok);if(v.ok){qs('[data-dep-moment]',el).textContent=fmt(v.dw*v.a,0);qs('[data-ldg-moment]',el).textContent=fmt(v.lw*v.a,0)}else{qs('[data-dep-moment]',el).textContent='—';qs('[data-ldg-moment]',el).textContent='—';if(!firstErr)firstErr=v.msg||'Check station inputs.'}});
const d=totals('dep'),l=totals('ldg');if(!d.ok||!l.ok){setWarn(firstErr||d.msg||l.msg);[depW,depM,depCG,ldgW,ldgM,ldgCG].forEach(e=>e.textContent='—');envelopeState(d,depEnv);envelopeState(l,ldgEnv);draw(d,l);if(doSave)scheduleSave();return}
setWarn(envelopeInput.value.trim()&&!envelope.length?'Entered CG envelope cannot be evaluated. Verify and correct the boundary, or clear it for arithmetic only.':'');depW.textContent=fmt(d.W,1)+' lb';depM.textContent=fmt(d.M,0)+' lb-in';depCG.textContent=fmt(d.cg,2)+' in';ldgW.textContent=fmt(l.W,1)+' lb';ldgM.textContent=fmt(l.M,0)+' lb-in';ldgCG.textContent=fmt(l.cg,2)+' in';envelopeState(d,depEnv);envelopeState(l,ldgEnv);if(envelope.length>=3){const depOutside=!pointInPolygon(d.cg,d.W,envelope),ldgOutside=!pointInPolygon(l.cg,l.W,envelope);if(depOutside||ldgOutside)setWarn((depOutside&&ldgOutside?'Departure and landing points are':depOutside?'Departure point is':'Landing point is')+' outside the entered CG envelope. Verify the boundary and loading against the approved source.')}draw(d,l);recordRecentWb();if(!envelopeInput.value.trim()||envelope.length>=3)document.dispatchEvent(new CustomEvent('pilotdesk:wb-calculated',{detail:{departureWeight:d.W,departureCg:d.cg,landingWeight:l.W,landingCg:l.cg}}));if(doSave)scheduleSave()}
function currentState(){readDOM();return {version:2,name:scenarioName.value.trim(),profileId:profileSelect.value,rows:rows.map(r=>({...r})),envelopeText:envelopeInput.value,updatedAt:Date.now()}}
function scheduleSave(){clearTimeout(autosaveTimer);qs('#wbAutosaveStatus').textContent='Saving…';autosaveTimer=setTimeout(()=>{const ok=saveJSON(KEY_DRAFT,currentState());qs('#wbAutosaveStatus').textContent=ok?'Autosaved on this device.':'Could not autosave in this browser.'},250)}
function ensureSavedProfileBasics(profileId){if(profileId&&!rows.some(r=>/^basic empty weight$/i.test(String(r.name??'').trim())))rows.unshift(blankRow('Basic Empty Weight'));}
function restoreDraft(){const d=loadJSON(KEY_DRAFT,null);if(!d||d.version!==2||!Array.isArray(d.rows)||!d.rows.length)return false;rows=d.rows.map(r=>({id:r.id||uid(),name:String(r.name??'Station'),dep:String(r.dep??''),ldg:String(r.ldg??''),arm:String(r.arm??'')}));scenarioName.value=d.name||'';profileSelect.value=d.profileId||'';ensureSavedProfileBasics(d.profileId);envelopeInput.value=d.envelopeText||'';parseEnvelope(false,false);return true}
function populateProfiles(){const arr=profiles(),requested=new URLSearchParams(location.search).get('aircraft'),active=requested||localStorage.getItem('pd-aircraft-active');profileSelect.innerHTML='<option value="">Manual / no profile</option>'+arr.map(p=>`<option value="${esc(p.id)}">${esc(p.name||p.type||'Aircraft')}</option>`).join('');if(active&&arr.some(p=>p.id===active)){profileSelect.value=active;if(requested)localStorage.setItem('pd-aircraft-active',active)}}
function loadProfile(p){
 if(!p)return;
 const ew=n(p.emptyWeight),ea=n(p.emptyArm),weight=Number.isFinite(ew)&&ew>0?ew:'',arm=Number.isFinite(ea)?ea:'';
 // Never omit the empty-aircraft row: a partial profile is not a complete loading table.
 const out=[blankRow('Basic Empty Weight',weight,weight,arm)];
 String(p.wbStations||'').split(/\r?\n/).forEach(line=>{
  if(!line.trim())return;
  const parts=line.split(',').map(x=>x.trim()),w=n(parts[1]),a=n(parts[2]);
  // Keep malformed nonempty station lines visible and incomplete until explicitly repaired or removed.
  const stationWeight=Number.isFinite(w)?w:'',stationArm=parts.length===3&&Number.isFinite(a)?a:'';
  out.push(blankRow(parts[0]||'',stationWeight,stationWeight,stationArm));
 });
 rows=out.length===1&&weight===''&&arm===''?defaultRows():out;
 scenarioName.value=p.name?`${p.name} loading`:'';
 envelopeInput.value=p.wbEnvelope||'';parseEnvelope(false,false);renderRows();localStorage.setItem('pd-aircraft-active',p.id);scheduleSave();toast('Aircraft profile loaded — verify every value');
}
function refreshFuelStations(){const old=fuelStation.value;fuelStation.innerHTML=rows.map(r=>`<option value="${esc(r.id)}">${esc(r.name||'Station')}</option>`).join('');if(rows.some(r=>r.id===old))fuelStation.value=old;else{const likely=rows.find(r=>/fuel/i.test(r.name));if(likely)fuelStation.value=likely.id}}
// A boundary must describe a simple, nondegenerate polygon. Repeating the
// first vertex once at the end is a harmless conventional closure.
function validateEnvelope(points){
 const same=(a,b)=>a[0]===b[0]&&a[1]===b[1];
 const vertices=points.slice();
 if(vertices.length>1&&same(vertices[0],vertices.at(-1)))vertices.pop();
 if(vertices.length<3)return {error:'Enter at least three distinct boundary points.'};
 if(vertices.length>500)return {error:'Enter no more than 500 boundary points.'};
 if(vertices.some(([x,y])=>!Number.isFinite(x)||!Number.isFinite(y)||y<=0||Math.abs(x)>10000||y>2000000))return {error:'Boundary values are outside the allowed sanity range. Recheck CG inches and positive weight in pounds.'};
 const xs=vertices.map(p=>p[0]),ys=vertices.map(p=>p[1]),xmin=Math.min(...xs),ymin=Math.min(...ys),dx=Math.max(...xs)-xmin,dy=Math.max(...ys)-ymin;
 if(!(dx>0&&dy>0))return {error:'Boundary points must enclose an area.'};
 // Scale the two axes independently for stable orientation tests; keep
 // the original coordinates for display and point-in-polygon evaluation.
 const v=vertices.map(([x,y])=>[(x-xmin)/dx,(y-ymin)/dy]),eps=1e-10,N=v.length;
 const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 const near=(a,b)=>Math.abs(a[0]-b[0])<=eps&&Math.abs(a[1]-b[1])<=eps;
 const on=(a,b,c)=>Math.abs(cross(a,b,c))<=eps&&c[0]>=Math.min(a[0],b[0])-eps&&c[0]<=Math.max(a[0],b[0])+eps&&c[1]>=Math.min(a[1],b[1])-eps&&c[1]<=Math.max(a[1],b[1])+eps;
 const sign=x=>x>eps?1:x< -eps?-1:0;
 const intersects=(a,b,c,d)=>{
  const o1=sign(cross(a,b,c)),o2=sign(cross(a,b,d)),o3=sign(cross(c,d,a)),o4=sign(cross(c,d,b));
  return o1*o2<0&&o3*o4<0||on(a,b,c)||on(a,b,d)||on(c,d,a)||on(c,d,b);
 };
 for(let i=0;i<N;i++){
  for(let j=i+1;j<N;j++)if(near(v[i],v[j]))return {error:'Boundary points repeat or nearly overlap.'};
  const a=v[(i+N-1)%N],b=v[i],c=v[(i+1)%N];
  if(Math.abs(cross(a,b,c))<=eps&&(a[0]-b[0])*(c[0]-b[0])+(a[1]-b[1])*(c[1]-b[1])>0)return {error:'Boundary edges overlap or backtrack.'};
 }
 for(let i=0;i<N;i++)for(let j=i+1;j<N;j++){
  if(j===i+1||(i===0&&j===N-1))continue;
  if(intersects(v[i],v[(i+1)%N],v[j],v[(j+1)%N]))return {error:'Boundary edges cross or touch out of sequence. Enter the perimeter in order.'};
 }
 const area=v.reduce((sum,p,i)=>sum+p[0]*v[(i+1)%N][1]-p[1]*v[(i+1)%N][0],0);
 if(Math.abs(area)<=eps)return {error:'Boundary points must enclose an area.'};
 return {points:vertices};
}
function parseEnvelope(show=true,recalculate=true){
 const pts=[];let bad=0;String(envelopeInput.value||'').split(/\r?\n/).forEach(line=>{
  if(!line.trim())return;
  const parts=line.split(',').map(v=>v.trim()),p=parts.map(Number);
  if(parts.length===2&&parts.every(v=>v!=='')&&p.every(Number.isFinite))pts.push(p);else bad++;
 });
 envelope=[];
 const hint=qs('#wbEnvelopeHint');
 if(bad)hint.textContent=`${bad} envelope line${bad===1?'':'s'} could not be read. Envelope not applied; correct every line using CG,weight.`;
 else if(pts.length){
  const result=validateEnvelope(pts);
  if(result.error)hint.textContent='Envelope not applied. '+result.error;
  else{envelope=result.points;hint.textContent=`${envelope.length} entered boundary points are being used. Verify them against the current approved source.`;}
 }else hint.textContent='No envelope is loaded. PilotDesk will calculate CG without judging limits.';
 if(recalculate)calculate(false);if(show&&envelope.length)toast('Entered envelope applied');
}
function scenarioList(){const host=qs('#wbScenarioList'),arr=loadJSON(KEY_SCEN,[]);host.innerHTML=arr.length?arr.map(s=>`<article class="wb-saved"><div><b>${esc(s.name||'Untitled scenario')}</b><small>${new Date(s.savedAt).toLocaleString()}</small></div><div><button class="utility-btn" data-wb-open="${esc(s.id)}">Open</button><button class="utility-btn" data-wb-delete="${esc(s.id)}">Delete</button></div></article>`).join(''):'<p>No saved W&amp;B scenarios on this device.</p>'}
function saveScenario(){const name=scenarioName.value.trim()||`W&B ${new Date().toLocaleDateString()}`;let arr=loadJSON(KEY_SCEN,[]);const state=currentState(),id=uid();arr.unshift({...state,id,name,savedAt:Date.now()});arr=arr.slice(0,30);saveJSON(KEY_SCEN,arr);scenarioName.value=name;scenarioList();toast('W&B scenario saved on this device')}
async function saveAccountCalculation(){parseEnvelope(false);readDOM();if(envelopeInput.value.trim()&&!envelope.length){toast('Correct or clear the entered CG envelope before saving');return}const d=totals('dep'),l=totals('ldg');if(!d.ok||!l.ok){toast('Complete the loading inputs before saving');return}const service=window.PilotDeskSavedCalculations;if(!service){toast('Account save is still loading');return}const outside=envelope.length>=3?{departure:!pointInPolygon(d.cg,d.W,envelope),landing:!pointInPolygon(l.cg,l.W,envelope)}:null;const saved=await service.save({toolSlug:'weight-balance-builder',title:scenarioName.value.trim()||'Weight & Balance',inputs:currentState(),result:{departureWeight:d.W,departureMoment:d.M,departureCg:d.cg,landingWeight:l.W,landingMoment:l.M,landingCg:l.cg,envelopeChecked:Boolean(outside),outsideEnvelope:outside}});if(saved.ok){toast('Weight & Balance saved to your PilotDesk account');window.pdTrack?.('Calculation Saved',{calculator:'weight-balance-builder'});return}if(saved.reason==='signin'){location.assign(saved.url);return}toast('Could not save Weight & Balance to your account')}
function openScenario(id){const s=loadJSON(KEY_SCEN,[]).find(x=>x.id===id);if(!s)return;rows=(s.rows||[]).map(r=>({...r,id:r.id||uid()}));scenarioName.value=s.name||'';profileSelect.value=s.profileId||'';ensureSavedProfileBasics(s.profileId);envelopeInput.value=s.envelopeText||'';parseEnvelope(false,false);renderRows();qs('#wbScenarioDialog')?.close();scheduleSave();toast('Scenario loaded')}
function applyFuel(){const r=rows.find(x=>x.id===fuelStation.value);if(!r)return toast('Choose a fuel station');const dg=n(qs('#wbFuelDepGal').value),lg=n(qs('#wbFuelLdgGal').value),dens=n(qs('#wbFuelDensity').value);if(!Number.isFinite(dg)||!Number.isFinite(lg)||!Number.isFinite(dens)||dg<0||lg<0||dens<=0)return toast('Check fuel gallons and density');if(lg>dg){setWarn('Landing fuel is greater than departure fuel. That may be intentional, but verify the scenario.')}r.dep=(dg*dens).toFixed(2);r.ldg=(lg*dens).toFixed(2);renderRows();scheduleSave();toast('Fuel weights applied')}
rowsHost.addEventListener('input',e=>{if(e.target.matches('[data-k]'))calculate()});
rowsHost.addEventListener('click',e=>{const el=e.target.closest('.wb-row');if(!el)return;const i=rows.findIndex(r=>r.id===el.dataset.id);if(i<0)return;if(e.target.closest('[data-remove]')){undoRow={row:{...rows[i]},index:i};rows.splice(i,1);renderRows();scheduleSave();toast('Station removed')}if(e.target.closest('[data-duplicate]')){const copy={...rows[i],id:uid(),name:(rows[i].name||'Station')+' copy'};rows.splice(i+1,0,copy);renderRows();scheduleSave();toast('Station duplicated')}});
qs('#addStation').addEventListener('click',()=>{rows.push(blankRow());renderRows();qsa('.wb-row input',rowsHost).at(-6)?.focus();scheduleSave()});
qs('#wbLoadProfile').addEventListener('click',()=>{const p=profiles().find(x=>x.id===profileSelect.value);if(!p)return toast('Choose an aircraft profile first');if(rows.some(r=>[r.dep,r.ldg,r.arm].some(v=>String(v).trim()!==''))&&!confirm('Replace the current loading table with the selected aircraft profile?'))return;loadProfile(p)});
qs('#wbSaveScenario').addEventListener('click',saveScenario);
qs('#wbSaveAccount')?.addEventListener('click',saveAccountCalculation);
qs('#wbOpenScenarios').addEventListener('click',()=>{scenarioList();qs('#wbScenarioDialog')?.showModal()});
qs('#wbScenarioList').addEventListener('click',e=>{const o=e.target.closest('[data-wb-open]'),d=e.target.closest('[data-wb-delete]');if(o)openScenario(o.dataset.wbOpen);if(d){saveJSON(KEY_SCEN,loadJSON(KEY_SCEN,[]).filter(x=>x.id!==d.dataset.wbDelete));scenarioList();toast('Scenario deleted')}});
qs('#wbClear').addEventListener('click',()=>{if(!confirm('Start a new blank W&B scenario?'))return;rows=defaultRows();scenarioName.value='';envelopeInput.value='';envelope=[];renderRows();localStorage.removeItem(KEY_DRAFT);toast('New W&B scenario')});
qs('#wbPrint').addEventListener('click',()=>window.print());
qs('#wbApplyEnvelope').addEventListener('click',()=>parseEnvelope(true));
qs('#wbApplyFuel').addEventListener('click',applyFuel);
qsa('[data-density]').forEach(b=>b.addEventListener('click',()=>{qs('#wbFuelDensity').value=b.dataset.density;toast(`Fuel density set to ${b.dataset.density} lb/US gal`)}));
scenarioName.addEventListener('input',scheduleSave);profileSelect.addEventListener('change',()=>calculate());envelopeInput.addEventListener('input',()=>{parseEnvelope(false);scheduleSave()});
window.addEventListener('beforeunload',()=>saveJSON(KEY_DRAFT,currentState()));
populateProfiles();if(!restoreDraft()){const p=activeProfile();if(p)loadProfile(p);else rows=defaultRows()}renderRows();
window.PilotDeskWB={getState:currentState,calculate,totals:()=>({departure:totals('dep'),landing:totals('ldg')})};
})();
