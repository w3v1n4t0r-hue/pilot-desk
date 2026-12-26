(()=>{
'use strict';
const $=s=>document.querySelector(s),N=window.PilotDeskNavlog,PROC_KEY='pd-route-procedures';
const PRACTICE_ROUTE='PRACTICE-NORTH,47.5,-98 PRACTICE-MID,47,-98 PRACTICE-SOUTH,46.5,-98';
const isPracticeRoute=route=>N?.isPracticeRoute?.(route)===true;
// Keep the regular local draft separate for the life of a practice tab.
let practiceSession=false;
function isPracticeSession(){
  if(isPracticeRoute($('#rpRoute')?.value))practiceSession=true;
  return practiceSession;
}
const FAA_ROOT='https://tiles.arcgis.com/tiles/ssFJjBXIUyZDrSYZ/arcgis/rest/services/';
const CHARTS=window.PilotDeskChartTiles.charts;
let offlinePack=null;
let routeRenderer=null,insertHandle=null,selectedLeg=-1;
let map=null,tile=null,chartResizeTimer=0,routeGroup=null,lastPoints=[],lastLegs=[],plotMode=false,plotCount=1,procedureIndex=[],contextSeq=0,autoTimer=0,routeRevision=0,searchTimer=0,searchRevision=0;const chartCache=new Map(),legWeather=new Map(),weatherPending=new Map(),weatherResults=new Map();
let chartOverview=null,overviewManifest=null,overviewKey=null;
let routeHistory=[],historyIndex=-1,hasFitted=false,routeSequenceHtml=null;
function rememberRoute(){const value=$('#rpRoute').value;if(routeHistory[historyIndex]===value)return;routeHistory=routeHistory.slice(0,historyIndex+1);routeHistory.push(value);if(routeHistory.length>50)routeHistory.shift();historyIndex=routeHistory.length-1;syncHistory()}
function syncHistory(){if($('#rpUndo'))$('#rpUndo').disabled=historyIndex<=0;if($('#rpRedo'))$('#rpRedo').disabled=historyIndex>=routeHistory.length-1}
function renderRouteSequence(){
 const host=$('#rpRouteSequence');if(!host)return;
 const tokens=editableTokens();
 const html=tokens.map((token,index)=>{
  const name=parseManual(token)?.id||token.toUpperCase();
  return `<li><span>${index+1}</span><b>${esc(name)}</b><div><button type="button" data-route-action="earlier" data-route-index="${index}" aria-label="Move ${esc(name)} earlier" ${index===0?'disabled':''}>↑</button><button type="button" data-route-action="later" data-route-index="${index}" aria-label="Move ${esc(name)} later" ${index===tokens.length-1?'disabled':''}>↓</button><button type="button" data-route-action="remove" data-route-index="${index}" aria-label="Remove ${esc(name)}">×</button></div></li>`;
 }).join('');
 if(routeSequenceHtml!==html){host.innerHTML=html;routeSequenceHtml=html;}
}
function initWorkspace(){
 // Step links also reveal their destination when a saved workspace is collapsed.
 document.querySelectorAll('.rp-start-steps a').forEach(link=>link.addEventListener('click',()=>{
  const target=document.getElementById(link.hash.slice(1));
  if(!target)return;
  const editor=$('#rpRouteEditor');
  if(editor?.hidden&&editor.contains(target))$('#rpEditorToggle')?.click();
  const options=target.closest('details');
  if(options)options.open=true;
 }));
 const toggle=$('#rpEditorToggle'),editor=$('#rpRouteEditor'),workspace=$('#rpWorkspace');
 if(toggle&&editor&&workspace){
  const open=!$('#rpRoute').value.trim()||localStorage.getItem('pd-route-editor-open')==='true';
  toggle.setAttribute('aria-expanded',String(open));editor.hidden=!open;workspace.classList.toggle('rp-editor-closed',!open);
  toggle.addEventListener('click',()=>{
   if(toggle.dataset.pdToggling==='true')return;
   const nextOpen=toggle.getAttribute('aria-expanded')!=='true';
   const apply=()=>{
    toggle.setAttribute('aria-expanded',String(nextOpen));
    editor.hidden=!nextOpen;
    workspace.classList.toggle('rp-editor-closed',!nextOpen);
    try{localStorage.setItem('pd-route-editor-open',String(nextOpen))}catch{}
    if(typeof requestAnimationFrame==='function')requestAnimationFrame(()=>map?.invalidateSize({pan:true,animate:false}));
    else map?.invalidateSize({pan:true,animate:false});
    if(nextOpen)$('#rpRoute').focus({preventScroll:true});
   };
   const reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches||window.navigator?.connection?.saveData;
   if(!nextOpen&&!reduced&&typeof editor.animate==='function'){
    toggle.dataset.pdToggling='true';
    let animation;
    try{animation=editor.animate([{opacity:1,transform:'translateX(0)'},{opacity:0,transform:'translateX(-7px)'}],
      {duration:150,easing:'ease-in',fill:'forwards'});}
    catch{delete toggle.dataset.pdToggling;apply();return}
    animation.finished.catch(()=>{}).then(()=>{
      animation.cancel();
      delete toggle.dataset.pdToggling;
      apply();
    });
   }else apply();
  });
 }
 $('#rpRouteSequence')?.addEventListener('click',e=>{
  const button=e.target.closest('[data-route-action]');if(!button)return;
  const tokens=editableTokens(),index=Number(button.dataset.routeIndex),action=button.dataset.routeAction;
  if(!Number.isInteger(index)||index<0||index>=tokens.length)return;
  if(action==='remove')tokens.splice(index,1);
  else if(action==='earlier'||action==='later'){const next=index+(action==='earlier'?-1:1);if(next<0||next>=tokens.length)return;[tokens[index],tokens[next]]=[tokens[next],tokens[index]];}else return;
  editRoute(tokens.join(' '));
  const row=Math.min(action==='remove'?index: index+(action==='earlier'?-1:1),tokens.length-1);
  const control=$('#rpRouteSequence')?.querySelector?.(`[data-route-index="${row}"][data-route-action="${action}"]:not(:disabled)`);
  const fallback=$('#rpRouteSequence')?.querySelector?.(`[data-route-index="${row}"]:not(:disabled)`);
  (control||fallback||$('#rpRoute')).focus({preventScroll:true});
 });
 document.addEventListener('keydown',e=>{if(!(e.ctrlKey||e.metaKey)||e.altKey||e.target?.closest?.('input,textarea,select,[contenteditable="true"]'))return;const key=e.key.toLowerCase();if(key==='z'||key==='y'){e.preventDefault();travelHistory(key==='y'||e.shiftKey?1:-1);}});
 $('#rpRoute').addEventListener('keydown',e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();build();}});
 document.addEventListener('pilotdesk:route-built',renderRouteSequence);
 document.addEventListener('pilotdesk:route-invalidated',renderRouteSequence);
 renderRouteSequence();
 if(map&&window.ResizeObserver){let frame=0;const observer=new ResizeObserver(()=>{if(frame)return;if(window.requestAnimationFrame)frame=window.requestAnimationFrame(()=>{frame=0;map.invalidateSize({pan:true,animate:false});});else map.invalidateSize({pan:true,animate:false});});observer.observe($('#rpMap'));}
}
function editRoute(value){rememberRoute();$('#rpRoute').value=value;rememberRoute();saveDraft();invalidateRoute();scheduleAutoBuild(0)}
function travelHistory(direction){const next=historyIndex+direction;if(next<0||next>=routeHistory.length)return;historyIndex=next;$('#rpRoute').value=routeHistory[next];syncHistory();saveDraft();invalidateRoute();scheduleAutoBuild(0)}
function editableTokens(){const raw=$('#rpRoute').value.split(/\s+/).filter(Boolean);return lastPoints.length&&(raw.length!==lastPoints.length||raw.some(t=>/^(DCT|[VJTQ]\d{1,4})$/i.test(t)))?window.PilotDeskRouteNavigation.tokens(lastPoints):raw}
function manualPointToken(ll,tokens=editableTokens()){
 const names=new Set(tokens.map(t=>(parseManual(t)?.id||t).toUpperCase()));
 let name;do{name='PT'+String(plotCount++).padStart(2,'0')}while(names.has(name));
 return `${name},${ll.lat.toFixed(5)},${ll.lng.toFixed(5)}`;
}
function insertPoint(index,ll){const tokens=editableTokens();if(!Number.isInteger(index)||index<0||index>tokens.length)return;if(tokens.length>=300)return msg('Keep a route to 300 plotted points or fewer.');const token=manualPointToken(ll,tokens);tokens.splice(index,0,token);editRoute(tokens.join(' '));msg(`${parseManual(token).id} added from chart. Recalculating route…`)}
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(n,d=1)=>Number.isFinite(n)?n.toFixed(d):'—';
const msg=t=>{$('#rpStatus').textContent=t};
const loadPack=()=>{try{const items=JSON.parse(localStorage.getItem(PROC_KEY)||'[]');return Array.isArray(items)?items:[]}catch{return[]}},savePack=v=>localStorage.setItem(PROC_KEY,JSON.stringify(v.slice(0,80)));
function parseManual(s){const m=String(s).trim().match(/^([^,]+),\s*(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)$/);if(!m)return null;const lat=Number(m[2]),lon=Number(m[3]);if(lat<-90||lat>90||lon<-180||lon>180)return null;return{id:m[1].trim().toUpperCase(),lat,lon,source:'manual'}}
async function jsonFetch(url,timeout=9000){const c=new AbortController(),timer=setTimeout(()=>c.abort(),timeout);try{const r=await fetch(url,{cache:'no-store',signal:c.signal});return await window.PilotDeskRouteNavigation.readJsonResponse(r,'Aviation data')}finally{clearTimeout(timer)}}
async function resolveToken(t){const manual=parseManual(t);if(manual)return manual;const id=t.trim().toUpperCase();if(id==='DCT')throw new Error('DCT separators are not expanded. Enter each waypoint in order.');if(/^[VJTQ]\d{1,4}$/.test(id))throw new Error(`Airway ${id} is not expanded. Enter its fixes explicitly.`);return(await jsonFetch('/api/navdata?ident='+encodeURIComponent(id),17500)).point}
function endpointWx(id,force=false){if(force)weatherResults.delete(id);if(!/^[A-Z0-9]{3,4}$/.test(id))return Promise.resolve(null);const cached=weatherResults.get(id);if(cached&&Date.now()-cached.at<60000)return Promise.resolve(cached.value);if(weatherPending.has(id))return weatherPending.get(id);const request=jsonFetch('/api/weather?station='+encodeURIComponent(id),9000).then(value=>{weatherResults.set(id,{value,at:Date.now()});return value}).catch(e=>({station:id,error:e.message})).finally(()=>weatherPending.delete(id));weatherPending.set(id,request);return request}
const endpointProcedures=id=>/^[A-Z0-9]{3,4}$/.test(id)?jsonFetch('/api/procedures?ident='+encodeURIComponent(id),15000).catch(e=>({station:id,error:e.message})):Promise.resolve(null);
const tileUrl=service=>`${FAA_ROOT}${service}/MapServer/tile/{z}/{y}/{x}`;
function setMapStatus(text,state=''){const el=$('#rpMapStatus');if(el){el.textContent=text;el.dataset.state=state}}
function opacity(){const n=Number(localStorage.getItem('pd-route-chart-opacity')||1);return Number.isFinite(n)?Math.min(1,Math.max(.25,n)):1}
function chartOptions(key){const size=map.getSize(),connection=navigator.connection||navigator.mozConnection||navigator.webkitConnection;const options=window.PilotDeskChartTiles.options(CHARTS[key],{width:size.x,height:size.y,pixelRatio:window.devicePixelRatio,memory:navigator.deviceMemory,connection});if(!navigator.onLine&&offlinePack?.chart===key)options.maxNativeZoom=Math.max(options.minNativeZoom,Math.min(options.maxNativeZoom,offlinePack.maxZoom-options.zoomOffset));return options}
function chartStatus(key,errors=0){if(!map||!tile)return;const c=CHARTS[key];if(map.getZoom()<tile.options.minZoom)return syncOverview();if(errors)return setMapStatus(c.label+': some FAA tiles unavailable; move or zoom to retry');if(!navigator.onLine)return setMapStatus(c.label+' · offline downloaded tiles only','offline');setMapStatus('FAA '+c.label+' chart imagery'+(map.getZoom()>=tile.options.maxNativeZoom?' · full source detail':''),'live')}
function chartLayer(key){
 const options=chartOptions(key),cacheKey=key+':'+options.tileSize+':'+options.maxNativeZoom;if(chartCache.has(cacheKey))return chartCache.get(cacheKey);
 const c=CHARTS[key],layer=L.tileLayer(tileUrl(c.service),{...options,attribution:'&copy; Federal Aviation Administration, Aeronautical Information Services',opacity:opacity(),zIndex:200});
 let errors=0;
 layer.on('loading',()=>{errors=0;if(tile===layer)setMapStatus('Loading FAA '+c.label+'…')});
 layer.on('load',()=>{if(tile===layer)chartStatus(key,errors)});
 layer.on('tileerror',()=>{errors++;if(tile===layer)chartStatus(key,errors)});
 chartCache.set(cacheKey,layer);return layer;
}
function syncOverview(){
 if(!map||!tile)return;
 // A geographic background remains below charts, including gaps in FAA coverage.

 const key=localStorage.getItem('pd-route-chart-layer')||'sectional';
 const info=overviewManifest?.[key==='terminal'?'sectional':key];
 if(!info&&chartOverview){map.removeLayer(chartOverview);chartOverview=null;overviewKey=null;const note=$('#rpOverviewSource');if(note)note.textContent='';}
 if(info&&overviewKey!==key){
  const previous=chartOverview;
  overviewKey=key;
  chartOverview=L.imageOverlay(info.url,info.bounds,{pane:'pdChartOverviewPane',interactive:false,opacity:1,alt:'FAA chart overview, generated '+info.generatedAt.slice(0,10)}).addTo(map);
  const pending=chartOverview;
  pending.once('load',()=>{if(previous)map.removeLayer(previous)});
  pending.once('error',()=>{if(chartOverview!==pending)return;map.removeLayer(pending);chartOverview=previous||null;overviewKey=null;setMapStatus('Chart overview unavailable')});
  const note=$('#rpOverviewSource');if(note)note.textContent=' CONUS overview captured '+info.generatedAt.slice(0,10)+'. '+(info.sourceUpdated||'');
 }
 if(map.getZoom()<tile.options.minZoom)setMapStatus((info?'FAA '+CHARTS[key].label+' overview · generated '+info.generatedAt.slice(0,10):'Chart unavailable at this zoom')+' · zoom in for chart detail');
}
async function loadChartOverview(){
 try{const response=await fetch('/assets/chart-overviews/manifest.json',{cache:'no-cache'});if(!response.ok)return;overviewManifest=await response.json();syncOverview();}catch{}
}
function changeChart(key){
 if(!map||!CHARTS[key])return;const next=chartLayer(key);if(tile===next)return;
 if(tile)map.removeLayer(tile);tile=next;tile.setOpacity(opacity());
 localStorage.setItem('pd-route-chart-layer',key);tile.addTo(map);syncOverview();
 if(map.getZoom()>=tile.options.minZoom){if(tile.isLoading())setMapStatus('Loading FAA '+CHARTS[key].label+'…');else chartStatus(key)}
 const selector=$('#rpChartLayer');if(selector)selector.value=key;document.dispatchEvent(new CustomEvent('pilotdesk:chart-changed',{detail:{chart:key}}));
}
function enhanceToolbar(){const bar=$('.rp-map-toolbar');if(!bar||$('#rpFullscreen'))return;const full=document.createElement('button');full.className='utility-btn';full.id='rpFullscreen';full.type='button';full.textContent='Focus chart';bar.insertBefore(full,$('#rpMapStatus'));full.addEventListener('click',toggleFullscreen)}
function toggleFullscreen(){const card=$('.rp-map-card');if(!card)return;const on=card.classList.toggle('is-fullscreen');$('#rpFullscreen').textContent=on?'Exit chart focus':'Focus chart';document.body.classList.toggle('rp-map-focus',on);setTimeout(()=>map?.invalidateSize(),60)}
function initMap(){const initialView=window.PilotDeskMapView?.read(location.hash,localStorage);if(window.PilotDeskMapView?.parse(location.hash))hasFitted=true;window.PilotDeskRoutePlanner={getMap:()=>map,isPlotting:()=>plotMode,getRouteGroup:()=>routeGroup,getPoints:()=>lastPoints.slice(),getLegs:()=>lastLegs.slice(),getChart:()=>localStorage.getItem('pd-route-chart-layer')||'sectional',setChart:changeChart,setOfflinePack:value=>{offlinePack=value;changeChart(value.chart)},setChartOpacity:value=>{const o=Math.min(1,Math.max(.25,Number(value)||.92));localStorage.setItem('pd-route-chart-opacity',String(o));tile?.setOpacity(o)},fitRoute,rebuild:build,invalidate:invalidateRoute,highlightLeg,getWeather:endpointWx,insertPoint,setRoute:editRoute,refreshPack:renderPack,isPracticeRoute,isPracticeSession};if(!window.L){setMapStatus('FAA chart viewer failed to load; route calculations are still available.');return}map=L.map('rpMap',{zoomControl:true,attributionControl:true,minZoom:3,maxZoom:14,preferCanvas:true,zoomAnimation:true,fadeAnimation:true}).setView(initialView?[initialView.lat,initialView.lon]:[39,-98],initialView?.zoom??4);map.on('zoomend',syncOverview);map.on('resize',()=>{clearTimeout(chartResizeTimer);chartResizeTimer=setTimeout(()=>changeChart(localStorage.getItem('pd-route-chart-layer')||'sectional'),200)});const overviewPane=map.createPane('pdChartOverviewPane');overviewPane.style.zIndex='190';overviewPane.style.pointerEvents='none';void loadChartOverview();const routePane=map.createPane('pdRoutePane');routePane.style.zIndex='470';routeRenderer=L.svg({pane:'pdRoutePane'});routeGroup=L.layerGroup().addTo(map);const initial=initialView?.chart||localStorage.getItem('pd-route-chart-layer');changeChart(initial&&CHARTS[initial]?initial:'sectional');map.on('click',e=>{if(plotMode){const tokens=editableTokens();insertPoint(tokens.length,e.latlng);return}if(map.getZoom()>=8&&document.getElementById('rpMeasure')?.getAttribute('aria-pressed')!=='true')import('./airport-panel.mjs').then(m=>m.selectAirportAt(map,e.latlng)).catch(()=>setMapStatus('Airport lookup unavailable. Try again.'))});document.addEventListener('click',event=>{const button=event.target.closest('[data-airport-info]');if(button){map.closePopup();import('./airport-panel.mjs').then(m=>m.openAirport(button.dataset.airportInfo)).catch(()=>setMapStatus('Airport lookup unavailable. Try again.'))}});enhanceToolbar();import("./airport-symbols.mjs").then(m=>m.airportOverlay(map,L).start()).catch(()=>setMapStatus("Airport symbols unavailable; chart and route remain available."));document.dispatchEvent(new CustomEvent('pilotdesk:map-ready',{detail:{map}}))}
function greatCircleSamples(a,b,steps=28){const toR=d=>d*Math.PI/180,toD=r=>r*180/Math.PI,p1=toR(a.lat),l1=toR(a.lon),p2=toR(b.lat),l2=toR(b.lon),d=2*Math.asin(Math.sqrt(Math.sin((p2-p1)/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin((l2-l1)/2)**2));if(d<1e-9)return[[a.lat,a.lon],[b.lat,b.lon]];const out=[];for(let i=0;i<=steps;i++){const f=i/steps,A=Math.sin((1-f)*d)/Math.sin(d),B=Math.sin(f*d)/Math.sin(d),x=A*Math.cos(p1)*Math.cos(l1)+B*Math.cos(p2)*Math.cos(l2),y=A*Math.cos(p1)*Math.sin(l1)+B*Math.cos(p2)*Math.sin(l2),z=A*Math.sin(p1)+B*Math.sin(p2),p=Math.atan2(z,Math.sqrt(x*x+y*y)),l=Math.atan2(y,x);out.push([toD(p),toD(l)])}return out}
function rewriteDraggedPoint(i,p,ll){const tokens=editableTokens();if(!tokens[i])return;
 const manual=p.source==='manual',token=manual?`${p.id},${ll.lat.toFixed(5)},${ll.lng.toFixed(5)}`:manualPointToken(ll,tokens);
 tokens[i]=token;editRoute(tokens.join(' '));msg(`${manual?p.id:p.id+' replaced by '+parseManual(token).id} at a manual coordinate. Rebuilding route…`);
}
function showInsertHandle(i){
 if(insertHandle){routeGroup?.removeLayer(insertHandle);insertHandle=null;}
 if(!map||!lastLegs[i])return;
 const samples=greatCircleSamples(lastPoints[i],lastPoints[i+1]),middle=samples[Math.floor(samples.length/2)];
 const icon=L.divIcon({className:'rp-insert-handle',html:'<span aria-hidden="true">+</span>',iconSize:[44,44],iconAnchor:[22,22]});
 insertHandle=L.marker(middle,{draggable:true,icon,pane:'pdRoutePane',title:`Drag to add a waypoint between ${lastPoints[i].id} and ${lastPoints[i+1].id}`}).addTo(routeGroup);
 insertHandle.bindTooltip('Drag to add a waypoint',{direction:'top',className:'rp-point-label',offset:[0,-16]});
 insertHandle.on('dragend',e=>insertPoint(i+1,e.target.getLatLng()));
 insertHandle.on('click',()=>msg('Drag the + handle to add a manual waypoint. Use Insert a stop for an airport or fix.'));
}
function drawMap(pts,legs){if(!map||!routeGroup)return;routeGroup.clearLayers();insertHandle=null;selectedLeg=-1;legs.forEach((leg,i)=>{const line=L.polyline(greatCircleSamples(pts[i],pts[i+1]),{color:'#c65cff',weight:4,opacity:.96,lineCap:'round',className:'pd-route-leg-vector',pane:'pdRoutePane',renderer:routeRenderer}).addTo(routeGroup);line._pdLegIndex=i;import('./route-leg-drag.mjs').then(({enableLegDrag})=>{if(routeGroup.hasLayer(line))enableLegDrag(line,map,L,ll=>insertPoint(i+1,ll),[[pts[i].lat,pts[i].lon],[pts[i+1].lat,pts[i+1].lon]])}).catch(()=>{});line.bindTooltip(`${esc(leg.from)} → ${esc(leg.to)} · ${fmt(leg.distance,1)} NM`,{sticky:true,className:'rp-leg-label'});line.bindPopup(`<div class="rp-route-popup"><b>${esc(leg.from)} → ${esc(leg.to)}</b><br>${fmt(leg.distance,1)} NM · ${fmt(leg.gs,0)} kt GS · ${fmt(leg.hours*60,0)} min<br>TC ${fmt(leg.course,0)}° · WCA ${fmt(leg.wca,1)}° · MH ${fmt(leg.mag,0)}°</div>`);line.on('click',()=>highlightLeg(i));line.on('contextmenu',e=>{L.DomEvent.stopPropagation(e.originalEvent);insertPoint(i+1,e.latlng)})});pts.forEach((p,i)=>{const icon=L.divIcon({className:'rp-waypoint-icon',html:'<svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true"><path d="M16 2v7m0 14v7M2 16h7m14 0h7" stroke="#08080a" stroke-width="6"/><circle cx="16" cy="16" r="9" fill="#e849ed" stroke="#08080a" stroke-width="3"/><path d="M16 2v5m0 18v5M2 16h5m18 0h5" stroke="#e849ed" stroke-width="2"/><circle cx="16" cy="16" r="4" fill="#08080a"/></svg>',iconSize:[32,32],iconAnchor:[16,16]});const m=L.marker([p.lat,p.lon],{draggable:true,icon,pane:'pdRoutePane',title:`Drag ${p.id} to reroute`}).addTo(routeGroup);m.bindTooltip(esc(p.id),{permanent:true,direction:'top',className:'rp-point-label',offset:[0,-16]});m.bindPopup(`<div class="rp-route-popup"><b>${esc(p.id)}</b><br>${Number(p.lat).toFixed(5)}, ${Number(p.lon).toFixed(5)}<br><span class="rp-mini">${esc(p.source||'resolved waypoint')} · drag to reroute</span></div>`);m.on('dragstart',()=>{if(insertHandle){routeGroup.removeLayer(insertHandle);insertHandle=null;}});m.on('dragend',e=>rewriteDraggedPoint(i,p,e.target.getLatLng()))});if(!hasFitted){fitRoute({animate:false});hasFitted=true}}
function fitRoute(options={}){if(!map||!lastPoints.length)return;map.fitBounds(L.latLngBounds(lastPoints.map(p=>[p.lat,p.lon])).pad(.14),{padding:[24,24],maxZoom:10,animate:options.animate!==false})}
function updateLiveSummary(built,routeText){const r=$('#rpSummaryRoute'),d=$('#rpSummaryDistance'),e=$('#rpSummaryEte'),f=$('#rpSummaryFuel'),leg=$('#rpSummaryLeg');if(!r||!d||!e||!f)return;if(!built){r.textContent=(routeText||'').trim().replace(/\s+/g,' → ')||'Not built';d.textContent='— NM';e.textContent='—';f.textContent='— gal';if(leg)leg.textContent=(routeText||'').trim().split(/\s+/).filter(Boolean).length>=2?'Route not built yet.':'Enter at least two waypoints.';return}r.textContent=lastPoints.map(p=>p.id).join(' → ');d.textContent=fmt(built.totalDistance,1)+' NM';e.textContent=fmt(built.totalHours*60,0)+' min';f.textContent=fmt(built.totalFuel,1)+' gal';if(leg)leg.textContent='Calculated from the current route and inputs.'}
function updateSelectedLeg(i){const leg=$('#rpSummaryLeg'),x=lastLegs[i];if(!leg||!x)return;leg.textContent=`${x.from} → ${x.to} · ${fmt(x.distance,1)} NM · ${fmt(x.gs,0)} kt GS · ${fmt(x.hours*60,0)} min · ${fmt(x.legFuel,1)} gal`}
function renderSavedRoutes(){const host=$('#rpSavedRoutes');if(!host)return;const all=window.PilotDeskFlights?.list?.()||[];if(!all.length){host.innerHTML='<div class="pd-empty">No saved routes yet. Save this route once, then reuse it here.</div>';return}host.innerHTML=all.slice(0,5).map(f=>`<div class="rp-saved-route"><div><b>${esc(f.name||'Saved flight')}</b><small>${esc(f.route||'Route not set')}</small></div><div><a href="/route-planner.html?flight=${encodeURIComponent(f.id)}">Open</a><button type="button" data-rp-duplicate="${esc(f.id)}">Duplicate & edit</button></div></div>`).join('')}
function duplicateSavedRoute(id){const store=window.PilotDeskFlights,f=store?.get?.(id);if(!f)return;const copy={...f,id:crypto.randomUUID(),name:(f.name||'Flight')+' copy',lastReviewedAt:null,createdAt:Date.now(),updatedAt:Date.now()};store.upsert(copy);localStorage.setItem('pd-active-flight',copy.id);location.assign('/route-planner.html?flight='+encodeURIComponent(copy.id))}
async function loadLegWeather(pts,seq){const stations=[...new Set(pts.map(p=>p.id).filter(id=>/^[A-Z0-9]{3,4}$/.test(id)))].slice(0,10);const weather=await Promise.all(stations.map(async id=>[id,await endpointWx(id)]));if(seq!==contextSeq)return;legWeather.clear();for(const [id,wx] of weather)if(wx?.metar)legWeather.set(id,wx);renderNavlog(lastLegs)}
function renderWaypointResults(rows,message){const host=$('#rpWaypointResults');if(!host)return;if(!rows.length){host.innerHTML='<p>'+esc(message||'No matching waypoint with coordinates found.')+'</p>';return}host.innerHTML=rows.map(p=>'<button type="button" data-rp-add="'+esc(p.token||p.id)+'"><b>'+esc(p.id)+'</b><span>'+esc(p.name||p.id)+'</span><small>'+esc(p.type)+' · '+fmt(p.lat,3)+', '+fmt(p.lon,3)+'</small></button>').join('')+(message?'<p>'+esc(message)+'</p>':'')}
async function searchWaypoints(){const q=$('#rpWaypointSearch').value.trim(),revision=++searchRevision;if(q.length<2)return renderWaypointResults([],'Enter at least two characters.');renderWaypointResults([],'Searching aviation data…');const airportRequest=jsonFetch('/api/airport-search?q='+encodeURIComponent(q),9000).catch(e=>({results:[],error:e.message}));const navRequest=/^[A-Z0-9]{2,7}$/i.test(q)?jsonFetch('/api/navdata?ident='+encodeURIComponent(q)+'&search=1',17500).catch(e=>({error:e.message})):Promise.resolve(null);const airportData=await airportRequest;if(revision!==searchRevision)return;const stations=(airportData.results||[]).filter(p=>!p.synthetic&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)).map(p=>({id:p.id,name:p.name,type:[p.state,p.country].filter(Boolean).join(', ')||'AWC station',lat:p.lat,lon:p.lon}));renderWaypointResults(stations.slice(0,12),stations.length?'':'Checking navigation identifiers…');const navData=await navRequest;if(revision!==searchRevision)return;const rows=[],seen=new Set();const add=p=>{if(!p?.id||!Number.isFinite(p.lat)||!Number.isFinite(p.lon))return;const key=p.id+':'+p.lat.toFixed(4)+':'+p.lon.toFixed(4);if(seen.has(key))return;seen.add(key);rows.push(p)};const navType=p=>({airport:'Airport',navaid:'NAVAID',fix:'Fix',feature:'Navigation feature','faa-navaid':'FAA NAVAID','faa-fix':'FAA fix'})[p.source]||'Navigation feature';const navMeta=p=>[navType(p),p.location,p.status].filter(Boolean).join(' · ');if(navData?.point){const p=navData.point;add({id:p.id,name:p.name,type:navMeta(p),lat:p.lat,lon:p.lon})}for(const p of navData?.matches||[])add({id:p.id,name:p.name,type:navMeta(p),lat:p.lat,lon:p.lon,token:`${p.id},${p.lat.toFixed(5)},${p.lon.toFixed(5)}`});for(const p of airportData.results||[])if(!p.synthetic)add({id:p.id,name:p.name,type:[p.state,p.country].filter(Boolean).join(', ')||'AWC station',lat:p.lat,lon:p.lon});renderWaypointResults(rows.slice(0,12),navData?.error?'Navigation lookup unavailable: '+navData.error:airportData.error?'Station search unavailable. Try an exact airport, VOR, or fix identifier.':rows.length?'':'No matching waypoint with coordinates found.')}
function initWaypointSearch(){const input=$('#rpWaypointSearch'),results=$('#rpWaypointResults');if(!input||!results)return;input.addEventListener('input',()=>{clearTimeout(searchTimer);searchRevision++;const q=input.value.trim();if(q.length<2){renderWaypointResults([],'Enter at least two characters.');return}renderWaypointResults([],'Searching aviation data…');searchTimer=setTimeout(searchWaypoints,300)});results.addEventListener('click',e=>{const b=e.target.closest('[data-rp-add]');if(!b)return;searchRevision++;clearTimeout(searchTimer);const box=$('#rpRoute'),id=b.dataset.rpAdd;editRoute((box.value.trim()?box.value.trim()+' ':'')+id);input.value='';renderWaypointResults([],'Waypoint added. Search for another.');box.focus()})}
function scheduleAutoBuild(delay=650){clearTimeout(autoTimer);autoTimer=setTimeout(()=>{const raw=$('#rpRoute')?.value.split(/\s+/).filter(Boolean)||[];if(raw.length<2)return;if($('#rpBuild')?.disabled){scheduleAutoBuild(250);return}void build()},delay)}
function invalidateRoute(preserveMap=false){weatherResults.clear();msg('Route changed. Build navlog to update results.');routeRevision++;contextSeq++;procedureIndex=[];window.pdNavlogResult=null;lastPoints=[];lastLegs=[];legWeather.clear();updateLiveSummary(null,$('#rpRoute').value);selectedLeg=-1;if(!preserveMap){routeGroup?.clearLayers();insertHandle=null;}$('#rpNavlog').innerHTML='<p>No route built yet.</p>';$('#rpWeather').innerHTML='<small>Build a route to load departure/destination METAR context.</small>';$('#rpProcedures').innerHTML='<div class="pd-empty">Build a route to load FAA procedures for the endpoints.</div>';renderRouteSequence();document.dispatchEvent(new CustomEvent('pilotdesk:route-invalidated'))}
function highlightLeg(i){if(!routeGroup||!lastLegs[i])return;selectedLeg=i;updateSelectedLeg(i);showInsertHandle(i);routeGroup.eachLayer(l=>{if(l instanceof L.Polyline&&!l._radius)l.setStyle({color:l._pdLegIndex===i?'#e6b0ff':'#c65cff',weight:l._pdLegIndex===i?6:4,opacity:l._pdLegIndex===i?1:.82})});document.querySelectorAll('.rp-leg-row').forEach((r,j)=>r.dataset.active=String(j===i));document.dispatchEvent(new CustomEvent('pilotdesk:leg-selected',{detail:{index:i,leg:lastLegs[i]}}))}
function renderNavlog(legs){const wx=id=>{const j=legWeather.get(id),m=j?.metar;if(!m)return'';const cat=esc(m.fltCat||'—'),wind=m.wdir==='VRB'?'VRB':m.wdir!=null?String(m.wdir).padStart(3,'0')+'°':'—';return `<span class="rp-leg-wx" data-cat="${cat}" title="Compact airport weather only — open Weather for the full report"><b>${cat}</b><span>${esc(wind)} ${esc(m.wspd??'—')}kt</span></span>`};
// Label the result from the waypoints, not the URL, so saved flights retain the warning.
const training=legs.some(({from,to})=>isPracticeRoute(from)||isPracticeRoute(to));
const label=training?'<p class="notice" data-rp-practice-label><strong>Contains fictional practice waypoints.</strong> Not for flight planning.</p>':'';
$('#rpNavlog').innerHTML=`${label}<div class="rp-table-wrap"><table><thead><tr><th>Leg / WX</th><th>TC</th><th>WCA</th><th>TH</th><th>MH</th><th>TAS (kt)</th><th>Wind (°T / kt)</th><th>Burn (gal/hr)</th><th>GS</th><th>NM</th><th>ETE</th><th>Fuel</th><th>Cum NM</th><th>Cum fuel</th></tr></thead><tbody>${legs.map((x,i)=>`<tr class="rp-leg-row" data-leg="${i}" data-active="${i===selectedLeg}" tabindex="0"><td><span class="rp-leg-name">${esc(x.from)} → ${esc(x.to)}</span><span class="rp-leg-weather">${wx(x.from)}${wx(x.to)}</span></td><td>${fmt(x.course,0)}°</td><td>${fmt(x.wca,1)}°</td><td>${fmt(x.heading,0)}°</td><td>${fmt(x.mag,0)}°</td><td>${fmt(x.tas,0)}</td><td>${fmt(x.windFrom,0)}° / ${fmt(x.windSpeed,0)}</td><td>${fmt(x.burn,1)}</td><td>${fmt(x.gs,0)}</td><td>${fmt(x.distance,1)}</td><td>${fmt(x.hours*60,0)}m</td><td>${fmt(x.legFuel,1)}</td><td>${fmt(x.cumDist,1)}</td><td>${fmt(x.cumFuel,1)}</td></tr>`).join('')}</tbody></table></div>`;document.querySelectorAll('.rp-leg-row').forEach(r=>{r.addEventListener('click',()=>highlightLeg(Number(r.dataset.leg)));r.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();highlightLeg(Number(r.dataset.leg))}})})}
function renderWx(a,b){const when=x=>{const raw=x?.metar?.obsTime;const n=Number(raw),d=Number.isFinite(n)&&raw!=null?new Date(n<1e11?n*1000:n):raw?new Date(raw):null;if(d&&Number.isFinite(d.getTime()))return 'Observed '+d.toISOString().slice(0,16).replace('T',' ')+' UTC';const fetched=x?.fetchedAt?new Date(x.fetchedAt):null;return fetched&&Number.isFinite(fetched.getTime())?'Retrieved '+fetched.toISOString().slice(0,16).replace('T',' ')+' UTC · observation time unavailable':'Observation time unavailable'};const one=x=>x?.metar?`<div><b>${esc(x.resolvedStation||x.station)}</b><div data-pd-metar="${esc(JSON.stringify(x.metar))}"></div><small>${esc(x.metar.rawOb||'METAR available')}</small><small>${esc(when(x))}</small></div>`:`<div><small>${esc(x?.error||'No endpoint METAR returned.')}</small></div>`;$('#rpWeather').innerHTML=one(a)+one(b)}
const procType=t=>({APD:'Airport diagram',IAP:'Approach',DP:'Departure',ODP:'Obstacle departure',STAR:'Arrival',MIN:'Minimums'})[t]||t||'Other';
// Server-supplied FAA edition bounds are mandatory for active links and new attachments.
const procedureEditionMessage='Current FAA procedure edition unavailable. Rebuild the navlog to refresh procedures, or open the FAA procedure library.';
function procedureEdition(data){
 const from=data?.effectiveFrom,until=data?.effectiveUntil;
 if(!/^\d{4}$/.test(String(data?.cycle||''))||typeof from!=='string'||typeof until!=='string')return null;
 const start=Date.parse(from),end=Date.parse(until);
 if(!Number.isFinite(start)||!Number.isFinite(end)||new Date(start).toISOString()!==from||new Date(end).toISOString()!==until||end-start!==28*86400000)return null;
 return{start,end};
}
function currentProcedure(data,now=Date.now()){
 const edition=procedureEdition(data);
 return !!edition&&now>=edition.start&&now<edition.end;
}
function renderPack(){
 const e=$('#rpRoutePack');if(!e)return;
 const practice=isPracticeRoute($('#rpRoute')?.value),clear=$('#rpClearPack');
 if(clear)clear.disabled=practice;
 if(practice){e.textContent='No procedure attachments for fictional practice. Your earlier route pack is unchanged.';return}
 const arr=loadPack(),now=Date.now();
 e.innerHTML=arr.length?arr.map((p,i)=>{
  const current=currentProcedure(p,now);
  const link=current?`<a href="${esc(p.viewUrl||p.pdfUrl)}" target="_blank" rel="noopener" data-pack-open="${i}">FAA PDF</a>`:`<a href="/procedures.html?ident=${encodeURIComponent(p.station||'')}&plate=${encodeURIComponent(p.pdfName||'')}">Find current plate</a>`;
  return `<div class="pd-route-pack-item" data-pack-current="${current}"><div><b>${esc(p.station)} · ${esc(p.name)}</b><small>${esc(procType(p.type))}${p.cycle?` · cycle ${esc(p.cycle)}`:''}${current?'':' · Saved reference; current edition not verified'}</small></div><div class="pd-proc-actions">${link}<button type="button" data-pack-remove="${i}">Remove</button></div></div>`;
 }).join(''):'<div class="pd-empty">No procedures attached.</div>';
}
function expireProcedureGroup(group){
 if(!group||!group.hasAttribute('data-procedure-group'))return;
 for(const button of group.querySelectorAll('[data-proc-attach]'))procedureIndex[Number(button.dataset.procAttach)]=null;
 group.removeAttribute('data-procedure-group');
 group.querySelector('.pd-proc-list').innerHTML='<div class="pd-empty" role="status">'+esc(procedureEditionMessage)+'</div>';
}
function checkProcedureEditions(){
 const now=Date.now();
 for(const group of document.querySelectorAll('#rpProcedures [data-procedure-group]')){
  if(now<Number(group.dataset.editionStart)||now>=Number(group.dataset.editionEnd))expireProcedureGroup(group);
 }
 if(isPracticeRoute($('#rpRoute')?.value))return;
 const items=loadPack(),rows=[...document.querySelectorAll('#rpRoutePack [data-pack-current]')];
 if(rows.length!==items.length||rows.some((row,i)=>row.dataset.packCurrent!==String(currentProcedure(items[i],now))))renderPack();
}
function attachProcedure(p){
 if(isPracticeRoute($('#rpRoute')?.value))return;
 if(!currentProcedure(p)){checkProcedureEditions();return}
 const arr=loadPack();if(arr.some(x=>x.pdfUrl===p.pdfUrl))return msg('That FAA procedure is already attached.');
 arr.unshift({...p,attachedAt:Date.now()});savePack(arr);renderPack();msg(`${p.name} attached to the local route pack.`);
}
function renderProcedures(a,b){
 procedureIndex=[];const host=$('#rpProcedures'),blocks=[];
 for(const data of [a,b]){
  if(!data)continue;
  const edition=procedureEdition(data);
  if(data.error||!edition||!currentProcedure(data)||!Array.isArray(data.procedures)){
   blocks.push(`<section class="pd-proc-group"><header><h3>${esc(data.station||'Endpoint')}</h3></header><div class="pd-empty">${esc(data.error||procedureEditionMessage)}</div></section>`);continue;
  }
  const items=data.procedures.filter(p=>['APD','DP','ODP','STAR','IAP','MIN'].includes(p.type));
  const indexed=items.slice(0,50).map(p=>{
   const i=procedureIndex.push({...p,station:data.station,cycle:data.cycle,effective:data.effective,effectiveFrom:data.effectiveFrom,effectiveUntil:data.effectiveUntil})-1;
   return{...p,i};
  });
  blocks.push(`<section class="pd-proc-group" data-procedure-group data-edition-start="${edition.start}" data-edition-end="${edition.end}"><header><h3>${esc(data.station)} · cycle ${esc(data.cycle)}</h3><span class="pd-source-chip">FAA d-TPP</span></header><div class="pd-proc-list">${indexed.length?indexed.map(p=>`<div class="pd-proc-row"><span class="pd-proc-type">${esc(p.type)}</span><span class="pd-proc-name">${esc(p.name)}</span><span class="pd-proc-actions"><a data-proc-preview="${p.i}" href="/procedures.html?ident=${encodeURIComponent(data.station)}&plate=${encodeURIComponent(p.pdfName||'')}">Preview</a><button type="button" data-proc-attach="${p.i}">Attach</button></span></div>`).join(''):`<div class="pd-empty">No matching terminal procedures returned.</div>`}</div></section>`);
 }
 host.innerHTML=blocks.join('')||'<div class="pd-empty">No endpoint procedures available.</div>';
 checkProcedureEditions();
}
function handleProcedureAction(e){
 const preview=e.target.closest('[data-proc-preview]'),button=e.target.closest('[data-proc-attach]'),control=preview||button;
 if(!control)return;
 const p=procedureIndex[Number(control.dataset.procPreview??control.dataset.procAttach)];
 if(!currentProcedure(p)){e.preventDefault();expireProcedureGroup(control.closest('[data-procedure-group]'));return}
 if(button&&e.type==='click')attachProcedure(p);
}
async function loadContext(pts,seq){$('#rpWeather').innerHTML='<small>Loading endpoint weather…</small>';$('#rpProcedures').innerHTML='<div class="pd-empty">Loading FAA terminal procedures…</div>';const [dep,dst,depProc,dstProc]=await Promise.all([endpointWx(pts[0].id),endpointWx(pts.at(-1).id),endpointProcedures(pts[0].id),endpointProcedures(pts.at(-1).id)]);if(seq!==contextSeq)return;renderWx(dep,dst);renderProcedures(depProc,dstProc)}
function readPlanningInputs(){return N.parsePlannerInputs({tas:$('#rpTas').value,burn:$('#rpBurn').value,windDir:$('#rpWindDir').value,windSpeed:$('#rpWindSpeed').value,variation:$('#rpVariation').value})}
function showPlanningInputIssue(issues){invalidateRoute();msg('Enter valid planning values: '+issues.join(', ')+'. Enter zero where appropriate.')}
async function build(){const raw=$('#rpRoute').value.split(/\s+/).filter(Boolean);if(raw.length<2)return msg('Enter at least two waypoints. Use identifiers or manual Name,lat,lon entries.');if(raw.length>300)return msg('Keep a route to 300 plotted points or fewer.');const btn=$('#rpBuild');if(btn.disabled){scheduleAutoBuild(250);return}if(N?.parsePlannerInputs){const {issues}=readPlanningInputs();if(issues.length){showPlanningInputIssue(issues);return}}invalidateRoute();const revision=routeRevision;let routeReady=false;btn.disabled=true;btn.textContent='Resolving route…';msg('Resolving route. Results will appear after the current waypoints are resolved.');try{if(!N)throw new Error('Navlog calculation engine did not load.');const pts=await window.PilotDeskRouteNavigation.resolve(raw,resolveToken);if(revision!==routeRevision)return;const {values,issues}=readPlanningInputs();if(issues.length){showPlanningInputIssue(issues);return}const {tas,burn,windDir:wd,windSpeed:ws,variation}=values;const built=N.plannedBuild(pts,{tas,burn,windFrom:wd,windSpeed:ws,variation},window.PilotDeskRoutePerformance?.getSettings()||{}),{legs,totalHours:time,totalFuel:fuel,totalDistance:dist}=built;lastPoints=pts;lastLegs=legs;window.pdNavlogResult=built;renderNavlog(legs);updateLiveSummary(built,$('#rpRoute').value);document.dispatchEvent(new CustomEvent('pilotdesk:route-built',{detail:built}));drawMap(pts,legs);routeReady=true;const seq=++contextSeq;void loadLegWeather(pts,seq);const limited=pts.filter(p=>p.status&&!/^(ACTIVE|OPERATIONAL)$/i.test(p.status));const facilityNote=limited.length?' Verify facility status: '+limited.map(p=>`${p.id} ${p.status}`).join(', ')+'.':'';msg(`Route built: ${fmt(dist,1)} NM · ${fmt(time*60,0)} min · ${fmt(fuel,1)} US gal.${facilityNote} Loading weather and procedures separately…`);if(!isPracticeSession())localStorage.setItem('pd-route-last',JSON.stringify({route:$('#rpRoute').value,tas,burn,wd,ws,variation,layer:$('#rpChartLayer').value,totalDistance:dist,totalHours:time,totalFuel:fuel,course:legs[0]?.course??'',planning:window.PilotDeskRoutePerformance?.getSettings()||{},aircraftId:$('#rpAircraft')?.value||''}));void loadContext(pts,seq)}catch(e){if(revision===routeRevision){if(!routeReady){invalidateRoute();msg((e.message||'Route build failed.')+' No current navlog or route plot. Your route input is preserved.')}else msg(e.message||'Route follow-up failed.')}}finally{btn.disabled=false;btn.textContent='Build navlog'}}
const DRAFT_KEY='pd-route-draft-v1';
function saveDraft(){if(isPracticeSession())return;try{const values=Object.fromEntries(['rpRoute','rpTas','rpBurn','rpWindDir','rpWindSpeed','rpVariation'].map(id=>[id,$('#'+id).value]));localStorage.setItem(DRAFT_KEY,JSON.stringify({values,savedAt:Date.now()}))}catch{}}
function restoreDraft(){try{const draft=JSON.parse(localStorage.getItem(DRAFT_KEY)||'null');if(!draft?.values)return false;for(const id of ['rpRoute','rpTas','rpBurn','rpWindDir','rpWindSpeed','rpVariation'])$('#'+id).value=String(draft.values[id]??'');const note=document.createElement('p');note.className='fine';note.id='rpDraftNotice';note.setAttribute('role','status');note.textContent='Draft restored from '+new Date(draft.savedAt).toLocaleString()+'. Review aircraft, wind and fuel inputs. Rebuild to refresh results and weather.';$('#rpRoute').insertAdjacentElement('afterend',note);updateLiveSummary(null,$('#rpRoute').value);return true}catch{return false}}
function init(){initMap();initWorkspace();$('#rpUndo')?.addEventListener('click',()=>travelHistory(-1));$('#rpRedo')?.addEventListener('click',()=>travelHistory(1));$('#rpReverse')?.addEventListener('click',()=>editRoute(editableTokens().reverse().join(' ')));$('#rpInsert')?.addEventListener('click',()=>{const select=$('#rpInsertAfter'),points=lastPoints;if(points.length<2)return msg('Build a route before inserting a stop.');const index=Number(select.value)+1;if(!Number.isInteger(index)||index<1||index>=points.length)return msg('Select a current route leg.');const token=$('#rpInsertWaypoint').value.trim();if(!token||token.split(/\s+/).length!==1)return msg('Enter one waypoint identifier or Name,lat,lon.');const tokens=editableTokens();if(tokens.length>=300)return msg('Keep a route to 300 plotted points or fewer.');tokens.splice(index,0,token);editRoute(tokens.join(' '));$('#rpInsertWaypoint').value=''});document.addEventListener('pilotdesk:route-built',()=>{const select=$('#rpInsertAfter');if(select)select.innerHTML=lastPoints.slice(0,-1).map((p,i)=>`<option value="${i}">${esc(p.id)} → ${esc(lastPoints[i+1].id)}</option>`).join('')});renderPack();renderSavedRoutes();initWaypointSearch();const savedLayer=localStorage.getItem('pd-route-chart-layer');if(savedLayer&&CHARTS[savedLayer])$('#rpChartLayer').value=savedLayer;$('#rpChartLayer').addEventListener('change',e=>changeChart(e.target.value));$('#rpPlotMode').addEventListener('click',e=>{plotMode=!plotMode;e.currentTarget.setAttribute('aria-pressed',String(plotMode));e.currentTarget.classList.toggle('rp-plot-on',plotMode);e.currentTarget.textContent=plotMode?'Plot mode ON — click chart':'Plot point on chart';if(map)map.getContainer().style.cursor=plotMode?'crosshair':''});$('#rpFitRoute').addEventListener('click',fitRoute);$('#rpBuild').addEventListener('click',build);$('#rpPrint').addEventListener('click',()=>window.print());
// Print every planning section, then restore the pilot's disclosure choices.
let printDisclosures=[];
window.addEventListener('beforeprint',()=>{
  printDisclosures=[...document.querySelectorAll('.pd-task-options,.rp-planning-values,.rp-saved-routes,.rp-endpoint-weather')].filter(detail=>!detail.open);
  printDisclosures.forEach(detail=>{detail.open=true});
});
window.addEventListener('afterprint',()=>{
  printDisclosures.forEach(detail=>{detail.open=false});
  printDisclosures=[];
});
$('#rpClearRoute').addEventListener('click',()=>{clearTimeout(autoTimer);const practice=isPracticeSession();editRoute('');hasFitted=false;if(!practice){localStorage.removeItem('pd-route-last');localStorage.removeItem(DRAFT_KEY);}$('#rpDraftNotice')?.remove();msg(practice?'Practice route cleared. Your regular draft and saved flights are unchanged.':'Route cleared. Saved flights are unchanged.')});$('#rpUseDemo').addEventListener('click',()=>{editRoute('KGFK KFAR KMSP');$('#rpTas').value='120';$('#rpBurn').value='10';$('#rpWindDir').value='270';$('#rpWindSpeed').value='20';$('#rpVariation').value='3';scheduleAutoBuild(0)});for(const event of ['click','auxclick'])$('#rpProcedures').addEventListener(event,handleProcedureAction);setInterval(checkProcedureEditions,30000);window.addEventListener('focus',checkProcedureEditions);document.addEventListener('visibilitychange',checkProcedureEditions);$('#rpSavedRoutes')?.addEventListener('click',e=>{const b=e.target.closest('[data-rp-duplicate]');if(b)duplicateSavedRoute(b.dataset.rpDuplicate)});
document.addEventListener('pilotdesk:flights-changed',renderSavedRoutes);
for(const event of ['pilotdesk:route-built','pilotdesk:route-invalidated'])document.addEventListener(event,renderPack);
['rpRoute','rpTas','rpBurn','rpWindDir','rpWindSpeed','rpVariation'].forEach(id=>{const el=$('#'+id);if(!el)return;el.addEventListener('input',()=>{saveDraft();if(id!=='rpRoute'&&N?.parsePlannerInputs){const {issues}=readPlanningInputs();if(issues.length){clearTimeout(autoTimer);showPlanningInputIssue(issues)}}});el.addEventListener(id==='rpRoute'?'input':'change',()=>{rememberRoute();saveDraft();invalidateRoute();scheduleAutoBuild(id==='rpRoute'?700:250)})});
window.addEventListener('storage',e=>{if(e.key===PROC_KEY||e.key===null)renderPack()});
for(const event of ['click','auxclick'])$('#rpRoutePack').addEventListener(event,e=>{
 const link=e.target.closest('[data-pack-open]');if(!link)return;
 const p=loadPack()[Number(link.dataset.packOpen)];
 if(!currentProcedure(p)||link.getAttribute('href')!==(p.viewUrl||p.pdfUrl)){e.preventDefault();renderPack()}
});
$('#rpRoutePack').addEventListener('click',e=>{const b=e.target.closest('[data-pack-remove]');if(!b||isPracticeRoute($('#rpRoute')?.value))return;const arr=loadPack();arr.splice(Number(b.dataset.packRemove),1);savePack(arr);renderPack()});$('#rpClearPack').addEventListener('click',()=>{if(!isPracticeRoute($('#rpRoute')?.value)&&confirm('Clear all locally attached FAA procedures?')){savePack([]);renderPack()}});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('.rp-map-card')?.classList.contains('is-fullscreen'))toggleFullscreen()});if(!new URLSearchParams(location.search).has('flight')&&!restoreDraft())try{const s=JSON.parse(localStorage.getItem('pd-route-last')||'null');if(s&&s.route){$('#rpRoute').value=s.route;$('#rpTas').value=s.tas??'';$('#rpBurn').value=s.burn??'';$('#rpWindDir').value=s.wd??'';$('#rpWindSpeed').value=s.ws??'';$('#rpVariation').value=s.variation??'';updateLiveSummary(null,s.route);saveDraft();restoreDraft()}}catch{}
// A deliberate homepage airport search takes precedence over an older local draft.
// Saved-flight links use ?flight= and are never overwritten by this handoff.
const startParams=new URLSearchParams(location.search);
const startFrom=(startParams.get('from')||'').trim().toUpperCase();
const startTo=(startParams.get('to')||'').trim().toUpperCase();
if(startParams.get('lesson')==='xc-navlog'&&!startParams.has('flight')){
  // Merely opening a lesson must not replace the current draft.
  const main=$('#main-content'),note=document.createElement('aside');
  const banner=document.createElement('p'),load=document.createElement('button');
  note.id='rpPracticeLesson';note.className='notice';note.setAttribute('aria-label','Fictional cross-country practice');
  banner.textContent='Training only: fictional waypoints, wind, and fuel. Loading the sample leaves your regular route draft and saved flights unchanged.';
  load.type='button';load.className='utility-btn';load.textContent='Load practice route';
  note.append(banner,load);main.prepend(note);
  const canvas=new MutationObserver(()=>{
    if(!document.body.classList.contains('rp-canvas-ready'))return;
    $('#rpMap')?.closest('.rp-canvas-stage')?.before(note);
    note.hidden=false;canvas.disconnect();
  });
  canvas.observe(document.body,{attributeFilter:['class']});
  load.addEventListener('click',()=>{
    practiceSession=true;
    const values={rpTas:'120',rpBurn:'10',rpWindDir:'180',rpWindSpeed:'20',rpVariation:'0'};
    window.PilotDeskRoutePerformance?.setSettings({});
    if($('#rpAircraft'))$('#rpAircraft').value='';
    for(const [id,value] of Object.entries(values))$('#'+id).value=value;
    editRoute(PRACTICE_ROUTE);
    $('#rpDraftNotice')?.remove();
    const toggle=$('#rpEditorToggle');
    if(toggle?.getAttribute('aria-expanded')==='false')toggle.click();
    else $('#rpRoute').focus({preventScroll:true});
    banner.textContent='Training route loaded. The waypoints, wind, and fuel inputs are fictional.';
    load.disabled=true;
  });
}else if(!startParams.has('flight')&&/^[A-Z0-9]{2,5}$/.test(startFrom)&&/^[A-Z0-9]{2,5}$/.test(startTo)){
  const route=startFrom+' '+startTo;
  $('#rpRoute').value=route;
  const editor=$('#rpRouteEditor'),toggle=$('#rpEditorToggle'),workspace=$('#rpWorkspace');
  if(editor&&toggle&&workspace){
    editor.hidden=false;
    toggle.setAttribute('aria-expanded','true');
    workspace.classList.remove('rp-editor-closed');
    try{localStorage.setItem('pd-route-editor-open','true')}catch{}
  }
  updateLiveSummary(null,route);
  saveDraft();
  invalidateRoute();
  scheduleAutoBuild(0);
}
rememberRoute();renderRouteSequence();renderPack()}
document.readyState==='loading'?document.addEventListener('DOMContentLoaded',init,{once:true}):init();
})();
