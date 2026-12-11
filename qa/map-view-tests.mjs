import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const V=createRequire(import.meta.url)('../assets/map-view.js');
const view={lon:-97.19218,lat:47.95269,zoom:13,chart:'sectional'};
assert.deepEqual(V.parse(V.format(view)),view);
assert.equal(V.parse('#rpPerformance'),null);
for(const hash of ['#map=/0/4','#map=NaN/0/4','#map=181/0/4','#map=0/86/4','#map=0/0/15','#map=0/0/4/unknown','#map=0/0/4?secret=1'])assert.equal(V.parse(hash),null);
assert.equal(V.validate({lon:'0',lat:0,zoom:4}),null);
assert.equal(V.format({lon:0,lat:Infinity,zoom:4}),null);
const stored={lon:-120,lat:35,zoom:6};
const storage={getItem:()=>JSON.stringify(stored)};
assert.deepEqual(V.read(V.format(view),storage),view);
assert.deepEqual(V.read('',storage),stored);
assert.equal(V.read('',{getItem:()=>'{broken'}),null);
assert.equal(V.read('',{getItem(){throw Error('Blocked')}}),null);
assert.equal(V.read('',{getItem:()=>JSON.stringify({lon:300,lat:0,zoom:5})}),null);
assert.deepEqual(V.enabled({radar:false,metar:true},{radar:'false',metar:false,unknown:true}),{radar:false,metar:false});
assert.equal(V.opacity(NaN,.68,.2),.68);
assert.equal(V.opacity('0.6',.68,.2),.68);
assert.equal(V.opacity(9,.68,.2),1);
assert.equal(V.opacity(-1,.68,.2),.2);
console.log('Map-view checks passed: URL round trip, boundaries, precedence, corrupt/blocked storage, strict overlay booleans and opacity bounds.');

// Rapid map movement must not synchronously rewrite history for every event.
const {default:vm}=await import('node:vm'),{default:fs}=await import('node:fs');
const events={},windowEvents={},timers=new Map();let nextTimer=0,writes=0,replaces=0,lon=0,lastStored;
const location={hash:'',pathname:'/route-planner.html',search:''};
const map={getCenter:()=>({lng:lon,lat:28.5}),getZoom:()=>8,on:(name,fn)=>events[name]=fn};
const context={window:{PilotDeskRoutePlanner:{getMap:()=>map,getChart:()=>'sectional'},addEventListener:(name,fn)=>windowEvents[name]=fn},document:{readyState:'complete',querySelector:()=>({}),addEventListener:(name,fn)=>events[name]=fn},localStorage:{setItem(key,value){writes++;lastStored=JSON.parse(value)}},location,history:{state:null,replaceState(state,title,url){replaces++;location.hash=url.slice(url.indexOf('#'))}},setTimeout(fn){const id=++nextTimer;timers.set(id,fn);return id},clearTimeout:id=>timers.delete(id)};
vm.runInNewContext(fs.readFileSync('assets/map-view.js','utf8'),context);
for(let i=0;i<20;i++){lon=i;events.moveend()}
assert.equal(writes,0,'Movement must not block on synchronous storage');assert.equal(replaces,0);assert.equal(timers.size,1,'Keep only the latest pending map view');
function flush(){const pending=[...timers.values()];timers.clear();for(const fn of pending)fn()}
flush();assert.equal(writes,1);assert.equal(replaces,1);assert.equal(lastStored.lon,19);
events.moveend();flush();assert.equal(replaces,1,'Do not rewrite an unchanged map fragment');
lon=20;events.moveend();windowEvents.pagehide();assert.equal(lastStored.lon,20,'Save the final map position before leaving');assert.equal(timers.size,0);
console.log('Map persistence passed: coalesced moves, latest position, unchanged-link deduplication and page-exit flush.');
