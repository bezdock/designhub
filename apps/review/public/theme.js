// Applies a saved theme choice before first paint. No choice means the system theme. Kept in a file: the CSP blocks inline scripts.
try {
  var t = localStorage.getItem('dh-theme');
  if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
} catch (e) { /* storage blocked */ }
