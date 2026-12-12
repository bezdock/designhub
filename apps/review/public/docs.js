// Docs pages: a Copy button on each code block, and the current page kept in view in the phone nav.
// A file, not inline, so the page keeps its strict script-src 'self' CSP. Without it the page works as is.
document.querySelectorAll('article pre').forEach(function (pre) {
  var b = document.createElement('button');
  b.type = 'button';
  b.className = 'copy';
  b.textContent = 'Copy';
  b.setAttribute('aria-label', 'Copy this code');
  b.addEventListener('click', function () {
    var code = pre.querySelector('code');
    navigator.clipboard && navigator.clipboard.writeText((code || pre).textContent.replace(/\n$/, '')).then(function () {
      b.textContent = 'Copied';
      setTimeout(function () { b.textContent = 'Copy'; }, 1500);
    });
  });
  pre.appendChild(b);
});
var cur = document.querySelector('.side a[aria-current]');
var side = document.querySelector('.side ul');
if (cur && side && side.scrollWidth > side.clientWidth) side.scrollLeft = cur.offsetLeft - (side.clientWidth - cur.offsetWidth) / 2;
