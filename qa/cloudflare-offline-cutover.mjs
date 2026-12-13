import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { chromium } from 'playwright';

const worker = new URL(process.env.PD_WORKER_ORIGIN || 'http://127.0.0.1:8994');
const old = new URL(process.env.PD_BASELINE_ORIGIN || 'http://127.0.0.1:4173');
assert([worker,old].every(url=>url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname)),
  'Only local fixture origins are allowed.');
let active = old;
let dropNetwork = false;
let failedOriginRequests = 0;
const proxy = createServer((incoming, response) => {
  if (dropNetwork) {
    failedOriginRequests++;
    incoming.socket.destroy();
    return;
  }
  const destination = new URL(incoming.url, active);
  if (destination.origin !== active.origin) { response.writeHead(400).end(); return; }
  const upstream = request(destination, {
    method:incoming.method, headers:{...incoming.headers, host:active.host},
  }, result => {
    response.writeHead(result.statusCode, result.headers);
    result.pipe(response);
  });
  upstream.on('error', () => {
    if (!response.headersSent) response.writeHead(502);
    response.end();
  });
  incoming.pipe(upstream);
});
await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));
const origin = 'http://127.0.0.1:' + proxy.address().port;
const path = '/calculators/density-altitude/';
let browser;
const sdk = `export function createClient(){
  let current=null;
  const listeners=new Set();
  window.qaAuthEvent=(event,session)=>{ current=session; for(const listener of listeners)listener(event,session); };
  return { auth:{
    getSession:async()=>({ data:{session:current},error:null }),
    onAuthStateChange(listener){listeners.add(listener);queueMicrotask(()=>listener('INITIAL_SESSION',current));
      return {data:{subscription:{unsubscribe(){listeners.delete(listener)}}}};}
  }};
}`;
const getGrant = page => page.evaluate(()=>localStorage.getItem('pd-offline-calculator-access'));
try {
  browser = await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
  for (const width of [390,1366]) {
    active = old;
    dropNetwork = false;
    const context = await browser.newContext({ viewport:{width,height:850}, serviceWorkers:'allow' });
    try {
      // Model the browser's offline signal explicitly; breaking the HTTP origin below, not
      // Chromium's per-target DevTools setting, is what prevents service-worker network fallback.
      await context.addInitScript(()=>{
        if (localStorage.getItem('qa-network-disconnected')==='1')
          Object.defineProperty(Navigator.prototype,'onLine',{ configurable:true,get:()=>false });
      });
      await context.route('**/*',route=>{
        const url=new URL(route.request().url());
        if (url.href==='https://esm.sh/@supabase/supabase-js@2.57.4') {
          return route.fulfill({contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:sdk});
        }
        return url.origin===origin ? route.continue() : route.abort();
      });
      const page=await context.newPage();
      await page.goto(origin, {waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>Boolean(navigator.serviceWorker.controller), { timeout:35000 });
      assert(await page.evaluate(async p=>Boolean(await caches.match(p)),path),'Existing install lacks cold calculator asset.');
      const draft = '{"values":{"rpRoute":"TEST-A,40,-90 TEST-B,41,-90","rpTas":"95"},"savedAt":12345}';
      const saved = '[{"id":"qa-host-cutover","route":"TEST-A,40,-90 TEST-B,41,-90","name":"Synthetic saved flight"}]';
      await page.evaluate(({draft,saved})=>{
        localStorage.setItem('pd-route-draft-v1',draft);
        localStorage.setItem('pd-saved-flights',saved);
      },{draft,saved});

      // Keep the hostname unchanged while sending new HTTP traffic to the Cloudflare runtime.
      active = worker;
      const manifest = await page.request.get(origin+'/site.webmanifest');
      assert.equal(manifest.status(),200);
      assert.equal(manifest.headers()['x-content-type-options'],'nosniff','New traffic did not hit the Cloudflare artifact.');
      assert.deepEqual(await page.evaluate(()=>[localStorage.getItem('pd-route-draft-v1'),localStorage.getItem('pd-saved-flights')]),[draft,saved]);
      assert.equal(await getGrant(page),null);

      const offlinePage = await context.newPage();
      await page.evaluate(()=>localStorage.setItem('qa-network-disconnected','1'));
      dropNetwork = true;
      const before = failedOriginRequests;
      const offline = await offlinePage.goto(origin+path,{waitUntil:'domcontentloaded',timeout:22000});
      assert.equal(offline?.status(),200);
      assert(offline?.fromServiceWorker(),'Offline navigation did not use the service worker.');
      assert.equal(await offlinePage.evaluate(()=>navigator.onLine),false);
      await offlinePage.getByText('Connect to the internet and sign in once to use cached calculators offline.').waitFor({timeout:12000});
      assert.equal(await offlinePage.locator('[data-calculate]').isVisible(),false);
      assert(await offlinePage.locator('[data-pd-worked-example]').isVisible());
      assert(failedOriginRequests>before,'Origin never saw a deliberately failed navigation.');

      dropNetwork = false;
      await page.evaluate(()=>localStorage.removeItem('qa-network-disconnected'));
      await page.goto(origin+'/weather.html',{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>typeof window.qaAuthEvent==='function');
      await page.evaluate(()=>window.qaAuthEvent('SIGNED_IN',{user:{id:'fixture-pilot'}}));
      assert.equal(await getGrant(page),'granted');
      await page.evaluate(()=>localStorage.setItem('qa-network-disconnected','1'));
      dropNetwork = true;
      assert((await offlinePage.goto(origin+path,{waitUntil:'domcontentloaded',timeout:22000}))?.fromServiceWorker());
      const calculate=offlinePage.locator('[data-calculate]');
      await calculate.click({timeout:12000});
      assert((await offlinePage.locator('.result strong').allTextContents()).some(value=>value.trim()&&value!=='—'));
      await page.evaluate(()=>window.qaAuthEvent('SIGNED_OUT',null));
      await offlinePage.getByText('Connect to the internet and sign in once to use cached calculators offline.').waitFor({timeout:12000});
      assert.equal(await calculate.isVisible(),false);
      assert.deepEqual(await offlinePage.evaluate(()=>[localStorage.getItem('pd-route-draft-v1'),localStorage.getItem('pd-saved-flights')]),[draft,saved]);
      dropNetwork = false;
      await page.evaluate(()=>localStorage.removeItem("qa-network-disconnected"));
      assert.equal((await page.request.get(origin+"/robots.txt")).status(),200,"Cloudflare origin did not recover.");
      console.log(`PASS ${width}px: existing draft and saved flight survived host change; cold offline calculator locked, ran after fixture sign-in, and relocked on sign-out.`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  proxy.closeAllConnections();
  await new Promise(resolve=>proxy.close(resolve));
}
