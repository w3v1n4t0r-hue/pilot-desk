import fs from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
const source=fs.readFileSync('assets/site.js','utf8');
const fn=source.match(/rateTurn\(\)\{[^\n]+?\}(?=,\r?\n)/)?.[0];
assert.ok(fn,'actual rateTurn engine missing');
const ctx={num:key=>ctx.inputs[key],set:(i,v)=>ctx.outputs[i]=v,fmt:(n,p)=>n.toFixed(p),inputs:{},outputs:[]};
vm.createContext(ctx);vm.runInContext('globalThis.rateTurn=({'+fn+'}).rateTurn',ctx);
for(const [tas,bank] of [[100,25],[150,25],[120,30],[90,20],[180,35]]){
 ctx.inputs={tas,bank};ctx.outputs=[];ctx.rateTurn();
 const t=Math.tan(bank*Math.PI/180),rate=1091*t/tas,radius=tas*tas/(11.26*t)/6076.11549;
 const expected=[rate.toFixed(2)+'°/sec',(360/rate).toFixed(0)+' sec',radius.toFixed(2)+' NM',(2*radius).toFixed(2)+' NM'];
 assert.deepEqual(ctx.outputs,expected);
}
const url='https://www.pilot-desk.com/guides/turn-radius-rate.html';
const html=fs.readFileSync('guides/turn-radius-rate.html','utf8');
const built=fs.readFileSync('dist/guides/turn-radius-rate.html','utf8');
for(const [label,body] of [['source',html],['built',built]]){
 assert.match(body,/Turn radius \(ft\) = TAS² ÷ \(11\.26 × tan\(bank angle\)\)/);
 assert.match(body,/Turn rate \(°\/sec\) = 1,091 × tan\(bank angle\) ÷ TAS/);
 assert.match(body,/1,905 ft \(0\.31 NM\)/);assert.match(body,/5\.09°\/sec/);
 assert.match(body,/71 seconds/);assert.match(body,/0\.63 NM/);
 assert.match(body,/zero bank the ideal turn rate is zero and there is no finite turn radius/);
 assert.match(body,/id="standard-rate-turn"/);assert.match(body,/faa-h-8083-25c\.pdf#page=136/);
 assert.ok(body.indexOf('Training model only.')<body.indexOf('Open Aircraft Turn Calculator'),label+' safety warning is below CTA');
 assert.ok(body.indexOf('interactive calculator requires an account')<body.indexOf('Open Aircraft Turn Calculator'));
 assert.match(body,/rel="canonical" href="https:\/\/www\.pilot-desk\.com\/guides\/turn-radius-rate\.html"/);
 const articles=[...body.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map(a=>JSON.parse(a[1])).filter(a=>a['@type']==='Article');
 assert.ok(articles.length>0);for(const a of articles)assert.equal(a.dateModified,'2026-12-26');
}
for(const path of ['sitemap.xml','sitemap-core.xml','dist/sitemap.xml']){
 const xml=fs.readFileSync(path,'utf8');
 assert.ok(xml.includes('<loc>'+url+'</loc><lastmod>2026-12-26</lastmod>'),path+' missing correct revision date');
}
const thematic=fs.readFileSync('dist/sitemap-core.xml','utf8');
const row=thematic.match(/<url><loc>https:\/\/www\.pilot-desk\.com\/guides\/turn-radius-rate\.html<\/loc>(.*?)<\/url>/)?.[1];
assert.notEqual(row,undefined,'thematic sitemap must still discover the guide');
if(row.includes('<lastmod>'))assert.equal(row,'<lastmod>2026-12-26</lastmod>');
// Cross-check dimensional relationship independently using SI gravity.
const v=100*1852/3600,b=25*Math.PI/180;const meters=v*v/(9.80665*Math.tan(b));
assert.ok(Math.abs(meters/0.3048-1905)/1905<0.005);
assert.ok(Math.abs(9.80665*Math.tan(b)/v*180/Math.PI-5.09)<0.02);
console.log('Turn guide: exact source and built formulas, independent SI check, five actual-engine cases, public example and safety before calculator, preserved fragment and dates verified.');
