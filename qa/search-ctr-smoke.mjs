import fs from 'node:fs';

const failures=[];
const check=(ok,msg)=>{if(!ok)failures.push(msg)};
const read=p=>fs.readFileSync(p,'utf8');

const targets=[
 ['calculators/isa-temperature/index.html','ISA Temperature Calculator | Standard Atmosphere | PilotDesk','Free ISA temperature calculator and standard-atmosphere reference for pilots.'],
 ['calculators/moment-cg/index.html','Aircraft CG Calculator | Weight × Arm, Moment &amp; CG | PilotDesk','Free aircraft CG calculator using weight × arm = moment.'],
 ['calculators/rate-of-turn/index.html','Aircraft Turn Calculator | Rate, Radius &amp; Time | PilotDesk','Calculate coordinated turn rate, time for 360°, turn radius, and diameter from true airspeed and bank angle.'],
 ['calculators/three-degree-descent/index.html','3 Degree Descent Rate Calculator | FPM from Groundspeed | PilotDesk','Free 3 degree descent rate calculator.'],
 ['guides/pilot-math-formulas.html','Pilot Math Formulas: Aviation Formula Cheat Sheet | PilotDesk','Free pilot math formulas and aviation cheat sheet:'],
 ['guides/feathering-vs-windmilling-propeller.html','Windmilling vs Feathered Propeller: Drag Explained | PilotDesk','Windmilling uses airflow to turn the propeller, creating drag.'],
 ['guides/vmc-vs-vyse.html','VMC vs VYSE: Red Line vs Blue Line Explained | PilotDesk','VMC is the red-line minimum control speed; VYSE is the blue-line best single-engine rate-of-climb speed.'],
 ['guides/accelerated-stall-load-factor.html','Accelerated Stall Speed: Bank Angle & Load Factor | PilotDesk','Learn accelerated stall speed, the √load-factor relationship'],
 ['guides/metar-taf.html','How to Read a METAR &amp; TAF: Examples | PilotDesk','METAR describes observed airport weather; TAF forecasts airport weather.'],
 ['guides/weight-balance-envelope.html','Aircraft CG Envelope: Weight & Balance Limits Explained | PilotDesk','Learn how to read an aircraft CG envelope']
];

for(const [file,title,descStart] of targets){
 for(const actual of [file,...(fs.existsSync('dist/'+file)?['dist/'+file]:[])]){
  const html=read(actual);
  check(html.includes('<title>'+title+'</title>'),actual+': CTR title missing');
  const description=html.match(/<meta\s+name="description"\s+content="([^"]*)"/i)?.[1];
  check(description?.startsWith(descStart),actual+': CTR description missing');
 }
 const titleLen=title.length;
 check(titleLen>=40&&titleLen<=68,file+': title length outside intentional CTR range ('+titleLen+')');
}

const gen=read('scripts/generate-calculator-pages.mjs');
check(gen.includes("'isa-temperature':'ISA Temperature Calculator | Standard Atmosphere | PilotDesk'"),'ISA title optimization must live in calculator generator');
check(gen.includes("'isa-temperature':'Free ISA temperature calculator and standard-atmosphere reference for pilots."),'ISA description optimization must live in calculator generator');
for(const needle of [
  "'moment-cg':'Aircraft CG Calculator | Weight × Arm, Moment & CG | PilotDesk'",
  "'rate-of-turn':'Aircraft Turn Calculator | Rate, Radius & Time | PilotDesk'",
  "'three-degree-descent':'3 Degree Descent Rate Calculator | FPM from Groundspeed | PilotDesk'",
  "'moment-cg':'Free aircraft CG calculator using weight × arm = moment.",
  "'rate-of-turn':'Calculate coordinated turn rate, time for 360°, turn radius, and diameter from true airspeed and bank angle.",
  "'three-degree-descent':'Free 3 degree descent rate calculator."
]) check(gen.includes(needle),'Search Console calculator optimization must live in generator: '+needle);

const e6b=read('e6b-flight-computer.html');
check(e6b.includes('<title>Free Online E6B Flight Computer & E6B Calculator | PilotDesk</title>'),'Existing strong E6B exact-match title should remain intact');

if(failures.length){
 console.error('Search-result CTR checks failed with '+failures.length+' issue(s):');
 failures.forEach(x=>console.error(' - '+x));
 process.exit(1);
}
console.log('Search-result CTR checks passed across Search Console opportunity pages; calculator generator durability and the existing E6B exact-match snippet are preserved.');
