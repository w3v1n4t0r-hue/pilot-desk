import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';

const {chromium}=createRequire(import.meta.url)(process.env.PILOTDESK_PLAYWRIGHT||'playwright');
const root=path.resolve(process.env.PILOTDESK_TEST_ROOT||'dist');
const origin='https://pd.test';
const tool='/calculators/crosswind/?runway=350&windDir=320&windSpeed=18#calculator';
const fixture=`
const user={id:'fixture-user',email:'pilot@example.invalid',user_metadata:{}};
const session={user,access_token:'fixture-only'};
const getSession=()=>sessionStorage.getItem('fixture-signed-in')==='yes'?session:null;
const callbacks=new Set();
const notify=(event,value)=>{for(const cb of callbacks)cb(event,value)};
const query=table=>({select(){return this},eq(){return this},order(){return this},limit(){return this},maybeSingle:async()=>{if(table==='profiles'&&location.pathname==='/account.html'){sessionStorage.setItem('fixture-profile-read','yes');if(sessionStorage.getItem('fixture-profile-hang')==='yes')await new Promise(()=>{});}return {data:null,error:null}},then(resolve){resolve({data:[],count:0,error:null})}});
const client={
 auth:{
  getSession:async()=>({data:{session:getSession()},error:null}),
  onAuthStateChange(cb){callbacks.add(cb);return {data:{subscription:{unsubscribe(){callbacks.delete(cb)}}}}},
  resetPasswordForEmail:async(email,options)=>{sessionStorage.setItem('fixture-reset-destination',options.redirectTo);return {error:null}},
  updateUser:async()=>{sessionStorage.setItem('fixture-password-updated','yes');notify('USER_UPDATED',session);return {error:null}},
  signOut:async()=>{await new Promise(resolve=>setTimeout(resolve,700));sessionStorage.removeItem('fixture-signed-in');notify('SIGNED_OUT',null);return {error:null}},
  signInWithPassword:async()=>{sessionStorage.setItem('fixture-signed-in','yes');notify('SIGNED_IN',session);return {data:{session},error:null}}
 },
 from(table){return query(table)}
};
export async function getPilotDeskClient(){return client}
`;
const browser=await chromium.launch({headless:true,...(process.env.PILOTDESK_BROWSER_PATH?{executablePath:process.env.PILOTDESK_BROWSER_PATH}:{})});
try{
 for(const width of [320,390,1366]){
  const context=await browser.newContext({viewport:{width,height:880},serviceWorkers:'block',reducedMotion:'reduce'});
  await context.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.hostname!=='pd.test')return route.abort();
   if(/^\/assets\/supabase-client(?:\.[0-9a-f]+)?\.js$/.test(url.pathname))return route.fulfill({contentType:'application/javascript',body:fixture});
   const file=path.resolve(root,'.'+url.pathname+(url.pathname.endsWith('/')?'index.html':''));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:''});
   return route.fulfill({path:file,contentType:/\.(mjs|js)$/.test(file)?'application/javascript':file.endsWith('.css')?'text/css':undefined});
  });
  const page=await context.newPage();page.setDefaultTimeout(12000);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(origin+tool,{waitUntil:'domcontentloaded'});
  const gate=page.locator('[data-calculator-access]');
  await gate.getByText('Sign in with a free PilotDesk account to use this calculator.').waitFor();
  await gate.locator('a').click();
  await page.locator('#pdPasswordEmail').fill('pilot@example.invalid');
  await page.locator('#pdForgotPassword').click();
  await page.getByText('If this email has an account, a password reset link is on its way.',{exact:false}).waitFor();
  const reset=new URL(await page.evaluate(()=>sessionStorage.getItem('fixture-reset-destination')));
  assert.equal(reset.pathname,'/account.html');
  assert.equal(reset.searchParams.get('next'),tool,'Reset email must include the intended calculator URL');
  // Emulate the provider's recovery callback with only a local test session.
  await page.evaluate(()=>sessionStorage.setItem('fixture-signed-in','yes'));
  reset.searchParams.set('type','recovery');reset.searchParams.set('code','fixture-code');reset.hash='type=recovery&access_token=fixture-only';
  await page.goto(reset.href,{waitUntil:'domcontentloaded'});
  await page.locator('#pdRecoveryPanel').waitFor({state:'visible'});
  await page.locator('#pdNewPassword').fill('fixture-new-password');
  await page.locator('#pdConfirmPassword').fill('fixture-new-password');
  await page.locator('#pdRecoveryForm button[type=submit]').click();
  await page.getByText('Password updated. Sign in with your new password.',{exact:true}).waitFor();
  const clean=new URL(page.url());
  assert.equal(clean.searchParams.get('next'),tool,'Successful recovery must preserve the same calculator destination');
  assert.deepEqual([...clean.searchParams.keys()],['next'],'Recovery code and type must be removed');
  assert.equal(clean.hash,'');
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('fixture-signed-in')),null);
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('fixture-password-updated')),'yes');
  await page.locator('#pdPasswordEmail').fill('pilot@example.invalid');
  await page.locator('#pdPassword').fill('fixture-new-password');
  // The account profile is optional for returning to an authenticated tool.
  await page.evaluate(()=>{sessionStorage.removeItem('fixture-profile-read');sessionStorage.setItem('fixture-profile-hang','yes')});
  await page.locator('#pdPasswordForm button[type=submit]').click();
  await page.waitForURL(origin+tool,{timeout:5000});
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('fixture-profile-read')),null,'Tool return must not depend on profile hydration');
  for(const [id,value] of [['runway','350'],['windDir','320'],['windSpeed','18']])
    await page.waitForFunction(([id,value])=>document.getElementById(id)?.value===value,[id,value]);
  await page.locator('[data-calculate]').click();
  assert.match(await page.locator('#out0').innerText(),/9(?:\.0)?\s*kt/i);
  if(width===390){
    // Normal account and owner views still hydrate the profile; the fast path
    // must only apply to an explicit calculator return.
    await page.evaluate(()=>{sessionStorage.removeItem('fixture-profile-hang');sessionStorage.removeItem('fixture-profile-read')});
    await page.goto(origin+'/account.html',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>sessionStorage.getItem('fixture-profile-read')==='yes');
    await page.locator('#pdUserName').getByText('pilot',{exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname,'/account.html');
    await page.evaluate(()=>sessionStorage.removeItem('fixture-profile-read'));
    const owner=new URL('/account.html',origin);owner.searchParams.set('owner','1');owner.searchParams.set('next',tool);
    await page.goto(owner.href,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>sessionStorage.getItem('fixture-profile-read')==='yes');
    await page.locator('#pdUserName').getByText('pilot',{exact:true}).waitFor();
    assert.equal(page.url(),owner.href,'Owner mode must stay in account');
  }
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('PASS '+width+'px: calculator gate → reset request → recovery scrub → sign in → same inputs and result despite stalled profile');
 }
}finally{await browser.close()}
