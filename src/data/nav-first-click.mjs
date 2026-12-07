// The server-rendered menu is usable while the search/navigation bundle loads.
export const navFirstClick = `(()=>{
 const header=document.currentScript?.previousElementSibling,nav=header?.querySelector(':scope > nav'),toggle=header?.querySelector('[data-menu]');
 if(!nav||!toggle)return;
 const closeSections=()=>nav.querySelectorAll('.pd-nav-item.open').forEach(item=>{item.classList.remove('open');item.querySelector('button').setAttribute('aria-expanded','false')});
 function toggleDrawer(open){
  if(open)nav.style.setProperty('--pd-nav-top',Math.max(0,header.getBoundingClientRect().bottom)+'px');
  else closeSections();
  nav.classList.toggle('open',open);toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-label',open?'Close navigation':'Open navigation');
 }
 header.addEventListener('click',event=>{
  if(header.hasAttribute('data-pd-nav-ready'))return;
  if(event.target.closest('[data-menu]')===toggle){toggleDrawer(!nav.classList.contains('open'));return;}
  const button=event.target.closest('.pd-nav-button');
  if(!button||!nav.contains(button))return;
  const item=button.parentElement,open=!item.classList.contains('open');
  closeSections();if(open){item.classList.add('open');button.setAttribute('aria-expanded','true')}
 });
 header.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!header.hasAttribute('data-pd-nav-ready')&&nav.classList.contains('open')){toggleDrawer(false);toggle.focus()}
 });
})();`;
