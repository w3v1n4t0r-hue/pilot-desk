const SUPABASE_URL='https://hqqgcfiaxcrzyuhtkzqg.supabase.co';
const SUPABASE_PUBLISHABLE_KEY='sb_publishable_Mj4GgPXqlild6Z_4k47Ypg_TeUvlyfQ';
let clientPromise;
export function getPilotDeskClient(){
 if(!clientPromise){
  clientPromise=import('https://esm.sh/@supabase/supabase-js@2.57.4').then(({createClient})=>{
   const client=createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{auth:{
    persistSession:true,autoRefreshToken:true,detectSessionInUrl:location.pathname==='/account.html'
   }});
   client.auth.onAuthStateChange((event, session) => {
    try {
     if (event === 'SIGNED_OUT' || (event === 'INITIAL_SESSION' && !session && navigator.onLine)) {
      localStorage.removeItem('pd-offline-calculator-access');
     } else if (navigator.onLine && session?.user && ['INITIAL_SESSION', 'SIGNED_IN', 'TOKEN_REFRESHED'].includes(event)) {
      localStorage.setItem('pd-offline-calculator-access', 'granted');
     }
    } catch { /* Signed-in users can still use calculators with storage disabled. */ }
   });
   window.__pilotDeskSupabase=client;
   return client;
  }).catch(error=>{clientPromise=null;throw error});
 }
 return clientPromise;
}
