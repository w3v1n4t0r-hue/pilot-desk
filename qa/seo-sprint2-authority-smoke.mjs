import fs from 'node:fs';
const read=p=>fs.readFileSync(p,'utf8');
const failures=[];const check=(ok,msg)=>{if(!ok)failures.push(msg)};

const e6b=read('e6b-flight-computer.html');
const math=read('guides/pilot-math-formulas.html');
const multi=read('guides/multiengine-checkride-study-guide.html');
const weather=read('weather.html');
const cfi=read('for-cfis.html');
const sitemap=read('sitemap.xml');

check(e6b.includes('Free online E6B calculator and flight computer'),'E6B exact-intent description missing');
check(e6b.includes('E6B ONLINE SEARCH SHORTCUTS'),'E6B shortcut cluster missing');
for(const href of ['/calculators/wind-triangle/','/calculators/time-speed-distance/','/calculators/fuel-required/','/guides/pilot-math-formulas.html'])
  check(e6b.includes(`href="${href}"`),'E6B cluster missing '+href);

check(math.includes('Free pilot math formulas and aviation cheat sheet'),'Pilot math CTR description missing');
check(math.includes('MOST-USED PILOT FORMULAS'),'Pilot math formula cluster missing');
check(math.includes('data-pd-pilot-math-faq'),'Pilot math FAQ schema missing');
for(const href of ['/calculators/time-speed-distance/','/calculators/crosswind/','/calculators/density-altitude/','/calculators/moment-cg/'])
  check(math.includes(`href="${href}"`),'Pilot math cluster missing '+href);

check(multi.includes('Multi-Engine Checkride Study Guide: VMC, VYSE & Engine-Out | PilotDesk'),'Multi-engine authority title missing');
check(multi.includes('ENGINE-OUT STUDY ORDER'),'Engine-out study sequence missing');
check(multi.includes('data-pd-multi-faq'),'Multi-engine FAQ schema missing');
for(const href of ['/guides/vmc-vs-vyse.html','/guides/critical-engine-multiengine.html','/guides/zero-sideslip-multiengine.html','/guides/feathering-vs-windmilling-propeller.html','/guides/single-engine-climb-performance.html'])
  check(multi.includes(`href="${href}"`),'Multi-engine hub missing '+href);

for(const page of [
 'guides/vmc-vs-vyse.html','guides/feathering-vs-windmilling-propeller.html',
 'guides/critical-engine-multiengine.html','guides/zero-sideslip-multiengine.html',
 'guides/single-engine-climb-performance.html','guides/service-ceiling-vs-absolute-ceiling.html'
]) check(read(page).includes('/guides/multiengine-checkride-study-guide.html'),page+': missing authority backlink to multi-engine hub');

// Preserve the complete first answer, safety limit and meaningful next study destination.
const feather=read('guides/feathering-vs-windmilling-propeller.html');
const firstAnswer=feather.match(/<p data-pd-propeller-answer>(.*?)<\/p>/s)?.[1]||'';
const firstLimit=feather.match(/<p data-pd-propeller-limit>(.*?)<\/p>/s)?.[1]||'';
const nextStudy=feather.match(/<p data-pd-propeller-next>(.*?)<\/p>/s)?.[1]||'';
check(/Windmilling:.*airflow.*creating drag.*Feathered:.*reduces that drag/s.test(firstAnswer),'Feathering comparison must answer both parts first');
check(/does not guarantee a climb.*POH\/AFM/s.test(firstLimit),'Feathering first answer must retain the performance/procedure limitation');
check(nextStudy.includes('href="/guides/single-engine-climb-performance.html"'),'Feathering first answer missing relevant follow-up');
check(feather.indexOf('data-pd-propeller-answer')<feather.indexOf('data-pd-propeller-limit')&&feather.indexOf('data-pd-propeller-limit')<feather.indexOf('data-pd-propeller-next')&&feather.indexOf('data-pd-propeller-next')<feather.indexOf('<h2>'),'Feathering answer, limit and study link must precede details in that order');
check(feather.includes('14_afh_ch13.pdf#page=5'),'Feathering needs a precise FAA drag figure citation');

check(weather.includes('/guides/aviation-weather-reference.html'),'Weather lookup must link to its weather reference');
const weatherReference=read('guides/aviation-weather-reference.html');
for(const href of ['/guides/crosswind-component.html','/guides/density-altitude.html','/calculators/isa-temperature/'])
  check(weatherReference.includes(href),'Weather reference missing related explanation or tool: '+href);
check(!weather.includes('data-pd-core-depth'),'Weather lookup must keep long-form teaching in its reference guide');
check(cfi.includes('REFERENCE HANDOFFS')&&cfi.includes('/guides/pilot-math-formulas.html')&&cfi.includes('/guides/multiengine-checkride-study-guide.html'),'CFI referral path missing Sprint 2 study clusters');

for(const path of [
 'e6b-flight-computer.html','for-cfis.html','guides/critical-engine-multiengine.html',
 'guides/crosswind-component.html','guides/density-altitude.html','guides/feathering-vs-windmilling-propeller.html',
 'guides/multiengine-checkride-study-guide.html','guides/pilot-math-formulas.html',
 'guides/single-engine-climb-performance.html','guides/service-ceiling-vs-absolute-ceiling.html',
 'guides/vmc-vs-vyse.html','guides/zero-sideslip-multiengine.html','weather.html'
]) {
 const marker='https://www.pilot-desk.com/'+path+'</loc><lastmod>';
 const start=sitemap.indexOf(marker);
 const lastmod=start<0?'':sitemap.slice(start+marker.length,start+marker.length+10);
 check(/^\d{4}-\d{2}-\d{2}$/.test(lastmod),path+': sitemap entry missing or lastmod is invalid');
}

if(failures.length){
 console.error('SEO Sprint 2 authority checks failed ('+failures.length+')');
 failures.forEach(x=>console.error(' - '+x));
 process.exit(1);
}
console.log('SEO Sprint 2 authority checks passed: E6B/pilot-math, multi-engine engine-out, weather-performance, and CFI referral clusters are connected.');

