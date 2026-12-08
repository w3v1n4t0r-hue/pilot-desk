import fs from 'node:fs';
import path from 'node:path';

const root=process.cwd();
const htmlFiles=[];
function walk(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){if(['.git','node_modules'].includes(e.name))continue;const p=path.join(dir,e.name);if(e.isDirectory())walk(p);else if(e.isFile()&&e.name.endsWith('.html'))htmlFiles.push(p)}}
walk(root);
const failures=[];
const manifest=JSON.parse(fs.readFileSync('site.webmanifest','utf8'));
const vercel=JSON.parse(fs.readFileSync('vercel.json','utf8'));

function localExists(url, file=''){
  let p=String(url).split('#')[0].split('?')[0];
  if(!p||p==='/'||p.startsWith('/api/')||p.startsWith('/_vercel/'))return true;
  if(!p.startsWith('/'))return true;
  if(p==='/calculators/weight-balance-builder'||p==='/calculators/weight-balance-builder/')return fs.existsSync('weight-balance.html');
  p=decodeURIComponent(p).replace(/^\//,'');
  const outputRoot=path.relative(root,file).split(path.sep)[0];
  if((/^assets\/[\w./-]+\.[0-9a-f]{12}\.(?:css|mjs|js)$/.test(p)||/^_astro\/[\w./-]+$/.test(p))&&['.astro-public','dist'].includes(outputRoot)){
    return fs.existsSync(path.join(root,outputRoot,p));
  }
  const candidates=[p,path.join(p,'index.html')];
  if(p.endsWith('.html')) candidates.push(path.join('src','pages',p.replace(/\.html$/,'.astro')));
  return candidates.some(x=>fs.existsSync(x));
}

for(const file of htmlFiles){
  const raw=fs.readFileSync(file,'utf8');
  const first1024=Buffer.from(raw,'utf8').subarray(0,1024).toString('utf8');
  if(!/<meta\s+[^>]*charset\s*=\s*["']?utf-8["']?[^>]*>/i.test(first1024)){
    failures.push(`${file}: missing UTF-8 charset declaration within first 1024 bytes`);
  }
  const ids=[...raw.matchAll(/\bid=["']([^"']+)["']/g)].map(m=>m[1]);
  const seen=new Set();for(const id of ids){if(seen.has(id))failures.push(`${file}: duplicate id ${id}`);seen.add(id)}
  for(const m of raw.matchAll(/\b(?:href|src)=["']([^"']+)["']/g)){
    const u=m[1];
    if(u.startsWith('/')&&!localExists(u,file))failures.push(`${file}: missing local target ${u}`);
  }
}
for(const s of manifest.shortcuts||[])if(!localExists(s.url))failures.push(`site.webmanifest: missing shortcut target ${s.url}`);
const sitemap=fs.readFileSync('sitemap.xml','utf8');
for(const m of sitemap.matchAll(/<loc>https:\/\/www\.pilot-desk\.com([^<]*)<\/loc>/g))if(!localExists(m[1]||'/'))failures.push(`sitemap.xml: missing target ${m[1]||'/'}`);

const retiredGuide='guides/pilot-seo-priority.html';
const publicGuide='guides/popular-aviation-tools.html';
if(fs.existsSync(retiredGuide))failures.push(`${retiredGuide}: retired internal SEO-named page must not exist`);
if(!fs.existsSync(publicGuide))failures.push(`${publicGuide}: public popular-tools guide is missing`);
else if(!/<meta\s+name="robots"\s+content="noindex,follow"/i.test(fs.readFileSync(publicGuide,'utf8')))failures.push(`${publicGuide}: duplicate tools directory page must be noindex`);
const redirect=(vercel.redirects||[]).find(r=>r.source==='/guides/pilot-seo-priority.html');
if(!redirect||redirect.destination!=='/tools.html'||redirect.permanent!==true){
  failures.push('vercel.json: retired pilot-seo-priority URL must permanently redirect to tools');
}
const growthSitemap=fs.readFileSync('sitemap-growth.xml','utf8');
if(sitemap.includes('pilot-seo-priority')||growthSitemap.includes('pilot-seo-priority'))failures.push('sitemaps: retired pilot-seo-priority URL is still indexed');
if(sitemap.includes('https://www.pilot-desk.com/guides/popular-aviation-tools.html'))failures.push('sitemap.xml: noindex popular-aviation-tools URL is listed');
if(growthSitemap.includes('https://www.pilot-desk.com/guides/popular-aviation-tools.html'))failures.push('sitemap-growth.xml: noindex popular-aviation-tools URL is listed');

const retiredStudio='poh-chart-studio';
const studioOutputs=['poh-chart-studio.html','poh-chart-studio/index.html','assets/poh-chart-studio.js'];
for(const dir of ['.','.astro-public','dist']){
  if(!fs.existsSync(dir))continue;
  for(const file of studioOutputs)if(fs.existsSync(path.join(dir,file)))failures.push(`${dir}/${file}: retired chart studio still ships`);
  const assets=path.join(dir,'assets');
  if(fs.existsSync(assets)&&fs.readdirSync(assets).some(f=>f.startsWith(retiredStudio+'.')))failures.push(`${dir}: retired chart studio asset is still published`);
  for(const name of fs.readdirSync(dir).filter(f=>/^sitemap.*\.xml$/.test(f))){
    if(fs.readFileSync(path.join(dir,name),'utf8').includes(retiredStudio))failures.push(`${dir}/${name}: retired chart studio is listed`);
  }
}
for(const file of [...htmlFiles,'assets/navigation-core.js','assets/navigation-data.js','assets/navigation-search.js','assets/inventory-data.js','assets/growth-suite.js','assets/aircraft-profile-hub.js','assets/aircraft-training.js','llms.txt']){
  if(fs.readFileSync(file,'utf8').includes('/'+retiredStudio))failures.push(`${file}: still links to retired chart studio`);
}
for(const f of ['guides/poh-performance-chart-interpolation.html','guides/aircraft-performance-reference.html','assets/aircraft-performance-core.js','assets/route-performance.js']){
  if(!fs.existsSync(f))failures.push(`${f}: adjacent performance content must remain`);
}

if(failures.length){console.error(`Site integrity failed with ${failures.length} issue(s):`);for(const x of failures.slice(0,100))console.error(' - '+x);process.exit(1)}
console.log(`Site integrity passed: ${htmlFiles.length} HTML pages, UTF-8 declarations, local links/assets, duplicate IDs, manifest shortcuts, sitemap targets, and retired-URL protections checked.`);
