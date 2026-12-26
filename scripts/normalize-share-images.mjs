// Keep on-page SVG illustrations and Article schema unchanged. Link-card
// scrapers receive raster images in a widely supported format instead.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const origin='https://www.pilot-desk.com';
// PNGs are checked in so builds do not need a graphics renderer. Rasterize the
// corresponding same-stem SVGs at 1200×630; the math card intentionally uses
// the dedicated social-pilot-math illustration rather than the dense figure.
const cards=new Map([
  ['aviation-guide-reference.svg',['aviation-guide-reference.png','PilotDesk aviation guides']],
  ['pilot-math-reference.svg',['social-pilot-math.png','PilotDesk pilot math formulas']],
  ['social-density-altitude.svg',['social-density-altitude.png','PilotDesk density altitude reference']],
  ['social-crosswind.svg',['social-crosswind.png','PilotDesk crosswind component reference']]
]);
const metaAttrs=tag=>Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(m=>[m[1].toLowerCase(),m[2]??m[3]]));
const cardFor=url=>{
  if(!url?.startsWith(origin+'/assets/'))return null;
  return cards.get(url.slice((origin+'/assets/').length))??null;
};
const metaKey=tag=>{const a=metaAttrs(tag);return a.property??a.name;};
const pngUrl=card=>origin+'/assets/'+card[0];

export function normalizeShareImages(html){
  return html.replace(/<head\b[^>]*>[\s\S]*?<\/head>/i,head=>{
    const tags=[...head.matchAll(/<meta\b[^>]*>/gi)].map(m=>m[0]);
    const og=tags.filter(tag=>metaKey(tag)==='og:image');
    const card=og.length===1?cardFor(metaAttrs(og[0]).content):null;
    // Do not rewrite an authored raster/multi-image card, or its metadata.
    if(!card)return head;
    const url=pngUrl(card);
    const additions=[
      ['og:image:type','image/png'],
      ['og:image:width','1200'],
      ['og:image:height','630'],
      ['og:image:alt',card[1]]
    ];
    const keys=new Set(additions.map(([key])=>key));
    let result=head.replace(/<meta\b[^>]*>/gi,tag=>{
      const key=metaKey(tag);
      if(key==='og:image')return '<meta property="og:image" content="'+url+'">'+
        additions.map(([k,v])=>'<meta property="'+k+'" content="'+v+'">').join('');
      if(keys.has(key))return '';
      if(key==='twitter:image' && cardFor(metaAttrs(tag).content))
        return '<meta name="twitter:image" content="'+pngUrl(cardFor(metaAttrs(tag).content))+'">';
      return tag;
    });
    const twitter=tags.find(tag=>metaKey(tag)==='twitter:image');
    if(!twitter)
      result=result.replace(/<\/head>/i,'<meta name="twitter:image" content="'+url+'"></head>');
    const twitterCard=twitter?cardFor(metaAttrs(twitter).content):card;
    if(twitterCard && !tags.some(tag=>metaKey(tag)==='twitter:image:alt'))
      result=result.replace(/<\/head>/i,'<meta name="twitter:image:alt" content="'+twitterCard[1]+'"></head>');
    return result;
  });
}

export function validateShareAssets(root){
  for(const [name] of cards.values()){
    const bytes=fs.readFileSync(path.join(root,'assets',name));
    if(bytes.length<33 || !bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ||
       bytes.toString('ascii',12,16)!=='IHDR' || bytes.readUInt32BE(16)!==1200 ||
       bytes.readUInt32BE(20)!==630 || bytes.length>1024*1024)
      throw new Error('Invalid raster share image: '+name);
  }
}

function walk(root){
  return fs.readdirSync(root,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(root,e.name)):[path.join(root,e.name)]);
}

if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const root=path.resolve('dist');
  validateShareAssets(root);
  let rewritten=0;
  for(const file of walk(root).filter(p=>p.endsWith('.html'))){
    const before=fs.readFileSync(file,'utf8');
    const after=normalizeShareImages(before);
    if(before!==after){fs.writeFileSync(file,after);rewritten++;}
  }
  console.log('Normalized raster share images on '+rewritten+' HTML pages.');
}
