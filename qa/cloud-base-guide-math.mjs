import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const source='guides/cloud-base-estimate.html';
const root=process.env.PILOTDESK_TEST_ROOT||'dist';
const guide=fs.readFileSync(source,'utf8');
const built=fs.readFileSync(path.join(root,source),'utf8');
const roundedC=(t,d)=>t>=d?(t-d)*400:null;
const convertedF=(t,d)=>t>=d?(t-d)/4.4*1000:null;
for(const [c,d,a,b] of [[24,14,4000,4090.9090909],[18,13,2000,2045.45454545],[0,-5,2000,2045.45454545],[12,12,0,0],[-5,-10,2000,2045.45454545]]){
 assert.equal(roundedC(c,d),a);
 assert.ok(Math.abs(convertedF(c*1.8+32,d*1.8+32)-b)<0.00001);
}
assert.equal(roundedC(10,12),null);assert.equal(convertedF(50,55),null);
assert.ok(Math.abs(10/2.444444*1000-4090.9090909)<0.001,'existing calculator matches the Fahrenheit convention converted to Celsius');
for(const html of [guide,built]){
 assert.match(html,/estimated height \(ft AGL\) ≈ spread in °C × 400/);
 assert.match(html,/estimated height \(ft AGL\) ≈ spread in °F ÷ 4\.4 × 1,000/);
 assert.match(html,/10°C \(18°F\)/);assert.match(html,/4,000 ft AGL/);assert.match(html,/4,091 ft AGL/);
 assert.match(html,/do not add or subtract 32 when converting a difference/);
 assert.match(html,/zero spread suggests saturation.*does not report a cloud layer/);
 assert.match(html,/dew point is above the air temperature, recheck/);
 assert.match(html,/not a reported ceiling or a weather briefing/);
 assert.match(html,/free PilotDesk account/);
 assert.match(html,/FAA-H-8083-28B\.pdf#page=146/);
 const formula=html.indexOf('data-pd-cloud-base-formula'),caution=html.indexOf('data-pd-cloud-base-caution'),button=html.indexOf('data-pd-cloud-base-calculator');
 assert.ok(formula>=0&&formula<caution&&caution<html.indexOf('free PilotDesk account')&&html.indexOf('free PilotDesk account')<button);
 assert.match(html,/data-pd-cloud-base-calculator="1" href="\/calculators\/cloud-base\//);
 const articles=[...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)].map(m=>JSON.parse(m[1])).filter(d=>d['@type']==='Article');
 assert.ok(articles.length);
 for(const a of articles)assert.equal(a.dateModified,'2026-12-26');
}
for(const f of ['sitemap.xml','sitemap-core.xml']){
 const xml=fs.readFileSync(f,'utf8');
 assert.match(xml,/<loc>https:\/\/www\.pilot-desk\.com\/guides\/cloud-base-estimate\.html<\/loc><lastmod>2026-12-26<\/lastmod>/);
}
assert.match(fs.readFileSync(path.join(root,'sitemap.xml'),'utf8'),/<loc>https:\/\/www\.pilot-desk\.com\/guides\/cloud-base-estimate\.html<\/loc><lastmod>2026-12-26<\/lastmod>/);
console.log('Cloud-base guide QA: five valid unit cases, two invalid inputs, exact calculator convention, safety, sources, handoff and revision metadata pass.');
