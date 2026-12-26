import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { sharedShell } from '../scripts/shared-shell.mjs';

const source=readFileSync('assets/analytics.js','utf8');
const worker=readFileSync('cloudflare-worker.mjs','utf8');
const dimensions=['type','tool','source','pageType','freshness','plan','device','guide'];
const origin='https://www.pilot-desk.com';
const privateParams='id=fixture-id&route=TEST-A%20TEST-B&flight=fixture-flight&station=TEST&access_token=fixture-token&next=%2Faccount.html';
const cases=[
 ['/flight-brief.html','TEST'],['/preflight-brief.html','TEST'],['/route-planner.html','TEST'],['/weather.html','TEST'],
 ['/account.html','TEST'],['/pricing.html','TEST','direct'],['/pricing.html','route-planner','route-planner']
];
const mapStorage=()=>{const keys=new Map();return {getItem:k=>keys.get(k)||null,setItem:(k,v)=>keys.set(k,v)}};
let sentCount=0;
for(const [path,from,pricingSource] of cases){
 const url=origin+path+'?'+privateParams+'&utm_source=fixture-source&from='+from+'#fixture-fragment';
 const location=new URL(url),referrer='https://www.bing.com/search?q=fixture-private-query';
 const sent=[],loaded=[],events=new Map(),window={__pdTrackQueue:[['Weather Favorite',{action:'saved',station:'TEST'}]]};
 let now=1000;
 const context=vm.createContext({window,location,URL,Date:class extends Date{static now(){return now}},
  sessionStorage:mapStorage(),localStorage:mapStorage(),addEventListener(){},
  document:{referrer,body:{dataset:{}},addEventListener:(name,fn)=>events.set(name,fn),querySelector:()=>null,
   createElement:()=>({setAttribute(){}}),head:{appendChild:n=>loaded.push(n.src)}},
  fetch:async(url,options)=>{sent.push({url,...options,payload:JSON.parse(options.body)});return {ok:true,status:204}}
 });
 vm.runInContext(source,context);
 const firstCount=sent.length;
 vm.runInContext(source,context);
 assert.equal(sent.length,firstCount,'Duplicate bootstrap must not emit duplicate events');
 assert.deepEqual(loaded,[],'Retired collectors must not load');
 assert.equal(sent.filter(p=>p.payload.name==='Tool Opened').length,1);
 assert.equal(sent.find(p=>p.payload.name==='External Visit')?.payload.data.source,'bing');
 assert.deepEqual(sent.find(p=>p.payload.name==='Weather Favorite')?.payload.data,{},'Queued weather favorite must not transmit station or unused fields');
 now+=1000;
 window.pdTrack('Weather Result',{freshness:'fresh',source:'primary',route:'TEST-A TEST-B',station:'TEST',flightId:'fixture-flight',email:'demo@example.invalid',id:'fixture-id',notes:'fixture note',token:'fixture-token'});
 const weather=sent.at(-1);
 assert.deepEqual(weather.payload,{name:'Weather Result',data:{freshness:'fresh',source:'primary'}});
 const directCount=sent.length;
 window.pdTrack('Weather Result',{freshness:'fresh',source:'primary',route:'TEST-A TEST-B',station:'TEST',flightId:'fixture-flight',email:'demo@example.invalid',id:'fixture-id',notes:'fixture note',token:'fixture-token'});
 assert.equal(sent.length,directCount,'Duplicate events still deduplicate');
 now+=1000;
 window.pdTrack('Weather Result',{source:'not a permitted server value',freshness:'fresh',station:'TEST'});
 assert.deepEqual(sent.at(-1).payload.data,{freshness:'fresh'});
 const beforeInvalid=sent.length;
 window.pdTrack('invalid_name',{source:'fixture-token'});
 assert.equal(sent.length,beforeInvalid,'Events the Worker rejects must not be transmitted');

 if(pricingSource)assert.equal(sent.find(p=>p.payload.name==='Pricing Viewed').payload.data.source,pricingSource);
 for(const {url,method,referrerPolicy,keepalive,payload} of sent){
  assert.equal(url,'/api/analytics');assert.equal(method,'POST');assert.equal(keepalive,true);
  assert.equal(referrerPolicy,'origin','Analytics requests must omit page path and query from Referer');
  assert(Object.keys(payload.data).every(key=>dimensions.includes(key)));
  assert.doesNotMatch(JSON.stringify(payload),/fixture-flight|fixture-token|fixture-id|fixture-private-query|TEST-A|TEST-B|fixture-fragment|demo@example.invalid/);
 }
 assert.equal(location.href,url,'Original navigation URL is unchanged');
 sentCount+=sent.length;
}

// Execute the actual Worker handler with a local fake dataset, never a live database.
const handler=worker.slice(worker.indexOf('async function track('),worker.indexOf('\nexport default'));
const points=[];
const server=vm.createContext({Request,Response,URL,Number});
vm.runInContext(handler,server);
server.dataset={writeDataPoint:p=>points.push(p)};
async function post(payload,requestOrigin=origin,method='POST'){
 const body=JSON.stringify(payload);
 server.request=new Request(origin+'/api/analytics',{method,headers:{Origin:requestOrigin,'Content-Length':String(Buffer.byteLength(body))},...(method==='POST'?{body}:{})});
 return vm.runInContext('track(request,dataset)',server);
}
assert.deepEqual([...worker.match(/const dimensions = \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)].map(m=>m[1]),dimensions,'Client and Worker dimension schema must agree');
assert.equal((await post({name:'Weather Result',data:{freshness:'fresh',source:'primary',station:'TEST',flightId:'fixture-flight'}})).status,204);
assert.equal(points.length,1);assert.equal(JSON.stringify(points[0].blobs),JSON.stringify(['Weather Result','','','primary','','fresh','','','']));
assert.equal((await post({name:'Weather Result',data:{source:'bad value',tool:'fictional'}})).status,204);
assert.equal(points[1].blobs[3],'');assert.equal(points[1].blobs[2],'fictional');
assert.equal((await post({name:'invalid_name',data:{}})).status,400);
assert.equal((await post({name:'Weather Result',data:{}},'https://example.invalid')).status,403);
assert.equal((await post({name:'Weather Result',data:{}},origin,'GET')).status,405);
assert.equal(points.length,2);
for(const html of [readFileSync('src/layouts/BaseLayout.astro','utf8'),sharedShell(readFileSync('flight-brief.html','utf8'),'/flight-brief.html')]){
 assert.match(html,/src="\/assets\/analytics\.js"/);assert.doesNotMatch(html,/src="\/_vercel\/(?:speed-)?insights\/script\.js"/);
}
const routes=JSON.parse(readFileSync('cloudflare-routes.json','utf8'));
assert(routes.headers.some(rule=>rule.headers.some(h=>h.key==='Referrer-Policy'&&h.value==='strict-origin-when-cross-origin')));
console.log('Cloudflare analytics checks passed: '+sentCount+' synthetic events, same-origin POST, no private body or referrer path, no retired collectors, deduplication and Worker storage guard.');
