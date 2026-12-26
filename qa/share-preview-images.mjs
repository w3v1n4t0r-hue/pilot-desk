import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeShareImages, validateShareAssets } from '../scripts/normalize-share-images.mjs';

const base='https://www.pilot-desk.com/assets/';
const meta=(key,value,attr='property')=>'<meta '+attr+'="'+key+'" content="'+value+'">';
const body='<body><img src="/assets/pilot-math-reference.svg"><script type="application/ld+json">{"image":"'+base+'pilot-math-reference.svg"}</script></body>';
const original='<head>'+meta('og:image',base+'pilot-math-reference.svg')+
 meta('og:image:type','image/svg+xml')+meta('og:image:width','999')+meta('og:image:height','999')+
 meta('twitter:image',base+'pilot-math-reference.svg','name')+'</head>'+body;
const fixed=normalizeShareImages(original);
assert.ok(fixed.includes(meta('og:image',base+'social-pilot-math.png')));
assert.ok(fixed.includes(meta('twitter:image',base+'social-pilot-math.png','name')));
assert.ok(fixed.includes(meta('og:image:width','1200')));
assert.ok(fixed.includes(meta('og:image:height','630')));
assert.ok(fixed.includes(meta('og:image:type','image/png')));
assert.ok(fixed.includes(meta('twitter:image:alt','PilotDesk pilot math formulas','name')));
assert.ok(!fixed.includes('image/svg+xml')&&!fixed.includes('999'));
assert.ok(fixed.endsWith(body),'preserve on-page vector and body schema');
assert.equal(normalizeShareImages(fixed),fixed,'idempotent');
const custom='<head>'+meta('og:image',base+'social-cross-country-navlog.png')+
 meta('og:image:width','1200')+meta('twitter:image',base+'social-cross-country-navlog.png','name')+'</head>';
assert.equal(normalizeShareImages(custom),custom,'preserve independent authored share previews');
const multiple='<head>'+meta('og:image',base+'aviation-guide-reference.svg')+meta('og:image',base+'custom.png')+'</head>';
assert.equal(normalizeShareImages(multiple),multiple,'preserve intentional multi-image card');
const mixed='<head>'+meta('og:image',base+'social-crosswind.svg')+
 meta('twitter:image',base+'custom.png','name')+'</head>';
assert.ok(normalizeShareImages(mixed).includes(meta('twitter:image',base+'custom.png','name')),'preserve explicit platform override');
const external='<head>'+meta('og:image','https://example.com/assets/aviation-guide-reference.svg')+'</head>';
assert.equal(normalizeShareImages(external),external,'do not rewrite external assets');
const noImage='<head>'+meta('twitter:card','summary','name')+'</head>'+body;
assert.equal(normalizeShareImages(noImage),noImage);

const walk=root=>fs.readdirSync(root,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(root,e.name)):[path.join(root,e.name)]);
const parse=html=>Object.fromEntries([...html.matchAll(/<meta\b[^>]*>/gi)].map(m=>{
 const a=Object.fromEntries([...m[0].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(v=>[v[1].toLowerCase(),v[2]??v[3]]));
 return [a.property??a.name,a.content];
}));
validateShareAssets('dist');
const replacements={
 'aviation-guide-reference.svg':'aviation-guide-reference.png',
 'pilot-math-reference.svg':'social-pilot-math.png',
 'social-density-altitude.svg':'social-density-altitude.png',
 'social-crosswind.svg':'social-crosswind.png'
};
const hits=new Set();
let checked=0;
for(const file of walk('.astro-public').filter(p=>p.endsWith('.html'))){
 const before=fs.readFileSync(file,'utf8');
 const old=parse(before);
 const key=(old['og:image']||'').replace(base,'');
 if(!replacements[key])continue;
 const dest=path.join('dist',path.relative('.astro-public',file));
 const actual=parse(fs.readFileSync(dest,'utf8'));
 const url=base+replacements[key];
 assert.equal(actual['og:image'],url,dest);
 assert.equal(actual['og:image:type'],'image/png',dest);
 assert.equal(actual['og:image:width'],'1200',dest);
 assert.equal(actual['og:image:height'],'630',dest);
 assert.ok(actual['og:image:alt'],dest);
 const twitter=old['twitter:image'];
 assert.equal(actual['twitter:image'],twitter&&replacements[twitter.replace(base,'')]?base+replacements[twitter.replace(base,'')]:twitter||url,dest);
 if(!twitter || replacements[twitter.replace(base,'')])assert.ok(actual['twitter:image:alt'],dest);
 for(const name of ['og:title','og:description','og:url','og:type','robots','description'])
   assert.equal(actual[name],old[name],dest+' '+name);
 hits.add(key);
 checked++;
}
assert.equal(hits.size,Object.keys(replacements).length,'all live image families covered');
console.log('Share card QA passed: fixture regressions, 4 PNG assets and '+checked+' actual built pages.');
