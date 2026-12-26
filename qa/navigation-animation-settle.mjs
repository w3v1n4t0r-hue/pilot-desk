// CSS transitions may be canceled and replaced during a responsive layout
// update. Waiting directly on Animation.finished rejects on cancellation.
// Require two quiet observations, with a hard deadline, before measuring
// the final menu layout rather than accepting a canceled promise as success.
export async function waitForNavigationAnimations(locator,timeout=5000){
  await locator.evaluate(async (nav,timeout)=>{
    const deadline=performance.now()+timeout;
    let idle=0;
    while(performance.now()<deadline){
      if(!nav.isConnected)throw new Error('Navigation detached before its animations settled');
      const active=nav.getAnimations().some(a=>a.pending||a.playState==='running'||a.playState==='paused');
      idle=active?0:idle+1;
      if(idle>=2)return;
      await new Promise(resolve=>setTimeout(resolve,16));
    }
    throw new Error('Navigation animations did not settle within '+timeout+' ms');
  },timeout);
}
