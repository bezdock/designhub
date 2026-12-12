// Runs before first paint (a file, not inline, so the page can ship a strict script-src 'self' CSP).
// Same rule as src/lib/route.ts: other routes swap the prerendered landing for the app frame, or for nothing
// on /setup and on a sign-in error, which are not the inbox.
(function () {
  var q = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.slice(1));
  var signedIn = /(?:^|;\s*)dh_in=1/.test(document.cookie);
  var appRoot = document.documentElement.hasAttribute('data-dh-app-root');
  if (location.pathname === '/' && !appRoot && !q.has('demo') && !q.has('signin') && !q.has('repo') && !h.has('auth_error')) return;
  var r = document.getElementById('root');
  var si = (q.has('signin') || h.has('auth_error')) && !signedIn;
  var tpl = document.getElementById(si ? 'dh-signin' : 'dh-shell');
  r.innerHTML = location.pathname === '/setup' || (si && h.has('auth_error')) || !tpl ? '' : tpl.innerHTML;
})();
