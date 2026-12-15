/* DesignHub prototype player. Runs the handlers of rendered screens: navigation, states, overlays, gestures,
   keys and token-driven transitions. No dependencies; talks to a parent frame with postMessage. */
(function () {
  'use strict';
  var metaEl = document.getElementById('dh-proto');
  if (!metaEl) return;
  var meta = JSON.parse(metaEl.textContent);
  var stage = document.getElementById('dh-stage');
  var layer = document.getElementById('dh-layer');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var cur = { screen: meta.start, state: 'default', overlay: null, overlayState: 'default', history: [] };
  var result = 'done';
  var timers = [];

  function tpl(screen, state) {
    return document.querySelector('template[data-screen="' + screen + '"][data-state="' + state + '"]') ||
      document.querySelector('template[data-screen="' + screen + '"][data-state="default"]');
  }
  // custom properties come back unresolved (`var(--a) var(--b)`), so resolve references by hand
  function cssVar(name, depth) {
    var v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    if ((depth || 0) > 4) return v;
    return v.replace(/var\((--[\w-]+)\)/g, function (_, n) { return cssVar(n, (depth || 0) + 1); });
  }
  function motion(name) {
    var m = name && meta.motion[name];
    var preset = m ? (reduced ? m.reduced || 'fade' : m.preset || 'fade') : 'fade';
    var raw = m ? cssVar(m.var) : '';
    var ms = /([\d.]+)(ms|s)/.exec(raw);
    var dur = ms ? parseFloat(ms[1]) * (ms[2] === 's' ? 1000 : 1) : 200;
    var ease = /cubic-bezier\([^)]*\)/.exec(raw);
    return { preset: preset, duration: preset === 'none' ? 0 : dur, easing: ease ? ease[0] : 'ease' };
  }
  var frames = {
    push: [[{ transform: 'translateX(100%)' }, { transform: 'none' }], [{ transform: 'none' }, { transform: 'translateX(-30%)', opacity: 0.6 }]],
    pop: [[{ transform: 'translateX(-30%)', opacity: 0.6 }, { transform: 'none', opacity: 1 }], [{ transform: 'none' }, { transform: 'translateX(100%)' }]],
    'slide-up': [[{ transform: 'translateY(100%)' }, { transform: 'none' }], [{ opacity: 1 }, { opacity: 1 }]],
    scale: [[{ transform: 'scale(.94)', opacity: 0 }, { transform: 'none', opacity: 1 }], [{ opacity: 1 }, { opacity: 0 }]],
    fade: [[{ opacity: 0 }, { opacity: 1 }], [{ opacity: 1 }, { opacity: 0 }]],
    shared: [[{ opacity: 0 }, { opacity: 1 }], [{ opacity: 1 }, { opacity: 0 }]],
    none: [[{}, {}], [{}, {}]]
  };
  function post() {
    if (window.parent !== window) {
      window.parent.postMessage({ type: 'dh-nav', screen: cur.screen, state: cur.state, overlay: cur.overlay, overlayState: cur.overlayState, depth: cur.history.length }, '*');
    }
  }
  function clearTimers() { timers.forEach(clearTimeout); timers = []; }

  function handlersFor(screen) { return meta.handlers[screen] || []; }

  function run(h, scope) {
    var m = motion(h.with);
    switch (h.verb) {
      case 'go':
        cur.history.push({ screen: cur.screen, state: cur.state });
        closeOverlay(true);
        show(h.target, 'default', m.preset === 'fade' ? m : m, false);
        break;
      case 'back':
        if (cur.overlay) { closeOverlay(false, m); break; }
        var prev = cur.history.pop();
        if (prev) show(prev.screen, prev.state, Object.assign({}, m, { preset: reduced ? m.preset : (m.preset === 'push' ? 'pop' : m.preset) }), false);
        break;
      case 'close':
        closeOverlay(false, m);
        break;
      case 'open':
        var parts = String(h.target || '').split(' ');
        openOverlay(parts[parts.length - 1], m);
        break;
      case 'state':
        if (scope === 'overlay') { cur.overlayState = h.target; mountOverlay(cur.overlay, cur.overlayState, motion(h.with)); }
        else show(cur.screen, h.target, m, true);
        settle(h, scope);
        break;
      case 'haptic':
        if (navigator.vibrate) navigator.vibrate(10);
        break;
      case 'focus':
        var all = Array.prototype.slice.call(document.querySelectorAll('[data-dh-kind="' + String(h.target).replace(/^next /, '') + '"]'));
        var i = all.indexOf(document.activeElement);
        var next = all[(i + 1) % all.length];
        if (next) { next.setAttribute('tabindex', '0'); next.focus(); }
        break;
      case 'toggle':
        var el = document.querySelector('[data-dh$="' + h.target + '"]');
        if (el) el.setAttribute('aria-pressed', el.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
        break;
    }
    post();
  }

  /* async results: after entering a state from a node that also handles done or error, fire one of them */
  function settle(h, scope) {
    var screen = scope === 'overlay' ? cur.overlay : cur.screen;
    var follow = handlersFor(screen).filter(function (x) { return x.node === h.node && (x.event === 'done' || x.event === 'error'); });
    if (!follow.length) return;
    timers.push(setTimeout(function () {
      var pick = follow.filter(function (x) { return x.event === result; })[0];
      if (pick) run(pick, scope);
    }, 900));
  }

  function animate(el, kind, m) {
    if (!el || !el.animate || !m || !m.duration) return;
    var f = frames[m.preset] || frames.fade;
    el.animate(f[kind === 'in' ? 0 : 1], { duration: m.duration, easing: m.easing, fill: kind === 'out' ? 'forwards' : 'none' });
  }

  function show(screen, state, m, inPlace) {
    clearTimers();
    var t = tpl(screen, state);
    if (!t) return;
    var old = stage.firstElementChild;
    if (old && m && m.duration && !inPlace) {
      var ghost = old.cloneNode(true);
      ghost.style.position = 'absolute';
      ghost.style.inset = '0';
      ghost.style.pointerEvents = 'none';
      ghost.setAttribute('aria-hidden', 'true');
      stage.appendChild(ghost);
      animate(ghost, 'out', m);
      setTimeout(function () { ghost.remove(); }, m.duration + 20);
    }
    if (old) old.remove();
    var node = t.content.firstElementChild.cloneNode(true);
    stage.insertBefore(node, stage.firstChild);
    cur.screen = screen;
    cur.state = state;
    wire(node, screen, 'screen');
    if (inPlace) animate(node, 'in', Object.assign({}, m, { preset: 'fade' }));
    else animate(node, 'in', m);
    fire(screen, 'enter', 'screen');
    post();
  }

  function mountOverlay(id, state, m) {
    var t = tpl(id, state);
    if (!t) return;
    layer.innerHTML = '';
    var scrim = document.createElement('div');
    scrim.className = 'dh-scrim';
    scrim.addEventListener('click', function () { closeOverlay(false, motion(null)); });
    layer.appendChild(scrim);
    var node = t.content.firstElementChild.cloneNode(true);
    node.setAttribute('role', node.getAttribute('data-overlay') === 'toast' ? 'status' : 'dialog');
    node.setAttribute('aria-modal', 'true');
    layer.appendChild(node);
    wire(node, id, 'overlay');
    if (m) animate(node, 'in', m);
    var f = node.querySelector('button,input,[tabindex]');
    if (f) f.focus();
    if (node.getAttribute('data-overlay') === 'toast') timers.push(setTimeout(function () { closeOverlay(false, m); }, 3000));
  }
  function openOverlay(id, m) {
    cur.overlay = id;
    cur.overlayState = 'default';
    mountOverlay(id, 'default', m);
    post();
  }
  function closeOverlay(silent, m) {
    if (!cur.overlay) return;
    var node = layer.querySelector('.dh-overlay');
    cur.overlay = null;
    if (node && m && m.duration && !silent) {
      var f = frames[m.preset] || frames.fade;
      var back = [f[0][1], f[0][0]];
      var a = node.animate ? node.animate(back, { duration: m.duration, easing: m.easing, fill: 'forwards' }) : null;
      if (a) a.onfinish = function () { layer.innerHTML = ''; };
      else layer.innerHTML = '';
    } else layer.innerHTML = '';
    if (!silent) post();
  }

  function fire(screen, event, scope) {
    handlersFor(screen).forEach(function (h) { if (!h.node && h.event === event) run(h, scope); });
  }

  function wire(root, screen, scope) {
    handlersFor(screen).forEach(function (h) {
      if (!h.node) return;
      var els = root.querySelectorAll('[data-dh="' + h.node.replace(/"/g, '\\"') + '"]');
      Array.prototype.forEach.call(els, function (el) {
        if (h.event === 'click' || h.event === 'submit') {
          el.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); run(h, scope); });
          if (!/^(BUTTON|A|INPUT)$/.test(el.tagName)) {
            el.setAttribute('tabindex', '0');
            el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); run(h, scope); } });
          }
        } else if (h.event === 'hover') {
          el.addEventListener('pointerenter', function () { run(h, scope); });
        } else if (h.event === 'focus') {
          el.addEventListener('focus', function () { run(h, scope); });
        } else if (h.event === 'swipe-left' || h.event === 'swipe-right') {
          var x0 = null;
          el.addEventListener('pointerdown', function (e) { x0 = e.clientX; });
          el.addEventListener('pointerup', function (e) {
            if (x0 === null) return;
            var dx = e.clientX - x0;
            x0 = null;
            if ((h.event === 'swipe-left' && dx < -60) || (h.event === 'swipe-right' && dx > 60)) { e.stopPropagation(); run(h, scope); }
          });
        } else if (h.event === 'long-press') {
          var t = null;
          el.addEventListener('pointerdown', function () { t = setTimeout(function () { t = null; run(h, scope); }, 500); });
          ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) { el.addEventListener(ev, function () { if (t) clearTimeout(t); }); });
          el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
        }
      });
    });
  }

  var KEYS = { esc: 'Escape', enter: 'Enter', space: ' ', tab: 'Tab', up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
  document.addEventListener('keydown', function (e) {
    if (e.target && /^(INPUT|TEXTAREA)$/.test(e.target.tagName) && e.key !== 'Escape') return;
    var scope = cur.overlay ? 'overlay' : 'screen';
    var screen = cur.overlay || cur.screen;
    var hit = handlersFor(screen).filter(function (h) { return h.event === 'key' && (KEYS[h.arg] || h.arg) === e.key; })[0];
    if (hit) { e.preventDefault(); run(hit, scope); }
  });

  /* clicks on parts with no handler flash the hotspots, as in design tools */
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented) return;
    document.body.classList.add('dh-hotspots');
    setTimeout(function () { if (!hotspots) document.body.classList.remove('dh-hotspots'); }, 600);
  });
  var hotspots = false;

  window.addEventListener('message', function (e) {
    var d = e.data || {};
    if (d.type === 'dh-go') { cur.history = []; closeOverlay(true); show(d.screen, d.state || 'default', null, true); if (d.overlay) openOverlay(d.overlay, null); }
    if (d.type === 'dh-result') result = d.value === 'error' ? 'error' : 'done';
    if (d.type === 'dh-hotspots') { hotspots = !!d.on; document.body.classList.toggle('dh-hotspots', hotspots); }
    if (d.type === 'dh-theme') document.documentElement.setAttribute('data-theme', d.theme);
    if (d.type === 'dh-back') run({ verb: 'back' }, cur.overlay ? 'overlay' : 'screen');
  });

  window.designhub = {
    go: function (s, st) { show(s, st || 'default', null, true); },
    state: function () { return { screen: cur.screen, state: cur.state, overlay: cur.overlay }; },
    result: function (r) { result = r; }
  };
  show(meta.start, 'default', null, true);
})();
