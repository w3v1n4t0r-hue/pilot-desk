import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const dist=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const index=fs.readFileSync(path.join(dist,'sitemap-index.xml'),'utf8');
const names=[...index.matchAll(/<loc>https:\/\/www\.pilot-desk\.com\/(sitemap[^<]*\.xml)<\/loc>/g)].map(m=>m[1]);
assert.ok(names.includes('sitemap.xml')&&names.includes('sitemap-auto.xml'));
assert.equal(names.length,new Set(names).size,'Distinct sitemap-index locations');
const locations=xml=>[...xml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/gi)].map(([,row])=>row.match(/<loc>\s*([^<]+?)\s*<\/loc>/i)?.[1]);
const main=fs.readFileSync(path.join(dist,'sitemap.xml'),'utf8');
assert.equal(main,fs.readFileSync('sitemap.xml','utf8'),'Canonical sitemap must retain authored date metadata exactly');
const all=new Set(),dates=new Map();
for(const name of names){
 const xml=fs.readFileSync(path.join(dist,name),'utf8');
 assert.ok(/<urlset\b/i.test(xml),'Expected URL set: '+name);
 const urls=locations(xml);
 assert.ok(urls.length&&urls.every(Boolean),'No lost or empty URL entries: '+name);
 if(name!=='sitemap-auto.xml'){
  const source=fs.readFileSync(name,'utf8');
  assert.deepEqual(urls,locations(source),'Preserve exact ordered URL membership: '+name);
  if(name!=='sitemap.xml'){
   assert.ok(!/<(?:\w+:)?lastmod\b/i.test(xml),'Thematic discovery map must not publish competing dates: '+name);
   assert.equal(xml,source.replace(/<lastmod\b[^>]*>[\s\S]*?<\/lastmod\s*>/gi,''),'No other thematic metadata or formatting changes: '+name);
  }
 }
 for(const u of urls)all.add(u);
 for(const [,row] of xml.matchAll(/<url\b[^>]*>([\s\S]*?)<\/url>/gi)){
  const u=row.match(/<loc>\s*([^<]+?)\s*<\/loc>/i)?.[1],m=row.match(/<lastmod>\s*([^<]+?)\s*<\/lastmod>/i)?.[1];
  if(!m)continue;
  if(dates.has(u))assert.equal(m,dates.get(u),'Conflicting lastmod for '+u);
  dates.set(u,m);
 }
}
const canonical=locations(fs.readFileSync(path.join(dist,'sitemap-auto.xml'),'utf8'));
assert.deepEqual([...all].sort(),[...new Set(canonical)].sort(),'Index still discovers exactly the auto canonical URL set');
for(const u of all)assert.ok(!/\/(?:metar-decoder|poh-chart-studio)(?:\.html|\/|$)/i.test(u),'Retired page cannot return');
// These significantly revised guides are reviewed together. The maintained
// sitemap date and available article metadata must agree on the revision.
const revisedGuides={
 'feathering-vs-windmilling-propeller':'2026-12-22',
 'critical-engine-multiengine':'2026-12-22',
 'hydroplaning-speed':'2026-12-22',
 'aviation-conversions':'2026-12-23',
 'accelerated-stall-load-factor':'2026-12-24',
 'wind-triangle':'2026-12-24',
 'vmc-vs-vyse':'2026-12-25',
 'cloud-base-estimate':'2026-12-25',
 'turn-radius-rate':'2026-12-26',
 'metar-taf':'2026-12-26'
};
for(const [slug,earliest] of Object.entries(revisedGuides)){
 const url='https://www.pilot-desk.com/guides/'+slug+'.html', modified=dates.get(url);
 assert.ok(modified&&/^\d{4}-\d{2}-\d{2}$/.test(modified)&&modified>=earliest,'Missing significant revision date: '+slug);
 const html=fs.readFileSync(path.join(dist,'guides',slug+'.html'),'utf8');
 const structured=[...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)].map(([,json])=>JSON.parse(json));
 const article=structured.find(d=>d['@type']==='Article');
 if(slug!=='aviation-conversions')assert.equal(article?.dateModified,modified,'Article revision date differs from canonical sitemap: '+slug);
 else assert.ok(structured.some(d=>d['@type']==='CollectionPage'),'Conversion reference remains a collection');
}
console.log('Sitemap date policy:',names.length,'maps,',all.size,'canonical locations,',dates.size,'single-source date values; exact membership and root metadata preserved.');
