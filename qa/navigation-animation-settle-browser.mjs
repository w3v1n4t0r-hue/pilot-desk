import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {waitForNavigationAnimations} from './navigation-animation-settle.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
try{
  const page=await browser.newPage();
  await page.setContent('<nav id="menu" style="width:100px;height:80px;opacity:1"></nav>');
  const nav=page.locator('#menu');
  const start=()=>nav.evaluate(nav=>{
    const animation=nav.animate([{opacity:0},{opacity:1}],{duration:1000});
    setTimeout(()=>{
      animation.cancel();
      nav.animate([{opacity:0.5},{opacity:1}],{duration:160,fill:'forwards'});
    },35);
  });
  await assert.rejects(nav.evaluate(nav=>{
    const animation=nav.animate([{opacity:0},{opacity:1}],{duration:1000});
    setTimeout(()=>animation.cancel(),35);
    return Promise.all(nav.getAnimations().map(a=>a.finished));
  }),/AbortError/,'The original wait rejects when the animation is canceled');
  await nav.evaluate(nav=>nav.getAnimations().forEach(a=>a.cancel()));
  await start();
  await waitForNavigationAnimations(nav);
  assert.equal(await nav.evaluate(nav=>getComputedStyle(nav).opacity),'1');
  assert.equal(await nav.evaluate(nav=>nav.getAnimations().some(a=>a.pending||a.playState==='running')),false,'Replacement animation must also settle');
  await nav.evaluate(nav=>nav.getAnimations().forEach(a=>a.cancel()));
  await waitForNavigationAnimations(nav);
  await nav.evaluate(nav=>nav.animate([{opacity:0},{opacity:1}],{duration:1000,iterations:Infinity}));
  await assert.rejects(waitForNavigationAnimations(nav,160),/did not settle/,'Never-ending animation must fail, not silently pass');
  await nav.evaluate(nav=>nav.getAnimations().forEach(a=>a.cancel()));
  console.log('PASS navigation animation QA: reproduced AbortError, replacement settled, no-motion passed, infinite animation failed boundedly.');
}finally{await browser.close()}
