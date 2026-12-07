const grantKey = 'pd-offline-calculator-access';
const root = document.documentElement;
const message = document.querySelector('[data-calculator-access]');
const link = message.querySelector('a');
const destination = new URL('/account.html', location.origin);
destination.searchParams.set('next', location.pathname + location.search + location.hash);
link.href = destination.href;

function hasOfflineGrant() {
  try { return localStorage.getItem(grantKey) === 'granted'; }
  catch { return false; }
}

function showCalculator() {
  root.removeAttribute('data-calculator-locked');
}

function showSignIn(text) {
  root.setAttribute('data-calculator-locked', '');
  message.querySelector('p').textContent = text;
  link.hidden = !navigator.onLine;
}

let accessCheck = 0;
async function checkAccess() {
  const check = ++accessCheck;
  if (!navigator.onLine) {
    if (hasOfflineGrant()) showCalculator();
    else showSignIn('Connect to the internet and sign in once to use cached calculators offline.');
    return;
  }

  const timer = setTimeout(() => {
    if (check !== accessCheck) return;
    accessCheck++;
    showSignIn('PilotDesk could not check your session. Try signing in again.');
  }, 10000);
  try {
    const { getPilotDeskClient } = await import('/assets/supabase-client.js');
    const client = await getPilotDeskClient();
    const { data, error } = await client.auth.getSession();
    if (error && error.name !== 'AuthSessionMissingError') throw error;
    if (check !== accessCheck) return;
    if (data.session?.user) {
      showCalculator();
      return;
    }
    showSignIn('Sign in with a free PilotDesk account to use this calculator.');
  } catch {
    if (check === accessCheck) showSignIn('PilotDesk could not check your session. Try signing in again.');
  } finally {
    clearTimeout(timer);
  }
}

addEventListener('online', checkAccess);
addEventListener('offline', checkAccess);
addEventListener('storage', event => {
  if (event.key === null || (event.key === grantKey && !event.newValue)) {
    showSignIn('Sign in with a free PilotDesk account to use this calculator.');
    checkAccess();
  }
});
checkAccess();
