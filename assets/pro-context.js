(()=>{
'use strict';
// Keep offers out of the workflow until the visitor gets a useful free result.
// A failed readiness check is not a reason to redirect or hide the tool.
const eligible=new Map();
function render(){
 const billing=window.PilotDeskBilling;
 let available=false;
 try{
  const state=billing?.snapshot?.();
  available=state?.configured===true&&state?.isPro===false&&!state.error;
 }catch{}
 for(const [id,ready] of eligible){
  const element=document.getElementById(id);
  if(element)element.hidden=!(ready&&available);
 }
}
window.PilotDeskProContext={set(id,ready){eligible.set(id,ready===true);render()}};
document.addEventListener('pilotdesk:billing',render);
})();
