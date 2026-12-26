import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const src=fs.readFileSync('api/procedures.js','utf8');
const base='https://aeronav.faa.gov/d-tpp/';
const url=c=>base+c+'/xml_data/d-tpp_Metafile.xml';
const begin='2026-11-26T09:01:00Z',split='2026-12-24T09:01:00Z',end='2027-01-21T09:01:00Z';
const xml=(cycle,from,to,station='KQA1')=>`<digital_tpp cycle="${cycle}" from_edate="${from}" to_edate="${to}"><state_code ID="XX"><city_name ID="Fixture"><airport_name ID="Fixture airport" apt_ident="QA1" icao_ident="${station}"><record><chart_code>IAP</chart_code><chart_name>Classroom plate ${cycle}</chart_name><pdf_name>TEST.PDF</pdf_name></record></airport_name></city_name></state_code></digital_tpp>`;
const current=xml('2612','0901Z  11/26/26','0901Z  12/24/26');
const next=xml('2613','0901Z  12/24/26','0901Z  01/21/27');
function setup(initial,listing=['2612','2613'],data={'2612':current,'2613':next}){
 let now=Date.parse(initial); const calls=[];
 class Clock extends Date{constructor(...a){super(...(a.length?a:[now]))}static now(){return now}}
 const ctx={module:{exports:null},Date:Clock,AbortController,setTimeout,clearTimeout,encodeURIComponent,
  fetch:async target=>{
   calls.push(target);
   if(target.includes('/dtpp/search/'))return listing===null?{ok:false,status:503,text:async()=>''}:{ok:true,text:async()=>listing.map(c=>`<a href="${url(c)}">Edition</a>`).join('')};
   const c=String(target).match(/d-tpp\/(\d{4})\//)?.[1];const body=data[c];
   return body?{ok:true,text:async()=>body}:{ok:false,status:404,text:async()=>''};
  }};
 vm.runInNewContext(src,ctx);
 const query=async(ident='KQA1',method='GET')=>{
  const headers={};let status=200,body;
  const res={setHeader(k,v){headers[k]=v},status(v){status=v;return this},json(v){body=JSON.parse(JSON.stringify(v));return this}};
  await ctx.module.exports({method,query:{ident}},res);return{status,headers,body};
 };
 return{query,calls,at:t=>{now=Date.parse(t)}};
}
const inspect=(v,cycle,until)=>{
 assert.equal(v.status,200);
 assert.equal(v.body.cycle,cycle);
 assert.equal(v.body.effectiveUntil,until);
 assert.match(v.body.procedures[0].viewUrl,new RegExp('cycle='+cycle));
 assert(!v.headers['Cache-Control'].includes('stale-while-revalidate'));
};
{
 const t=setup('2026-12-24T09:00:59Z',['2613','2612']);
 const a=await t.query();inspect(a,'2612','2026-12-24T09:01:00.000Z');
 assert.match(a.headers['Cache-Control'],/s-maxage=1\b/);
 const count=t.calls.length;await t.query();assert.equal(t.calls.length,count,'fresh cache reuses valid edition');
 t.at(split);inspect(await t.query(),'2613','2027-01-21T09:01:00.000Z');
 assert.equal(t.calls.at(-1),url('2613'),'boundary selects new cycle');
}
{
 const t=setup(split,['2612','2613']);
 inspect(await t.query(),'2613','2027-01-21T09:01:00.000Z');
 assert(!t.calls.includes(url('2612')),'stale listing does not cause unnecessary old fetch');
}
for(const [name,now,listing,data] of [
 ['preview only','2026-12-24T09:00:59Z',['2613'],{'2613':next}],
 ['expired only',split,['2612'],{'2612':current}],
 ['cycle mismatch',split,['2613'],{'2613':current}],
 ['bad date',split,['2613'],{'2613':xml('2613','0901Z  12/32/26','0901Z  01/21/27')}],
 ['missing date',split,['2613'],{'2613':xml('2613','','0901Z  01/21/27')}],
 ['outside packaged periods',end,['2613'],{'2613':next}]
]){
 const r=await setup(now,listing,data).query();
 assert.equal(r.status,503,name);assert.equal(r.headers['Cache-Control'],'no-store',name);
 assert(!r.body.procedures,name);assert.match(r.body.error,/could not be verified/,name);
}
{
 const t=setup(split,null);
 inspect(await t.query(),'2613','2027-01-21T09:01:00.000Z');
 assert.equal(t.calls.at(-1),url('2613'),'listing failure uses validated fallback');
}
{
 const t=setup('2026-12-24T09:00:58Z');const r=await t.query('KZZ9');
 assert.equal(r.status,404);assert.match(r.headers['Cache-Control'],/s-maxage=2\b/);
 const invalid=await t.query('!');assert.equal(invalid.status,400);assert.equal(invalid.headers['Cache-Control'],'no-store');
 const method=await t.query('KQA1','POST');assert.equal(method.status,405);assert.equal(method.headers['Allow'],'GET');
}
console.log('d-TPP current/next exact boundary, cache TTL, stale/preview/malformed/mismatch rejection, listing fallback and input checks passed.');
