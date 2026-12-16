// Applies a saved theme choice before first paint. No choice means the system theme. Kept in a file: the CSP blocks inline scripts.
// On the static pages (docs, tools, legal) it also wires the header's [data-theme-set] buttons; the app has its own React switch.
(function () {
  var root = document.documentElement;
  var read = function () { try { var t = localStorage.getItem('dh-theme'); return t === 'light' || t === 'dark' ? t : 'system'; } catch (e) { return 'system'; } };
  var apply = function (t) {
    if (t === 'system') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', t);
    var bs = document.querySelectorAll('[data-theme-set]');
    for (var i = 0; i < bs.length; i++) bs[i].setAttribute('aria-pressed', String(bs[i].getAttribute('data-theme-set') === t));
  };
  apply(read());
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-theme-set]');
    if (!b) return;
    var t = b.getAttribute('data-theme-set');
    try { if (t === 'system') localStorage.removeItem('dh-theme'); else localStorage.setItem('dh-theme', t); } catch (err) { /* storage blocked: the choice lasts for this page */ }
    apply(t);
  });
  document.addEventListener('DOMContentLoaded', function () { apply(read()); });
})();
