import fs from 'node:fs';
import path from 'node:path';

// Audit the built public files after shared-shell metadata has been applied.
const auditRoot=fs.existsSync('dist')?'dist':'.';
const skip=new Set(['node_modules','.astro-public','.git']);
if(auditRoot==='.')skip.add('dist');
const files=[];
function walk(dir){
  for(const ent of fs.readdirSync(dir,{withFileTypes:true})){
    if(skip.has(ent.name))continue;
    const p=path.join(dir,ent.name);
    if(ent.isDirectory())walk(p);
    else if(ent.isFile()&&ent.name.endsWith('.html'))files.push(p.replaceAll('\\','/').replace(/^\.\//,''));
  }
}
walk(auditRoot);

const grab=(h,a,b)=>((h.match(a)||h.match(b)||[])[1]||'').replace(/\s+/g,' ').replace(/<[^>]+>/g,'').trim();
const meta=(h,name)=>{
  const tags=[...h.matchAll(/<meta\b[^>]*>/gi)].map(x=>x[0]);
  for(const tag of tags){
    const n=(tag.match(/\bname\s*=\s*"([^"]*)"/i)||tag.match(/\bname\s*=\s*'([^']*)'/i)||[])[1];
    if(String(n||'').toLowerCase()!==name.toLowerCase())continue;
    return ((tag.match(/\bcontent\s*=\s*"([^"]*)"/i)||tag.match(/\bcontent\s*=\s*'([^']*)'/i)||[])[1]||'').replace(/\s+/g,' ').trim();
  }
  return '';
};
const rows=files.map(file=>{
 const h=fs.readFileSync(file,'utf8');
 return {
  file:path.relative(auditRoot,file).replaceAll('\\','/'),h,
  title:grab(h,/<title>([^<]*)<\/title>/i,/$a/),
  desc:meta(h,'description'),
  canonical:grab(h,/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i,/<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i),
  robots:meta(h,'robots'),
  h1:grab(h,/<h1[^>]*>([\s\S]*?)<\/h1>/i,/$a/),
  ogTitle:/property=["']og:title["']/i.test(h),
  ogDesc:/property=["']og:description["']/i.test(h),
  jsonLd:/application\/ld\+json/i.test(h)
 };
});

const exempt=new Set(['404.html','offline.html']);
const indexable=rows.filter(r=>!exempt.has(r.file)&&!/noindex/i.test(r.robots||''));
const failures=[],warnings=[];
const fail=(r,msg)=>failures.push(`${r.file}: ${msg}`);
const warn=(r,msg)=>warnings.push(`${r.file}: ${msg}`);

for(const r of indexable){
 if(!r.title)fail(r,'missing <title>');
 if(!r.desc)fail(r,'missing meta description');
 if(!r.canonical)fail(r,'missing canonical');
 else if(!r.canonical.startsWith('https://www.pilot-desk.com/'))fail(r,'canonical is not on canonical www host');
 if(!r.robots)fail(r,'missing robots directive');
 if(!r.h1)fail(r,'missing H1');
 if(r.title&&(r.title.length<20||r.title.length>70))warn(r,`title length ${r.title.length}`);
 if(r.desc&&(r.desc.length<70||r.desc.length>180))warn(r,`description length ${r.desc.length}`);
 if(!r.ogTitle)warn(r,'no static og:title (runtime SEO may supply it)');
 if(!r.ogDesc)warn(r,'no static og:description (runtime SEO may supply it)');
}

function duplicates(key){
 const map=new Map();
 for(const r of indexable){
  const v=String(r[key]||'').toLowerCase().trim();if(!v)continue;
  const a=map.get(v)||[];a.push(r.file);map.set(v,a);
 }
 return [...map.entries()].filter(([,a])=>a.length>1);
}
for(const [v,paths] of duplicates('title'))failures.push(`duplicate title: ${paths.join(', ')} :: ${v}`);
for(const [v,paths] of duplicates('desc'))failures.push(`duplicate description: ${paths.join(', ')} :: ${v}`);

const stale=[
 /paid plans are being prepared now/i,
 /billing is not live yet/i,
 /no card is collected yet/i,
 /product target, not a charge today/i
];
for(const r of rows)for(const re of stale)if(re.test(r.h))fail(r,`stale monetization copy matches ${re}`);


const sitemap=fs.readFileSync('sitemap-core.xml','utf8');
for(const route of [
 'https://www.pilot-desk.com/pricing.html',
 'https://www.pilot-desk.com/for-flight-schools.html',
 'https://www.pilot-desk.com/flight-training.html',
 'https://www.pilot-desk.com/aircraft.html',
 'https://www.pilot-desk.com/planner.html',
 'https://www.pilot-desk.com/tools.html'
]) if(!sitemap.includes('<loc>'+route+'</loc>')) failures.push('sitemap-core.xml: missing changed SEO route '+route);

// Push-time IndexNow reads checked-in sitemaps; compare them with the generated
// public sitemap so new indexable routes don't silently miss the push submission.
if(fs.existsSync('dist/sitemap-auto.xml')){
 const locations=xml=>[...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match=>match[1].trim());
 const built=new Set(locations(fs.readFileSync('dist/sitemap-auto.xml','utf8')));
 const repo=new Set(fs.readdirSync('.').filter(name=>/^sitemap.*\.xml$/.test(name))
  .map(name=>fs.readFileSync(name,'utf8')).filter(xml=>/<urlset\b/.test(xml))
  .flatMap(locations).filter(url=>url.startsWith('https://www.pilot-desk.com/')));
 for(const url of built)if(!repo.has(url))failures.push('IndexNow push sitemap missing '+url);
 for(const url of repo)if(!built.has(url))failures.push('IndexNow push sitemap includes a noncanonical or retired URL '+url);
}

const pricing=rows.find(r=>r.file==='pricing.html');
if(pricing){
 for(const phrase of ['PilotDesk Pro','$5','FREE INSTRUCTOR RESOURCES','School accounts, student dashboards, and shared-aircraft libraries are not offered.'])if(!pricing.h.includes(phrase))fail(pricing,`pricing page missing current plan signal: ${phrase}`);
 if(!pricing.jsonLd)fail(pricing,'pricing page missing JSON-LD');
}

console.log(`Full SEO audit: ${rows.length} HTML pages; ${indexable.length} indexable; ${rows.length-indexable.length} noindex/exempt.`);
if(warnings.length){console.log(`SEO warnings (${warnings.length}):`);for(const x of warnings.slice(0,120))console.log(' - '+x);if(warnings.length>120)console.log(` - … ${warnings.length-120} more warnings`)}
if(failures.length){console.error(`SEO audit failed with ${failures.length} issue(s):`);for(const x of failures)console.error(' - '+x);process.exit(1)}
console.log('Full-site SEO audit PASS: titles, descriptions, canonicals, robots, H1s, duplicates, current monetization language, and pricing signals verified.');
