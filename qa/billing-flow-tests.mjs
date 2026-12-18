import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {stripTypeScriptTypes} from 'node:module';
let source=fs.readFileSync('assets/billing.js','utf8');
source=source.replace("const {getPilotDeskClient}=await import('/assets/supabase-client.js');","const getPilotDeskClient=async()=>window.mockClient;");
source=source.replace('})();','window.testBilling={refresh,navigateStripe};})();');
let lookupError=null,assigned='',requests=0,release;
const window={mockClient:{auth:{getSession:async()=>({data:{session:{user:{id:'test-user'},access_token:'test-token'}}})},from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>({data:lookupError?null:{plan:'pro',status:'active'},error:lookupError})})})})}};
const context={window,document:{readyState:'loading',documentElement:{dataset:{}},querySelectorAll:()=>[],dispatchEvent(){},addEventListener(){}},CustomEvent:class{},URL,location:{assign:u=>assigned=u},console,fetch:async()=>{requests++;await new Promise(resolve=>release=resolve);return {ok:true,json:async()=>({url:'https://checkout.stripe.com/c/pay/test-only'})};}};
vm.runInNewContext(source,context); // Inspect availability through the authenticated refresh without using real Stripe.
// Avoid fetching the configuration so the test can focus on subscription and checkout behavior.
const configSource=source.replace('configured:null','configured:true');
delete window.PilotDeskBilling;vm.runInNewContext(configSource,context);
assert.equal((await window.testBilling.refresh()).isPro,true);
lookupError=Error('Test database outage');await assert.rejects(window.testBilling.refresh(),/Subscription status is unavailable/);
assert.equal(window.PilotDeskBilling.snapshot().isPro,true,'A lookup outage must not turn an already verified Pro session into Free');
lookupError=null;
const checkout=window.PilotDeskBilling.checkout();await Promise.resolve();await new Promise(r=>setTimeout(r,0));
await window.PilotDeskBilling.checkout();assert.equal(requests,1,'Repeated clicks must not issue another checkout');release();await checkout;
assert.equal(assigned,'https://checkout.stripe.com/c/pay/test-only');
assert.throws(()=>window.testBilling.navigateStripe('https://example.com/pay','checkout.stripe.com'),/could not be verified/);
// Execute the actual edge handler against an unavailable subscription lookup and an existing paid plan.
let edge,existing={ok:false,status:503},stripeCalls=0;
const edgeCode=stripTypeScriptTypes(fs.readFileSync('supabase/functions/billing-checkout/index.ts','utf8').replace(/^import[^\n]+\n/,''));
const env={SUPABASE_URL:'https://test.supabase.co',SUPABASE_ANON_KEY:'test-public',SUPABASE_SERVICE_ROLE_KEY:'test-admin',STRIPE_SECRET_KEY:['sk','live','fake'].join('_'),STRIPE_PRO_PRICE_ID:'price_1UOlFP0t3Muvn8bKKGHb2CtZ',STRIPE_WEBHOOK_SECRET:['whsec','fake'].join('_'),PILOTDESK_BILLING_ENABLED:'true'};
vm.runInNewContext(edgeCode,{Deno:{env:{get:k=>env[k]},serve:fn=>edge=fn},Response,URLSearchParams,console:{error(){}},fetch:async url=>{if(url.includes('/auth/v1/user'))return {ok:true,json:async()=>({id:'test-user',email:'test@example.invalid'})};if(url.includes('/rest/v1/'))return {...existing,json:async()=>[{plan:'school',status:'active',stripe_customer_id:'test-customer'}]};stripeCalls++;throw Error('Stripe should not be reached');}});
const configRequest={method:'GET',headers:new Headers()};
const configStatus=async()=>Boolean((await (await edge(configRequest)).json()).configured);
env.PILOTDESK_BILLING_ENABLED='false';
assert.equal(await configStatus(),false,'explicit enable required');
env.PILOTDESK_BILLING_ENABLED='true';
env.STRIPE_SECRET_KEY='sandbox_only';
assert.equal(await configStatus(),false,'reject sandbox key');
env.STRIPE_SECRET_KEY=['sk','live','fake'].join('_');
env.STRIPE_PRO_PRICE_ID='unknown_price';
assert.equal(await configStatus(),false,'reject unverified price');
env.STRIPE_PRO_PRICE_ID='price_1UOlFP0t3Muvn8bKKGHb2CtZ';
delete env.STRIPE_WEBHOOK_SECRET;
assert.equal(await configStatus(),false,'reject missing signing secret');
env.STRIPE_WEBHOOK_SECRET=['whsec','fake'].join('_');
assert.equal(await configStatus(),true,'validly shaped live configuration');
const req={method:'POST',headers:new Headers({Authorization:'Bearer test-token'}),json:async()=>({plan:'pro'})};
assert.equal((await edge(req)).status,500);assert.equal(stripeCalls,0);
existing={ok:true};assert.equal((await edge(req)).status,409);assert.equal(stripeCalls,0);
console.log('Billing flow checks passed: lookup outages, duplicate-click guard, verified Stripe destinations, backend failures, and existing paid-plan protection.');

// Verify buyer-facing readiness states without contacting production.
const pricingJS=fs.readFileSync('assets/pricing-billing.js','utf8');
const controls=new Map();
const makeControl=()=>({disabled:true,dataset:{},textContent:'',hidden:true,attrs:{},setAttribute(k,v){this.attrs[k]=v},getAttribute(k){return this.attrs[k]},removeAttribute(k){delete this.attrs[k]}});
const status=makeControl(),proButton=makeControl(),listeners=new Map();controls.set('#pdPricingBillingStatus',status);controls.set('#pdStartPro',proButton);
let priceCheckout=0,pricePortal=0;
vm.runInNewContext(pricingJS,{window:{PilotDeskBilling:{checkout:async()=>{priceCheckout++},portal:async()=>{pricePortal++}}},document:{readyState:'loading',querySelector:s=>controls.get(s),addEventListener:(k,f)=>listeners.set(k,f)},location:{href:'https://pd.test/pricing.html',assign(){}},URL});
const uiUpdate=detail=>listeners.get('pilotdesk:billing')({detail});
const priceClick=()=>listeners.get('click')({target:{closest:()=>proButton},preventDefault(){}});
await uiUpdate({configured:false});assert.equal(proButton.disabled,true);assert.match(status.textContent,/unavailable/);
await priceClick();assert.equal(priceCheckout,0);
await uiUpdate({configured:null,error:'network error'});assert.equal(proButton.disabled,true);assert.match(status.textContent,/could not be verified/);
await uiUpdate({configured:true,session:null});assert.equal(proButton.disabled,false);assert.match(status.textContent,/Sign in/);
await priceClick();assert.equal(priceCheckout,1);
await uiUpdate({configured:false,isPro:true,subscription:{cancel_at_period_end:true}});assert.equal(proButton.disabled,false);assert.match(status.textContent,/current billing period/);
await priceClick();assert.equal(pricePortal,1,'Existing paid members must retain portal access even when enrollment is off');

// Run the deployed webhook algorithm in an isolated runtime with synthetic signed events.
const {createHmac}=await import('node:crypto');
let webhook,upserts=[],providerReads=0;
let stripeSub={id:'sub_fixture',customer:'cus_fixture',metadata:{supabase_user_id:'fixture-user'},items:{data:[{price:{id:env.STRIPE_PRO_PRICE_ID}}]},status:'active',current_period_end:Math.floor(Date.now()/1000)+3600,cancel_at_period_end:false};
const webhookCode=stripTypeScriptTypes(fs.readFileSync('supabase/functions/stripe-webhook/index.ts','utf8').replace(/^import[^\n]+\n/,''));
vm.runInNewContext(webhookCode,{Deno:{env:{get:k=>env[k]},serve:fn=>webhook=fn},Response,URLSearchParams,crypto,TextEncoder,console:{error(){}},fetch:async(url,req)=>{
 if(url.startsWith('https://api.stripe.com/v1/subscriptions/')){providerReads++;return {ok:true,json:async()=>stripeSub};}
 if(url.startsWith('https://test.supabase.co/rest/v1/billing_subscriptions?on_conflict=')&&req?.method==='POST'){upserts.push(JSON.parse(req.body));return {ok:true};}
 throw Error('Unexpected outgoing fixture request');
}});
const eventRequest=(type,object,{signature=true,age=0}={})=>{
 const body=JSON.stringify({type,data:{object}}),t=Math.floor(Date.now()/1000)-age;
 const mac=signature?createHmac('sha256',env.STRIPE_WEBHOOK_SECRET).update(t+'.'+body).digest('hex'):'0'.repeat(64);
 return new Request('https://pd.test/webhook',{method:'POST',body,headers:{'Stripe-Signature':`t=${t},v1=${mac}`}});
};
let received=await webhook(eventRequest('checkout.session.completed',{subscription:'sub_fixture'},{signature:false}));assert.equal(received.status,400);assert.equal(providerReads,0);
received=await webhook(eventRequest('checkout.session.completed',{subscription:'sub_fixture'},{age:301}));assert.equal(received.status,400);assert.equal(providerReads,0);
received=await webhook(eventRequest('checkout.session.completed',{subscription:'sub_fixture'}));assert.equal(received.status,200);assert.equal(upserts.at(-1).plan,'pro');assert.equal(upserts.at(-1).status,'active');
stripeSub={...stripeSub,cancel_at_period_end:true};received=await webhook(eventRequest('customer.subscription.updated',{id:'sub_fixture'}));assert.equal(received.status,200);assert.equal(upserts.at(-1).plan,'pro');assert.equal(upserts.at(-1).cancel_at_period_end,true);
stripeSub={...stripeSub,status:'canceled'};received=await webhook(eventRequest('customer.subscription.deleted',{id:'sub_fixture'}));assert.equal(received.status,200);assert.equal(upserts.at(-1).plan,'free');assert.equal(upserts.at(-1).status,'canceled');
stripeSub={...stripeSub,status:'active',items:{data:[{price:{id:'price_fixture_unknown'}}]}};received=await webhook(eventRequest('customer.subscription.updated',{id:'sub_fixture'}));assert.equal(received.status,500);assert.equal(upserts.length,3,'An unrecognized price cannot change access');
console.log('Buyer readiness and signed webhook fixtures passed: blocked enrollment, customer portal, paid activation, cancellation and unknown-price refusal.');
