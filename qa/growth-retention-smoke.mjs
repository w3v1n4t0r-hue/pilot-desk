import fs from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=p=>fs.readFileSync(p,'utf8');
const failures=[];const ok=(c,m)=>{if(!c)failures.push(m)};
const must=[
'assets/share-enhance.js','assets/experience.css','assets/design-tokens.css','assets/app-bootstrap.js','assets/global-nav.js','src/pages/index.astro','src/data/site.mjs','src/components/Header.astro','training/private-pilot.html','training/instrument-rating.html','training/commercial-pilot.html','training/multiengine.html','training/cfi.html','guides/crosswind-component-chart.html','guides/avgas-weight-per-gallon.html','guides/three-degree-descent-rate-chart.html','guides/cessna-172-glide-distance.html','guides/seminole-vmc-study.html','sitemap-retention.xml'
];
for(const p of must)ok(fs.existsSync(p),`Missing ${p}`);

const share=read('assets/share-enhance.js');
ok(share.includes('data-pd-share-card')||share.includes('pdShareCard'),'Share card missing');
ok(!share.includes('applyParams()'),'share-enhance must not duplicate calculator URL hydration');
ok(!share.includes("dataset.copyLink='1'"),'share-enhance must not add a second copy-link control');

const analytics=read('assets/analytics.js');
for(const n of ['Calculator Abandoned','Returning Visitor','External Visit'])ok(analytics.includes(n),`analytics missing ${n}`);
ok(analytics.includes('now-last<700'),'analytics event de-duplication missing');
const features=read('assets/features.js');
ok(features.includes('Pin tool')&&features.includes('★ Pinned'),'calculator pinning copy missing');
const ads=read('assets/ads.js');
ok(ads.includes("!isCalc")&&ads.includes("pilotdesk:calculated"),'ad loading does not protect calculator-first UX');

const bootstrap=read('assets/app-bootstrap.js');
for(const asset of ['/assets/navigation-core.js','/assets/global-nav.js','/assets/theme.js','/assets/errors.js','/assets/analytics.js','/assets/update.js'])ok(bootstrap.includes(asset),`streamlined bootstrap missing ${asset}`);
ok(!bootstrap.includes('/assets/navigation-data.js')&&!bootstrap.includes('/assets/flight-store.js'),'streamlined bootstrap must not eagerly load full navigation data or saved-flight storage');
for(const retired of ['/assets/context-widget.js','/assets/growth-suite.js','/assets/sticky-app.js','/assets/avionics-command.js','/assets/home-command-center.js'])ok(!bootstrap.includes(retired),`retired competing retention/UI layer returned: ${retired}`);
ok(bootstrap.includes("if(calc||['/route-planner.html','/weight-balance.html','/weather.html','/e6b-flight-computer.html'].includes(path))load('/assets/features.js')")&&bootstrap.includes("load('/assets/pilotdesk-plus.js')"),'calculator retention enhancements must stay route-scoped');
ok(bootstrap.includes('isAstroNative')&&bootstrap.includes("if(!isAstroNative)load('/assets/experience.js')"),'native Astro pages must not be rebuilt by the legacy experience runtime');
ok(!bootstrap.includes('pd-ui-booting')&&!bootstrap.includes('visibility:hidden'),'retention UI must not hide static content behind a first-paint gate');

const home=read('src/pages/index.astro');
const siteData=read('src/data/site.mjs');
const header=read('src/components/Header.astro');
for(const s of ['<HeroPrototype />','<HomePlans />'])ok(home.includes(s),`Astro homepage missing discovery structure ${s}`);
for(const s of ['Plan a Flight','Use a Calculator','Study for a Written','Play Daily'])ok(siteData.includes(s),`Astro homepage action data missing ${s}`);
for(const href of ['/route-planner.html','/tools.html','/written-prep.html','/daily/'])ok(siteData.includes(href),`homepage action data missing ${href}`);
ok(siteData.includes("['/daily/', 'Daily challenge'")&&siteData.includes("['/written-prep.html', 'Written Prep'"),'shared Learn navigation must keep Daily and Written Prep discoverable');
ok(header.includes('navSections.map')&&header.includes('data-pd-astro-shell'),'shared Astro header must render the canonical navigation model');

const experience=read('assets/experience.css');
for(const s of ['.pd-home-actions{','.pd-popular-grid{','.pd-home-section{','.pd-home-action{','@media(max-width:800px)','@media(max-width:480px)','min-height:44px'])ok(experience.includes(s),`current homepage experience missing ${s}`);
const tokens=read('assets/design-tokens.css');
for(const s of ['--bg:#050607','--panel:#0c1014','--text:#f2f3f3','--accent:#6faed1','body:before{','animation:none'])ok(tokens.includes(s),`current design-token/motion layer missing ${s}`);

const manifest=JSON.parse(read('site.webmanifest'));
ok(manifest.start_url==='/', 'PWA should open at dashboard/home');
ok(manifest.shortcuts?.some(x=>x.url==='/flight-training.html'),'PWA training shortcut missing');
ok(manifest.shortcuts?.some(x=>x.url==='/?search=1'),'PWA search shortcut missing');
const robots=read('robots.txt');ok(robots.includes('sitemap-retention.xml'),'robots.txt missing retention sitemap');
const submit=read('scripts/submit-indexnow.py');ok(submit.includes("glob('sitemap*.xml')"),'IndexNow should collect all sitemap files');

const sourcePages=[...must.filter(p=>p.endsWith('.html')),'flight-training.html','for-flight-schools.html'];
for(const p of sourcePages){const h=read(p);ok((h.match(/<h1\b/g)||[]).length===1,`${p} must have one H1`);ok(/rel="canonical"/.test(h),`${p} missing canonical`);ok(/faa\.gov|current approved|exact aircraft POH\/AFM|controlling source/i.test(h),`${p} missing source/verification language`);ok(!/\b(seamless|effortless|powerful|game-changing|revolutionary|unlock|elevate)\b/i.test(h),`${p} contains marketing/AI-ish filler`)}
const schoolPage=read('for-flight-schools.html');
const packMarkup=schoolPage.match(/<section data-pd-resource-pack>[\s\S]*?<\/section>/)?.[0]||'';
const schoolScript='assets/school-resource-pack.js';
const worksheet='/training/cross-country-navlog.html';
const cardPaths=markup=>[...markup.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*data-school-pack-link\b[^>]*>/g)].map(match=>match[1]);
const packPaths=cardPaths(packMarkup);
const linkedPaths=cardPaths(schoolPage);
const expectedSchoolLinks=[worksheet,'/guides/pilot-math-cheat-sheet.html','/daily/','/e6b-flight-computer.html','/calculators/crosswind/','/calculators/density-altitude/','/flight-training.html','/embed.html'];
ok(expectedSchoolLinks.every(url=>linkedPaths.filter(path=>path===url).length===1),'school pack must keep every existing resource and the guest worksheet exactly once');
if(fs.existsSync('dist/for-flight-schools.html')) {
  const builtSchool=read('dist/for-flight-schools.html');
  const builtScript=builtSchool.match(/src="(\/assets\/school-resource-pack\.[0-9a-f]+\.js)"/)?.[1];
  ok(builtScript&&fs.existsSync('dist'+builtScript),'release must load the fingerprinted clipboard script, not leave a dead button');
}
ok(schoolPage.includes(`src="/${schoolScript}"`)&&fs.existsSync(schoolScript),'flight-school resource pack must load its own clipboard script');
ok(packPaths.filter(path=>path===worksheet).length===1,'flight-school resource pack must link once to the guest worksheet');
ok(/data-school-pack-controls hidden/.test(packMarkup)&&/data-school-pack-status role="status"/.test(packMarkup),'school-pack clipboard UI must hide until supported and announce its result');
if(fs.existsSync(schoolScript)) {
  for(const mode of ['available','denied','missing']) {
    const links=linkedPaths.map(href=>({href,getAttribute:name=>name==='href'?href:null,querySelector:()=>null,textContent:href}));
    const packLinks=links.filter(link=>packPaths.includes(link.href));
    const writes=[];
    let click;
    const status={textContent:''};
    const button={addEventListener:(event,handler)=>{if(event==='click')click=handler;}};
    const controls={hidden:true,querySelector:selector=>selector==='[data-copy-school-pack]'?button:selector==='[data-school-pack-status]'?status:null};
    const pack={querySelector:selector=>selector==='[data-school-pack-controls]'?controls:null,querySelectorAll:()=>packLinks,contains:link=>packLinks.includes(link)};
    const clipboard=mode==='missing'?undefined:{writeText:async text=>{if(mode==='denied')throw new Error('Permission denied');writes.push(text);}};
    runInNewContext(read(schoolScript),{URL,navigator:{clipboard},document:{querySelector:()=>pack,querySelectorAll:()=>links}});
    if(mode==='missing') {
      ok(controls.hidden&&!click,'copy button must stay hidden without clipboard support');
    } else {
      ok(!controls.hidden&&typeof click==='function','copy button must be functional when clipboard support is present');
      await click?.();
      if(mode==='available') {
        const urls=writes[0]?.split('\n').slice(1).map(row=>row.split(': ').at(-1))||[];
        const canonical=path=>`https://www.pilot-desk.com${path}`;
        ok(writes.length===1&&urls.length===linkedPaths.length&&linkedPaths.every(path=>urls.includes(canonical(path)))&&urls.filter(url=>url===canonical(worksheet)).length===1,'copied school pack must include each canonical resource URL, including the guest worksheet');
        ok(status.textContent==='Resource links copied.','copy success must be announced');
      } else {
        ok(!writes.length&&status.textContent.includes('open and share each link'),'copy failure must leave a way to share links individually');
      }
    }
  }
}
const c172=read('guides/cessna-172-glide-distance.html');ok(c172.includes('noindex,follow')&&c172.includes('/guides/glide-range.html#aircraft-data'),'C172 fallback must send readers to the consolidated aircraft-data section');
const glideSource=read('guides/glide-range.html');ok(glideSource.includes('id="aircraft-data"')&&glideSource.includes('not Cessna performance data'),'consolidated guide must distinguish hypothetical math from aircraft performance');
const avgas=read('guides/avgas-weight-per-gallon.html');ok(avgas.includes('6.01 lb per U.S. gallon at 59°F'),'Avgas guide standard value/source note missing');
const descent=read('guides/three-degree-descent-rate-chart.html');ok(descent.includes('120 kt')&&descent.includes('637 fpm')&&descent.includes('600 fpm'),'3-degree chart regression value missing');

const sw=read('sw.js');
const swVersion=Number(sw.match(/CACHE='pilotdesk-v(\d+)'/)?.[1]||0);
ok(swVersion>=38,'service worker cache version is behind the offline reliability release');
ok(sw.includes("importScripts('/assets/offline-precache.js')")&&sw.includes('...GENERATED_CALCULATORS'),'service worker must consume the generated calculator offline manifest');
for(const s of ['/assets/experience.css','/assets/pilotdesk-navigation-2026.css','/assets/design-tokens.css','/assets/navigation-core.js','/assets/global-nav.js'])ok(sw.includes(s),`service worker missing current shared asset ${s}`);
ok(!sw.includes("'/assets/navigation-data.js'")&&!sw.includes("'/assets/flight-store.js'"),'service worker calculator core must stay free of full navigation and saved-flight payloads');
ok(sw.includes('migrateCalculatorEntries')&&sw.includes('networkOnlyPath'),'service worker must preserve calculator caches while keeping live APIs network-only');

if(failures.length){console.error(`Growth + retention check failed (${failures.length})`);for(const x of failures)console.error(' - '+x);process.exit(1)}
console.log('Growth + retention smoke check passed: native Astro discovery, Daily/Written Prep/account retention paths, responsive shared UI, SEO discovery, school resource sharing, and deterministic offline coverage remain intact without retired shell layers.');
