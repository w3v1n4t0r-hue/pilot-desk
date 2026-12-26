import fs from 'node:fs';

const failures=[];
const check=(ok,msg)=>{if(!ok)failures.push(msg)};
const read=p=>fs.readFileSync(p,'utf8');

const calc=read('assets/calculator-ux.js');
const share=read('assets/share-enhance.js');
const daily=read('assets/daily.js');
const cfi=read('assets/cfi-toolkit.js');
const pageShare=read('assets/page-share.js');
const bootstrap=read('assets/app-bootstrap.js');
const site=read('assets/site.js');
const css=read('assets/experience.css');

check(calc.includes("utm_source','pilotdesk_calculator_share'"),'Calculator referral attribution missing');
check(calc.includes("resultText(referralUrl())"),'Copied calculator results must carry a referral link');
check(calc.includes("navigator.clipboard.writeText(url)")&&calc.includes('Calculator Link Copied'),'Calculator copy-link attribution/analytics missing');
check(share.includes('pilotdesk_share_card')&&share.includes('pilotdesk-calculation.png'),'Calculator image share card missing');
check(share.includes('navigator.canShare?.({files:[file]})'),'Calculator native image sharing missing');

check(daily.includes('makeDailyShareCard'),'Daily visual score card missing');
check(daily.includes("pilotdesk-daily.png"),'Daily share image file missing');
check(daily.includes('scoreGrid(result)'),'Daily score grid missing from sharing');
check(daily.includes("utm_source','pilotdesk_daily_share'"),'Daily referral attribution missing');
check(daily.includes("method:canFileShare?'image':'link'"),'Daily share-method analytics missing');

check(cfi.includes('CFI Student Prompt Copied')&&cfi.includes('CFI Student Link Copied'),'CFI student handoff sharing missing');
check(cfi.includes('CFI Toolkit Shared'),'CFI toolkit sharing analytics missing');

for(const needle of ['pilotdesk_page_share','organic_share','Page Link Copied','Page Shared','navigator.share']){
 check(pageShare.includes(needle),'Page sharing missing: '+needle);
}
check(pageShare.includes('window.__pilotDeskPageShare'),'Page sharing duplicate guard missing');
check(bootstrap.includes("/assets/page-share.js"),'App bootstrap does not expose page sharing');
check(site.includes("/assets/page-share.js"),'Legacy content shell does not expose page sharing');
check(css.includes('.pd-page-share'),'Page share UI styling missing');
check(css.includes('@media(max-width:560px)'),'Page share mobile guard missing');

for(const file of ['guides/pilot-math-formulas.html','guides/feathering-vs-windmilling-propeller.html','guides/vmc-vs-vyse.html','e6b-flight-computer.html']){
 const html=read(file);
 check(html.includes('/assets/site.js')||html.includes('/assets/app-bootstrap.js')||html.includes('/assets/page-share.js'),file+': no route to page-sharing runtime');
}
for(const file of ['guides/accelerated-stall-load-factor.html','guides/weight-balance-envelope.html']){
 check(read(file).includes('/assets/page-share.js'),file+': high-impression guide must load page sharing directly');
}

const lessonPath='training/cross-country-navlog.html';
const lessonUrl='https://www.pilot-desk.com/'+lessonPath;
const cardPath='assets/social-cross-country-navlog.png';
const cardUrl='https://www.pilot-desk.com/'+cardPath;
for(const root of ['', ...(fs.existsSync('dist/'+lessonPath)?['dist/']:[])]){
 const lesson=read(root+lessonPath);
 for(const tag of [
  'rel="canonical" href="'+lessonUrl+'"',
  'property="og:url" content="'+lessonUrl+'"',
  'property="og:image" content="'+cardUrl+'"',
  'property="og:image:type" content="image/png"',
  'property="og:image:width" content="1200"',
  'property="og:image:height" content="630"',
  'property="og:image:alt" content=',
  'name="twitter:card" content="summary_large_image"'
 ]) check(lesson.includes(tag),root+lessonPath+': missing '+tag);
 const file=root+cardPath;
 check(fs.existsSync(file),file+': missing public preview image');
 if(fs.existsSync(file)){
  const png=fs.readFileSync(file);
  check(png.length>24&&png.subarray(0,8).toString('hex')==='89504e470d0a1a0a'
   &&png.readUInt32BE(16)===1200&&png.readUInt32BE(20)===630&&png.length<200_000,
   file+': expected a lightweight 1200×630 PNG');
 }
}

if(failures.length){
 console.error('Organic sharing checks failed with '+failures.length+' issue(s):');
 failures.forEach(x=>console.error(' - '+x));
 process.exit(1);
}
console.log('Organic sharing checks passed: calculator referrals/cards, Daily score cards, CFI handoffs, high-value page sharing, attribution, analytics, and mobile fallbacks verified.');
