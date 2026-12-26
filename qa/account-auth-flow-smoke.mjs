import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../assets/account.js',import.meta.url),'utf8');
const extract=prefix=>source.split('\n').find(line=>line.startsWith(prefix));
const origin='https://pd.test',tool='/calculators/crosswind/?runway=350&windDir=320&windSpeed=18#calculator';
const controls={
  '#pdNewPassword':{value:'test-only-password'},
  '#pdConfirmPassword':{value:'test-only-password'},
  '#pdRecoveryForm button[type="submit"]':{}
};
let updated='',signedOut=false,statusText='',historyPath='',resetDestination='';
const state={recoveryMode:true,session:{user:{id:'fixture'}},client:{auth:{updateUser:async({password})=>{updated=password;return{error:null}},signOut:async()=>{signedOut=true;return{error:null}},resetPasswordForEmail:async(email,options)=>{resetDestination=options.redirectTo;return{error:null}}}}};
const context={
  URL,state,$:selector=>controls[selector],withBusy:async(_button,work)=>work(),withAuthEmailRequest:async(_action,_button,work)=>work(),
  status:text=>{statusText=text},history:{replaceState:(_state,_title,path)=>{historyPath=path}},
  location:{origin,pathname:'/account.html',href:origin+'/account.html'},
  renderSignedOut:()=>{},console
};
vm.createContext(context);
vm.runInContext([extract('const safeNext='),extract('const redirectUrl='),extract('async function requestPasswordReset('),extract('async function updatePassword(')].join('\n'),context);
const run=code=>vm.runInContext(code,context);
function setNext(next){
 const url=new URL('/account.html',origin);
 if(next!==null)url.searchParams.set('next',next);
 url.searchParams.set('code','fixture');url.searchParams.set('type','recovery');url.hash='access_token=fixture';
 context.location.href=url.href;
}
let prevented=false;context.event={preventDefault:()=>{prevented=true},submitter:{}};
for(const next of [tool,null,'https://example.invalid/','//example.invalid/','https://pd.test//example.invalid/','/account.html','/index.html','/']){
 setNext(next);
 const expected=next===tool?tool:null;
 assert.equal(run('safeNext()'),expected||'');
 await run("requestPasswordReset('pilot@example.invalid',null)");
 const redirect=new URL(resetDestination);
 assert.equal(redirect.origin,origin);assert.equal(redirect.pathname,'/account.html');assert.equal(redirect.searchParams.get('next'),expected);
 controls['#pdNewPassword'].value=controls['#pdConfirmPassword'].value='test-only-password';
 state.recoveryMode=true;state.session={user:{id:'fixture'}};signedOut=false;
 await run('updatePassword(event)');
 const clean=new URL(historyPath,origin);
 assert(prevented&&updated==='test-only-password'&&signedOut&&!state.recoveryMode&&state.session===null);
 assert.equal(statusText,'Password updated. Sign in with your new password.');
 assert.equal(clean.pathname,'/account.html');assert.equal(clean.searchParams.get('next'),expected);
 assert.deepEqual([...clean.searchParams.keys()],expected?['next']:[]);
 assert.equal(clean.hash,'');assert(!controls['#pdNewPassword'].value&&!controls['#pdConfirmPassword'].value);
}
updated='';signedOut=false;controls['#pdNewPassword'].value='test-only-password';controls['#pdConfirmPassword'].value='different-password';
await run('updatePassword(event)');
assert(!updated&&!signedOut&&statusText==='The new passwords do not match.');
console.log('Account recovery smoke: valid tool URL survives reset, unsafe/self destinations dropped, callback data scrubbed, and mismatched passwords blocked.');

// Review the scheduled return guard independently of account dashboard rendering.
const returnSource=source.slice(source.indexOf('function scheduleToolReturn('),source.indexOf('async function renderSignedIn('));
let scheduled=null,assigned='';
context.location.assign=value=>{assigned=value};
context.setTimeout=fn=>{scheduled=fn;return 1};
context.clearTimeout=()=>{scheduled=null};
vm.runInContext(extract('const ownerView=')+'\n'+returnSource,context);
setNext(tool);state.recoveryMode=false;state.session={user:{id:'fixture'}};state.redirectTimer=null;
assert.equal(run('scheduleToolReturn(state.session.user)'),true);
assert.equal(run('scheduleToolReturn(state.session.user)'),true);assert(state.redirectTimer);
state.session=null;scheduled();assert.equal(assigned,'','Sign-out must cancel a pending tool return');
state.session={user:{id:'fixture'}};state.recoveryMode=true;
assert.equal(run('scheduleToolReturn(state.session.user)'),false);
state.recoveryMode=false;setNext('https://example.invalid/');
assert.equal(run('scheduleToolReturn(state.session.user)'),false);
setNext(tool);const owner=new URL(context.location.href);owner.searchParams.set('owner','1');context.location.href=owner.href;
assert.equal(run('scheduleToolReturn(state.session.user)'),false);
setNext(tool);assert.equal(run('scheduleToolReturn(state.session.user)'),true);scheduled();
assert.equal(assigned,tool);
console.log('Tool return guards passed: duplicate scheduling, sign-out, recovery, unsafe destination, owner mode and verified session.');
