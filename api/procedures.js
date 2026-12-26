'use strict';
const SEARCH_HOME='https://www.faa.gov/air_traffic/flight_info/aeronav/digital_products/dtpp/search/';
const UA='PilotDesk/2.2 (+https://www.pilot-desk.com)';
let cache=null;
const editionUnavailable='Current FAA terminal procedure edition could not be verified. Use the official FAA d-TPP source and retry.';
const clean=v=>String(v||'').trim().toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,4);
const decode=s=>String(s||'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#039;|&#39;/g,"'").replace(/&nbsp;/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>');
function fallbackCycle(){const day=86400000,anchor=Date.UTC(2026,0,22,9,1),n=Math.max(0,Math.floor((Date.now()-anchor)/(28*day))),year=26+Math.floor(n/13),seq=n%13+1;return `${String(year).padStart(2,'0')}${String(seq).padStart(2,'0')}`}
async function textFetch(url,{timeout=14000,retries=1,accept='text/html,application/xhtml+xml,application/xml,text/xml;q=.9,*/*;q=.8'}={}){let last;for(let i=0;i<=retries;i++){const c=new AbortController(),timer=setTimeout(()=>c.abort(),timeout);try{const r=await fetch(url,{headers:{Accept:accept,'User-Agent':UA},signal:c.signal});const t=await r.text();if(r.ok)return t;last=new Error(`Source returned ${r.status}`);if(!(r.status===429||r.status>=500))throw last}catch(e){last=e;if(i<retries)await new Promise(r=>setTimeout(r,250*(i+1)))}finally{clearTimeout(timer)}}throw last||new Error('Source request failed')}
const editionUrl=cycle=>`https://aeronav.faa.gov/d-tpp/${cycle}/xml_data/d-tpp_Metafile.xml`;
function dateBoundary(value){
 const m=String(value||'').match(/^0901Z\s+(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/i);
 if(!m)return null;
 const month=Number(m[1]),day=Number(m[2]),year=Number(m[3])+(m[3].length===2?2000:0);
 const time=Date.UTC(year,month-1,day,9,1),date=new Date(time);
 return date.getUTCFullYear()===year&&date.getUTCMonth()===month-1&&date.getUTCDate()===day?time:null;
}
function editionMetadata(xml,cycle){
 const root=xml.match(/<digital_tpp\b[^>]*>/i)?.[0]||'';
 const from=attr(root,'from_edate'),to=attr(root,'to_edate'),start=dateBoundary(from),end=dateBoundary(to);
 if(attr(root,'cycle')!==cycle||start===null||end===null||end-start!==28*86400000)return null;
 return{cycle,from,to,start,end};
}
const currentEdition=(edition,now=Date.now())=>edition&&now>=edition.start&&now<edition.end;
async function discover(){
 const cycles=[];
 try{const html=await textFetch(SEARCH_HOME,{timeout:9000,retries:0});
  for(const match of html.matchAll(/https:\/\/aeronav\.faa\.gov\/d-tpp\/(\d{4})\/xml_data\/d-tpp_Metafile\.xml/gi))if(!cycles.includes(match[1]))cycles.push(match[1]);
 }catch{}
 const fallback=fallbackCycle();
 if(cycles.includes(fallback))return [fallback,...cycles.filter(c=>c!==fallback)].slice(0,3);
 return [...cycles,fallback].slice(0,3);
}
async function metafile(){
 if(cache&&Date.now()<cache.expires&&currentEdition(cache.edition))return cache;
 for(const cycle of await discover()){
  const url=editionUrl(cycle);
  try{
   const xml=await textFetch(url,{timeout:18000,retries:0,accept:'application/xml,text/xml;q=.9,*/*;q=.8'});
   const edition=editionMetadata(xml,cycle);
   if(!currentEdition(edition))continue;
   cache={xml,url,edition,expires:Math.min(Date.now()+20*60*1000,edition.end)};
   return cache;
  }catch{}
 }
 throw new Error(editionUnavailable);
}
function cacheHeader(edition,limit){
 const seconds=Math.max(0,Math.min(limit,Math.floor((edition.end-Date.now())/1000)));
 return seconds>0?`public, max-age=0, s-maxage=${seconds}, must-revalidate`:'no-store';
}
function attr(tag,name){const m=String(tag||'').match(new RegExp(`\\b${name}=["']([^"']*)["']`,'i'));return m?decode(m[1]).trim():''}
function tag(block,name){const m=String(block||'').match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}>`,'i'));return m?decode(m[1]).replace(/\s+/g,' ').trim():''}
function airportBlock(xml,station){const faa=station.length===4?station.slice(-3):station;let idx=xml.indexOf(`icao_ident="${station}"`);if(idx<0)idx=xml.indexOf(`icao_ident='${station}'`);if(idx<0)idx=xml.indexOf(`apt_ident="${faa}"`);if(idx<0)idx=xml.indexOf(`apt_ident='${faa}'`);if(idx<0)return null;const start=xml.lastIndexOf('<airport_name',idx),close=xml.indexOf('</airport_name>',idx);if(start<0||close<0)return null;const end=close+'</airport_name>'.length,block=xml.slice(start,end),open=block.slice(0,block.indexOf('>')+1),cityStart=xml.lastIndexOf('<city_name',start),cityOpen=cityStart>=0?xml.slice(cityStart,xml.indexOf('>',cityStart)+1):'',stateStart=xml.lastIndexOf('<state_code',start),stateOpen=stateStart>=0?xml.slice(stateStart,xml.indexOf('>',stateStart)+1):'';return{block,airportName:attr(open,'ID'),aptIdent:attr(open,'apt_ident'),icaoIdent:attr(open,'icao_ident'),military:attr(open,'military'),city:attr(cityOpen,'ID'),volume:attr(cityOpen,'volume'),state:attr(stateOpen,'ID')}}
function parseRecords(info,cycle){const out=[],rx=/<record\b[^>]*>([\s\S]*?)<\/record>/gi;let m;while((m=rx.exec(info.block))){const b=m[1],type=tag(b,'chart_code')||'OTHER',name=tag(b,'chart_name')||'Untitled procedure',pdfName=tag(b,'pdf_name'),action=tag(b,'useraction').toUpperCase();if(!pdfName||action==='D'||/^(?:DELETED_JOB|DEL_APT_SERVED)\.PDF$/i.test(pdfName))continue;if(!/^[A-Z0-9_.-]+\.PDF$/i.test(pdfName))continue;out.push({type,name,pdfName,chartSeq:Number(tag(b,'chartseq'))||0,amendment:tag(b,'amdtnum')||null,amendmentDate:tag(b,'amdtdate')||null,procedureId:tag(b,'procuid')||null,pdfUrl:`https://aeronav.faa.gov/d-tpp/${cycle}/${encodeURIComponent(pdfName)}`,viewUrl:`/api/procedure-pdf?cycle=${encodeURIComponent(cycle)}&file=${encodeURIComponent(pdfName)}`})}return out.sort((a,b)=>a.chartSeq-b.chartSeq||a.name.localeCompare(b.name))}
module.exports=async function handler(req,res){
 res.setHeader('Content-Type','application/json; charset=utf-8');
 res.setHeader('X-Robots-Tag','noindex');
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({error:'Method not allowed'})}
 const station=clean(req.query?.ident);
 if(!/^[A-Z0-9]{3,4}$/.test(station))return res.status(400).json({error:'Enter a valid U.S. airport identifier.'});
 try{
  const {xml,url,edition}=await metafile(),{cycle,from,to,start,end}=edition;
  const info=airportBlock(xml,station);
  const procedures=info?parseRecords(info,cycle):null;
  if(!currentEdition(edition))throw new Error(editionUnavailable);
  const dates={cycle,effective:`${from} — ${to}`,effectiveFrom:new Date(start).toISOString(),effectiveUntil:new Date(end).toISOString()};
  res.setHeader('Cache-Control',cacheHeader(edition,info?14400:900));
  if(!info)return res.status(404).json({error:`No FAA d-TPP airport record was found for ${station}.`,station,...dates,sourceUrl:url});
  return res.status(200).json({station:info.icaoIdent||station,faaIdent:info.aptIdent,airportName:info.airportName,city:info.city,state:info.state,volume:info.volume,...dates,procedures,fetchedAt:new Date().toISOString(),source:'Federal Aviation Administration d-TPP Metafile XML',sourceUrl:url,notice:'Verify the current FAA chart, effective dates, NOTAMs, and applicability before operational use.'});
 }catch(e){
  res.setHeader('Cache-Control','no-store');
  return res.status(503).json({error:editionUnavailable,station,sourceUrl:SEARCH_HOME});
 }
}
