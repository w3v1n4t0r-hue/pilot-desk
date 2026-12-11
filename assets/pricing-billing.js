(()=>{
'use strict';
const $=s=>document.querySelector(s);
const note=(msg,kind='')=>{const el=$('#pdPricingBillingStatus');if(!el)return;el.textContent=msg;el.dataset.kind=kind;el.hidden=!msg};
async function render(snapshot){
 const b=window.PilotDeskBilling;if(!b)return;const s=snapshot||await b.ready;
 const pro=$('#pdStartPro'),school=$('#pdStartSchool');
 const setAction=(button,label,enabled,action='')=>{
  if(!button)return;
  button.textContent=label;
  if('disabled' in button)button.disabled=!enabled;
  button.setAttribute('aria-disabled',String(!enabled));
  if(action)button.dataset.action=action;else delete button.dataset.action;
 };
 setAction(pro,'Start Pro',s.configured===true&&!s.error);
 setAction(school,'Start Flight School',s.schoolConfigured===true&&!s.error);
 if(s.isPro){
  setAction(pro,s.isSchool?'Manage Flight School':'Manage Pro',true,'portal');
  if(s.isSchool)setAction(school,'Manage Flight School',true,'portal');
  note(s.subscription.cancel_at_period_end?'Your paid plan remains active until the current billing period ends.':'Your PilotDesk '+(s.isSchool?'Flight School':'Pro')+' subscription is active.','good');
 }else if(s.configured===false){
  setAction(pro,'Pro checkout unavailable',false);
  note('New Pro subscriptions are unavailable right now. You can still use PilotDesk Free.','warn');
 }else if(s.configured!==true||s.error){
  setAction(pro,'Pro availability not verified',false);
  note('Pro checkout availability could not be verified. Reload this page to try again.','warn');
 }else note(s.session?'Pro stays attached to your PilotDesk account.':'Sign in to subscribe. Pro stays attached to your PilotDesk account.');
 if(new URL(location.href).searchParams.get('billing')==='cancelled'&&!s.isPro&&s.configured===true&&!s.error)note('Checkout was canceled.','warn');
}
document.addEventListener('click',async e=>{
 const btn=e.target.closest('[data-pd-checkout-plan],[data-action="portal"]');if(!btn)return;
 e.preventDefault();if(btn.disabled||btn.getAttribute('aria-disabled')==='true'||btn.getAttribute('aria-busy')==='true')return;
 try{
  btn.setAttribute('aria-busy','true');note('Opening secure billing…');
  if(btn.dataset.action==='portal')await window.PilotDeskBilling.portal();else await window.PilotDeskBilling.checkout(btn.dataset.pdCheckoutPlan||'pro');
 }catch(err){
  if(err.code==='sign_in_required'){location.assign('/account.html?next=%2Fpricing.html');return}
  note(err.message||'Unable to open billing.','bad');
 }finally{btn.removeAttribute('aria-busy');
 }
});
document.addEventListener('pilotdesk:billing',event=>render(event.detail));
const q=new URL(location.href).searchParams;if(q.get('billing')==='cancelled')note('Checkout was canceled.','warn');
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>render(),{once:true});else render();
})();