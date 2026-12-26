import {symbolSvg,visibleAirports} from './airport-symbol-core.mjs';
import {airportCycle,airportCycleMatches,airportCycleCurrent,airportCycleUnavailable,airportCycleUrl} from './airport-cycle.mjs';
const instances=new WeakMap();
const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let dataPromise,dataCycle;
function data(){
 const cycle=airportCycle();if(!cycle)return Promise.reject(Error(airportCycleUnavailable));
 if(dataCycle!==cycle.effective){dataPromise=null;dataCycle=cycle.effective}
 if(!dataPromise){const request=fetch(airportCycleUrl(cycle,'symbols.json'),{signal:AbortSignal.timeout(12000)}).then(r=>{if(!r.ok)throw Error('Airport symbols unavailable');return r.json()}).then(j=>{if(!airportCycleMatches(j,cycle)||!Array.isArray(j.records))throw Error(airportCycleUnavailable);return j}).catch(e=>{if(dataPromise===request)dataPromise=null;throw e});dataPromise=request}
 return dataPromise;
}
export function airportOverlay(map,L){
 if(instances.has(map))return instances.get(map);
 const pane=map.getPane('pdAirportPane')||map.createPane('pdAirportPane');pane.style.zIndex='450';
 const group=L.layerGroup().addTo(map),markers=new Map(),icons=new Map(),records=new Map();let ids=['aero'],revision=0,timer,weatherFrame=0,status='',renderedCycle=null;
 const note=L.control({position:'bottomleft'});note.onAdd=()=>{const node=L.DomUtil.create('div','pd-airport-status');node.setAttribute('role','status');return node};note.addTo(map);
 const enriched=new Map();
 function clearAirportData(){group.clearLayers();markers.clear();icons.clear();records.clear();for(const [layer,old] of enriched){const node=layer.getElement?.();if(node===old.node){if(old.plot){old.icon.remove();if(old.sky.getAttribute('transform')==='translate(0 24) scale(.6)'){if(old.transform===null)old.sky.removeAttribute('transform');else old.sky.setAttribute('transform',old.transform)}}else if(node.querySelector('[data-pd-airport-center]'))node.replaceChildren(...old.children)}if(old.position&&layer.getLatLng?.()?.equals(old.applied))layer.setLatLng(old.position)}enriched.clear();renderedCycle=null}
 const setStatus=text=>{status=text;note.getContainer().textContent=text;note.getContainer().hidden=!text};
 function weatherStations(){
  const stations=new Set();map.eachLayer(layer=>{const p=layer.feature?.properties||{},kind=layer.options?.icon?.options?.className||'';
   if(!/pd-metar-map|pd-flight-category/.test(kind)&&!p.fltCat&&!p.fltcat)return;
   const id=p.icaoId||p.stationId||p.station||String(layer.options?.title||'').match(/^[A-Z0-9]{3,7}(?=\s|$)/)?.[0];if(id)stations.add(id);
  });return stations;
 }
 function weatherVisibility(){
  if(!renderedCycle||renderedCycle!==airportCycle()?.effective)return;
  const stations=weatherStations();
  for(const [id,marker] of markers){const node=marker.getElement();if(!node)continue;const hidden=stations.has(id);node.style.display=hidden?'none':'';node.tabIndex=hidden?-1:0;node.setAttribute('aria-hidden',String(hidden))}
  map.eachLayer(layer=>{const node=layer.getElement?.(),plot=node?.querySelector('.pd-metar-plot'),category=node?.classList.contains('pd-flight-category');if(!plot&&!category)return;
   const p=layer.feature?.properties||{},id=p.icaoId||p.stationId||p.station||String(layer.options?.title||'').match(/^[A-Z0-9]{3,7}(?=\s|$)/)?.[0],airport=records.get(id);if(!airport)return;
   if(node.querySelector('[data-pd-airport-center]'))return;
   const position=layer.getLatLng?.(),applied=L.latLng([airport.lat,airport.lon]),previous=enriched.get(layer),original=previous&&position?.equals(previous.applied)?previous.position:position;
   if(category){
    const icon=new DOMParser().parseFromString(symbolSvg(airport),'image/svg+xml').documentElement;
    icon.setAttribute('data-pd-airport-center',id);icon.style.cssText='position:absolute;left:50%;top:50%;translate:-50% -50%;width:24px;height:24px;overflow:visible';
    const color=node.querySelector('circle')?.getAttribute('fill');
    if(color)icon.querySelector('circle').setAttribute('stroke',color)
    enriched.set(layer,{node,children:[...node.childNodes],position:original,applied});if(position&&!position.equals(applied))layer.setLatLng(applied);node.replaceChildren(document.importNode(icon,true));return;
   }
   const sky=plot.querySelector('.pd-metar-sky');if(!sky)return;
   const icon=new DOMParser().parseFromString(symbolSvg(airport),'image/svg+xml').documentElement;
   icon.setAttribute('x','-20');icon.setAttribute('y','-20');icon.setAttribute('width','40');icon.setAttribute('height','40');icon.setAttribute('data-pd-airport-center',id);
   const inserted=document.importNode(icon,true);enriched.set(layer,{node,plot,sky,icon:inserted,transform:sky.getAttribute('transform'),position:original,applied});if(position&&!position.equals(applied))layer.setLatLng(applied);sky.setAttribute('transform','translate(0 24) scale(.6)');sky.parentNode.append(inserted);
  });
 }
 function refreshWeather(){if(!records.size&&weatherStations().size){void update();return}weatherVisibility()}
 function weatherChange(event){if(event.type==='layerremove')enriched.delete(event.layer);const p=event.layer?.feature?.properties||{},kind=event.layer?.options?.icon?.options?.className||'';if(!weatherFrame&&(/pd-metar-map|pd-flight-category/.test(kind)||p.fltCat||p.fltcat))weatherFrame=requestAnimationFrame(()=>{weatherFrame=0;refreshWeather()})}
 async function update(){
  const token=++revision;
  const selected=airportCycle();if(renderedCycle&&renderedCycle!==selected?.effective)clearAirportData();
  const zoom=map.getZoom();
  if((!ids.length&&!weatherStations().size)||zoom<7){group.clearLayers();markers.clear();setStatus('');return}
  try{
   const source=await data();if(token!==revision)return;if(!airportCycleCurrent(source)){clearAirportData();setStatus(airportCycleUnavailable);return}
   renderedCycle=source.effective;
   if(!records.size)for(const a of source.records)records.set(a.id,a);
   const b=map.getBounds(),west=b.getWest(),east=b.getEast();
   const candidates=visibleAirports(source.records,{south:b.getSouth(),north:b.getNorth(),west,east},zoom,ids);
   const limit=zoom<9?60:zoom<10?120:zoom<12?220:350,visible=candidates.slice(0,limit),wanted=new Set(visible.map(a=>a.id)),detail=zoom>=10;
   for(const [id,marker] of markers)if(!wanted.has(id)){group.removeLayer(marker);markers.delete(id)}
   for(const a of visible){
    const iconKey=detail?'detail:'+a.id:'compact:'+(a.tower?'tower':'other');let icon=icons.get(iconKey);
    if(!icon){const color=a.tower?'#39b8f2':'#df40d9';icon=detail?L.divIcon({className:'pd-airport-marker',html:symbolSvg(a),iconSize:[44,44],iconAnchor:[22,22]}):L.divIcon({className:'pd-airport-marker pd-airport-marker--compact',html:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 14" width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="4.5" fill="'+color+'" stroke="#111820" stroke-width="2"/></svg>',iconSize:[14,14],iconAnchor:[7,7]});icons.set(iconKey,icon);if(icons.size>700)icons.delete(icons.keys().next().value)}
    const existing=markers.get(a.id);if(existing){if(existing._pdIconMode!==(detail?'detail':'compact')){existing.setIcon(icon);existing._pdIconMode=detail?'detail':'compact'}continue}
    const marker=L.marker([a.lat,a.lon],{icon,pane:'pdAirportPane',bubblingMouseEvents:false,title:a.id+' · '+(a.tower?'Towered':'Non-towered')+' airport',alt:a.id+' airport information',riseOnHover:false});
    marker._pdIconMode=detail?'detail':'compact';
    marker.on('click',event=>{if(window.PilotDeskRoutePlanner?.isPlotting?.()||document.getElementById('rpMeasure')?.getAttribute('aria-pressed')==='true'){map.fire('click',{latlng:marker.getLatLng(),originalEvent:event.originalEvent});return}import('./airport-panel.mjs').then(m=>m.openAirport(a.id)).catch(()=>setStatus('Airport information unavailable. Try again.'))});
    group.addLayer(marker);markers.set(a.id,marker);
    marker.getElement()?.addEventListener('keydown',event=>{if(event.key!=='Enter'&&event.key!==' ')return;event.preventDefault();event.stopPropagation();marker.fire('click',{latlng:marker.getLatLng(),originalEvent:event})});
   }
   weatherVisibility();
   setStatus('FAA airports · '+source.effective+(candidates.length>visible.length?' · Zoom in for more airports':''));
  }catch(error){if(token!==revision)return;clearAirportData();setStatus(error.message===airportCycleUnavailable?airportCycleUnavailable:'Airport symbols unavailable · move map to retry')}
 }
 function move(){revision++;clearTimeout(timer);timer=setTimeout(update,120)}
 const observer=new MutationObserver(changes=>{if(changes.some(c=>c.target.closest?.('.pd-metar-map')||[...c.addedNodes].some(n=>n.matches?.('.pd-metar-map')||n.querySelector?.('.pd-metar-plot')))){if(!weatherFrame)weatherFrame=requestAnimationFrame(()=>{weatherFrame=0;refreshWeather()})}});
 observer.observe(map.getContainer(),{childList:true,subtree:true});
 let observedCycle=airportCycle()?.effective;const cycleCheck=setInterval(()=>{const next=airportCycle()?.effective;if(next!==observedCycle){observedCycle=next;void update()}},30000);
 map.on('moveend',move);map.on('layeradd layerremove',weatherChange);map.on('unload',()=>{revision++;clearTimeout(timer);clearInterval(cycleCheck);cancelAnimationFrame(weatherFrame);observer.disconnect();map.off('moveend',move);map.off('layeradd layerremove',weatherChange);instances.delete(map)});
 const api={sync(value){ids=value.slice();return update()},start:()=>update(),status:()=>status};instances.set(map,api);
 let state={};try{state=JSON.parse(localStorage.getItem('pd-layer-test-v1')||'{}')||{}}catch{}
 ids=state.aero===false?Object.keys(state).filter(k=>k.startsWith('aero/')&&['airports','heli','privateAP','seaplane','other'].includes(k.split('/')[1])&&state[k]===true):['aero'];
 return api;
}
export async function syncAirportOverlay(map,L,ids){
 if(!ids.length&&!instances.has(map))return '';
 const overlay=airportOverlay(map,L);await overlay.sync(ids);return overlay.status();
}
