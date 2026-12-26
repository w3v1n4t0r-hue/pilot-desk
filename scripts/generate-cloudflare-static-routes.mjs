import fs from 'node:fs';
import path from 'node:path';
import routes from '../cloudflare-routes.json' with { type:'json' };

// Cloudflare charges Worker invocations, but not direct static asset matches.
// Keep the existing .html and directory URL contract with html_handling:none.
// Explicit proxies are resolved in the static router without running the Worker.
const dist = path.resolve('dist');
const wrangler = JSON.parse(fs.readFileSync('wrangler.jsonc','utf8'));
if (wrangler.assets.html_handling !== 'none' || wrangler.assets.not_found_handling !== '404-page' ||
    JSON.stringify(wrangler.assets.run_worker_first) !== JSON.stringify(['/api','/api/*'])) {
  throw new Error('Cloudflare static routing must run the Worker first only for API paths.');
}
const publicPath = file => '/' + path.relative(dist, file).split(path.sep).join('/');
function walk(dir) {
  return fs.readdirSync(dir, {withFileTypes:true}).flatMap(entry => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(file) : [file];
  });
}
const files = walk(dist);
const assetPaths = new Set(files.map(publicPath));
const rules = new Map();
function add(source, destination, code) {
  if (source === '/api' || source.startsWith('/api/')) throw new Error('API must stay in the Worker');
  if (rules.has(source)) throw new Error('Duplicate static route: ' + source);
  if (code === 200 && !assetPaths.has(destination)) throw new Error('Missing static target: ' + destination);
  rules.set(source, `${source} ${destination} ${code}`);
}
for (const { source, destination, permanent } of routes.redirects) {
  add(source, destination, permanent ? 308 : 302);
}
for (const { source, destination } of routes.rewrites) {
  if (!source.startsWith('/api/') && !source.includes(':')) add(source, destination, 200);
}
for (const target of [...assetPaths].filter(file => /\/index\.html$/.test(file)).sort()) {
  const directory = target.slice(0, -'index.html'.length);
  if (!rules.has(directory)) add(directory, target, 200);
  // Existing Worker maps both calculator forms to their index page.
  if (directory.startsWith('/calculators/') && !rules.has(directory.slice(0,-1))) {
    add(directory.slice(0,-1), target, 200);
  }
}
// Retain the Worker’s previous extensionless .html fallback for public pages.
for (const target of [...assetPaths].filter(file => file.endsWith('.html')).sort()) {
  const extensionless = target.slice(0,-'.html'.length);
  for (const source of [extensionless, extensionless+'/']) {
    if (!assetPaths.has(source) && !rules.has(source)) add(source,target,200);
  }
}
if (!rules.has('/')) throw new Error('Missing home static route');
for (const file of files.filter(p => /^sitemap(?:-.*)?\.xml$/.test(path.basename(p)))) {
  for (const [,url] of fs.readFileSync(file,'utf8').matchAll(/<loc>(https:\/\/www\.pilot-desk\.com[^<]+)<\/loc>/g)) {
    const source = new URL(url).pathname;
    const direct = rules.get(source);
    if (direct ? !direct.endsWith(' 200') : !assetPaths.has(source)) {
      throw new Error('Sitemap route does not resolve to a direct static asset: '+source);
    }
  }
}
fs.writeFileSync(path.join(dist,'_redirects'), [...rules.values()].join('\n')+'\n');

// Preserve the response headers previously supplied by the Worker on direct
// assets. Cloudflare joins matching headers, so override cache policy for a
// specific file by detaching it before assigning the replacement.
const pattern = source => source === '/(.*)' ? '/*' :
  source === '/(.*\\.html)' ? '/*.html' :
  source.endsWith('/(.*)') ? source.slice(0,-4)+'*' : source;
const blocks = [];
for (const {source,headers} of routes.headers) {
  const staticPattern = pattern(source);
  // HTML already has the required cache directive; all calculator directory
  // proxies resolve to HTML. Do not append a duplicate on calculator assets.
  if (source === '/calculators/(.*)') continue;
  const specific = source === '/assets/weather-fixed.js' || source === '/weather.html';
  blocks.push([staticPattern,...headers.flatMap(({key,value}) => [
    ...(specific && key==='Cache-Control' ? ['  ! Cache-Control'] : []),
    '  '+key+': '+value
  ])].join('\n'));
}
blocks.push('https://:worker.:account.workers.dev/*\n  X-Robots-Tag: noindex');
blocks.push('https://:account.workers.dev/*\n  X-Robots-Tag: noindex');
fs.writeFileSync(path.join(dist,'_headers'),blocks.join('\n\n')+'\n');
console.log(`Generated ${rules.size} static route rules and ${blocks.length} header blocks.`);
