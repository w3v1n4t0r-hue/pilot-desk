import fs from 'node:fs';

const failures=[];
const check=(ok,msg)=>{if(!ok)failures.push(msg)};
const read=p=>fs.readFileSync(p,'utf8');

const guides=read('guides.html');
const weather=read('guides/aviation-weather-reference.html');
const nav=read('guides/navigation-reference.html');
const perf=read('guides/aircraft-performance-reference.html');
const conv=read('guides/aviation-conversions.html');
check(conv.includes('id="quick-conversions"')&&conv.includes('aria-labelledby="quick-conversions"'),'Conversions hub should have an accessible quick reference chart');
const quickConversions=conv.split('<table class="pd-conversion-quick-table"')[1]?.split('</table>')[0]||'';
for(const tool of ['speed','distance','temperature','pressure','volume','weight','vertical-speed']){
 check(quickConversions.includes('/calculators/'+tool+'-conversion/'),'Quick chart missing direct converter: '+tool);
}
check((quickConversions.match(/data-conversion=/g)||[]).length===7,'Quick chart must present seven unit categories');
check(conv.indexOf('Unit conversions do not change airspeed type or turn fuel volume into mass')<conv.indexOf('id="quick-conversions"')&&conv.includes('Unit conversions do not change airspeed type or turn fuel volume into mass'),'Quick chart must distinguish units from quantities before factors');

const e6b=read('e6b-flight-computer.html');
const multi=read('guides/multiengine-checkride-study-guide.html');
const calcGen=read('scripts/generate-calculator-pages.mjs');
const css=read('assets/experience.css');

for(const href of [
 '/guides/aviation-weather-reference.html',
 '/guides/navigation-reference.html',
 '/guides/aircraft-performance-reference.html',
 '/e6b-flight-computer.html',
 '/guides/aviation-conversions.html',
 '/guides/multiengine-checkride-study-guide.html'
]) check(guides.includes(`href="${href}"`),`Guides hub missing topic hub link: ${href}`);

check(guides.includes('Pick the subject you are working on.')&&guides.includes('BY SUBJECT'),'Guides hub subject-first framing missing');
check(guides.includes('<img src="/assets/icon.svg"'),'Guides hub must use official PilotDesk logo');
check(!guides.includes('viewBox="0 0 64 40"'),'Retired Guides hub airplane logo returned');

const wbPath='/calculators/weight-balance-builder/';
const wbUrl='https://www.pilot-desk.com'+wbPath;
for(const file of ['aircraft-performance-reference','maneuvering-speed-weight','weight-balance-envelope']){
 const article=read('guides/'+file+'.html');
 check(article.includes('href="'+wbPath+'"'),file+' guide is missing the canonical Weight & Balance Builder link');
 check(!article.includes('href="/weight-balance.html"'),file+' guide links to the legacy Weight & Balance URL');
}
const wbRewrite=JSON.parse(read('cloudflare-routes.json')).rewrites.find(rule=>rule.source===wbPath);
check(wbRewrite?.destination==='/weight-balance.html','Cloudflare must serve the builder content at its canonical URL');
check(read('weight-balance.html').includes('rel="canonical" href="'+wbUrl+'"'),'Builder page canonical disagrees with guide links');

const clusterChecks=[
 ['weather',weather,['/calculators/density-altitude/','/calculators/pressure-altitude/','/calculators/crosswind/','/training/instrument-rating.html']],
 ['navigation',nav,['/calculators/wind-triangle/','/calculators/time-speed-distance/','/route-planner.html','/training/private-pilot.html']],
 ['performance',perf,['/calculators/density-altitude/','/calculators/climb-gradient/','/calculators/glide-range/',wbPath,'/guides/poh-performance-chart-interpolation.html']],
 ['conversions',conv,['/calculators/speed-conversion/','/calculators/pressure-conversion/','/calculators/weight-conversion/','/e6b-flight-computer.html']],
 ['e6b',e6b,['/guides/wind-triangle.html','/calculators/wind-triangle/','/calculators/fuel-required/','/guides/pilot-math-formulas.html']],
 ['multi',multi,['/guides/vmc-vs-vyse.html','/guides/critical-engine-multiengine.html','/guides/single-engine-climb-performance.html','/training/multiengine.html']]
];
for(const [name,html,links] of clusterChecks){
 for(const href of links)check(html.includes(`href="${href}"`),`${name} cluster missing contextual link: ${href}`);
}

for(const mapping of [
 "'Atmosphere & Weather':['/guides/aviation-weather-reference.html'",
 "'Performance':['/guides/aircraft-performance-reference.html'",
 "'Navigation':['/guides/navigation-reference.html'",
 "'Conversions':['/guides/aviation-conversions.html'",
 "'Flight Planning':['/e6b-flight-computer.html'"
]) check(calcGen.includes(mapping),`Calculator generator lost category → hub route: ${mapping}`);

// The critical-engine entry should lead directly into its complete PAST explanation.
const critical=read('guides/critical-engine-multiengine.html'),past=read('guides/past-critical-engine.html');
const answer=critical.match(/<p data-pd-critical-answer>(.*?)<\/p>/s)?.[1]||'';
const comparison=critical.match(/<p data-pd-critical-comparison>(.*?)<\/p>/s)?.[1]||'';
const next=critical.match(/<p data-pd-critical-next>(.*?)<\/p>/s)?.[1]||'';
check(/clockwise.*positive angle of attack.*longer thrust arm/s.test(answer),'Critical engine must qualify the first-answer geometry');
check(next.includes('href="/guides/past-critical-engine.html"'),'Critical-engine entry must link directly to PAST');
check(past.includes('href="/guides/critical-engine-multiengine.html"'),'PAST must retain its return link to the critical-engine entry');
check(critical.indexOf('data-pd-critical-answer')<critical.indexOf('class="safety-strip"')&&critical.indexOf('class="safety-strip"')<critical.indexOf('data-pd-critical-next')&&critical.indexOf('data-pd-critical-next')<critical.indexOf('<h2>'),'Critical-engine answer and safety caveat must precede the next lesson');
check(/positive angle of attack.*equal thrust.*not an aircraft performance calculation/s.test(comparison),'Critical-engine comparison must retain its assumptions');
check(critical.includes('14_afh_ch13.pdf#page=24'),'Critical-engine comparison must cite FAA Figure 13-12');

check(css.includes('.pd-seo-topic-grid'),'Topic-hub visual system missing');
check(css.includes('.pd-topic-links'),'Contextual internal-link styling missing');
check(css.includes('@media(max-width:560px)'),'Topic links mobile guard missing');

if(failures.length){
 console.error(`Internal SEO architecture checks failed with ${failures.length} issue(s):`);
 failures.forEach(x=>console.error(' - '+x));
 process.exit(1);
}
console.log('Internal SEO architecture checks passed: calculator → hub routes, topic hubs, contextual calculator/training links, multi-engine cluster, branding, and mobile navigation verified.');
