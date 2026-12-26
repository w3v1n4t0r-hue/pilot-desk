import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const {windTriangle}=createRequire(import.meta.url)('../assets/navlog-core.js');
const html=fs.readFileSync('guides/wind-triangle.html','utf8');
const block=html.match(/<ul id="wind-triangle-formulas">([\s\S]*?)<\/ul>/)?.[1]||'';
for(const formula of [
 'Crosswind = wind speed × sin(Δ)',
 'Headwind = wind speed × cos(Δ)',
 'WCA = arcsin(crosswind ÷ TAS)',
 'True heading = true course + WCA',
 'GS = TAS × cos(WCA) − headwind'
])assert.ok(block.includes(formula),'Missing or changed guide equation: '+formula);
assert.ok(html.includes('crosswind magnitude cannot exceed TAS, and GS must be positive'));
assert.ok(html.includes('does not by itself make the steady mathematical solution impossible'));
assert.ok(!html.includes('When crosswind approaches TAS, no steady heading can hold the course'));
assert.ok(html.indexOf('id="wind-triangle-formulas"')<html.indexOf('href="/calculators/wind-triangle/"'));
assert.ok(html.includes('fictional classroom example'));
assert.ok(html.includes('111.7 kt'));
assert.ok(html.includes('https://www.faa.gov/regulationspolicies/handbooksmanuals/aviation/phak/chapter-16-navigation'));
const rad=d=>d*Math.PI/180;
const deg=r=>r*180/Math.PI;
const close=(a,b,tolerance=1e-8)=>assert.ok(Math.abs(a-b)<tolerance,`${a} != ${b}`);
// Independent forward projection uses Pythagoras and atan2 rather than
// the asin/cos implementation. Compare classroom cases, not real flights.
for(const [course,tas,from,speed] of [[90,120,20,20],[90,120,160,20],[90,120,90,20],[90,120,270,20],[0,100,359,20],[0,100,90,99.9],[0,100,0,0],[0,100,135,120]]){
 const x=speed*Math.sin(rad(from-course)),h=speed*Math.cos(rad(from-course));
 const along=Math.sqrt(tas*tas-x*x);
 const expectedGS=along-h,expectedWCA=deg(Math.atan2(x,along));
 const r=windTriangle(course,tas,from,speed);
 assert.ok(r);
 close(r.gs,expectedGS);close(r.wca,expectedWCA);close(r.heading,(course+expectedWCA+360)%360);
 // Recompose air and wind vectors along/cross the intended course.
 close(tas*Math.sin(rad(r.wca))-x,0);
 close(tas*Math.cos(rad(r.wca))-h,r.gs);
}
assert.equal(windTriangle(0,100,90,101),null);
assert.equal(windTriangle(0,100,0,100),null);
assert.equal(windTriangle(0,100,0,110),null);
assert.equal(windTriangle(0,0,0,0),null);
const example=windTriangle(90,120,20,20);
assert.equal(example.gs.toFixed(1),'111.7');
assert.equal(example.heading.toFixed(1),'81.0');
assert.equal(example.wca.toFixed(1),'-9.0');
console.log('Guide equations, signed example, independent forward projection and invalid-case fixtures passed.');
