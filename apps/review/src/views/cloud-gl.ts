/**
 * The design/ cloud: five sheets of points, one per kind of file (tokens, icons, components, screens, flows),
 * each drawn with what it holds. Plain WebGL 1, no library. Loaded only when the section nears the screen.
 * Without WebGL it draws one still frame on a 2D canvas; under reduced motion it holds one still frame.
 */

export type View = { cx: number; cy: number; size: number };
type Pt = [x: number, y: number, z: number, layer: number, bright: number];

const LAYERS = 5;
const GAP = 0.36;
const PITCH = 0.6;
const DIST = 4.6;

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Points for every sheet, and one anchor per sheet for its callout. `q` scales the count for small screens. */
function build(q: number) {
  const rnd = seeded(11);
  const pts: Pt[] = [];
  const anchors: [number, number, number][] = [];
  for (let l = 0; l < LAYERS; l++) {
    const y = (l - 2) * GAP, dx = (l - 2) * 0.05;
    // drawn landscape, laid portrait like a page: x and z swap
    const at = (x: number, z: number): [number, number] => [dx + z * 0.9, x * 0.85];
    const put = (x: number, z: number, b: number, j = 0.012) => { const [px, pz] = at(x, z); pts.push([px + (rnd() - 0.5) * j, y + (rnd() - 0.5) * j * 0.5, pz + (rnd() - 0.5) * j, l, b]); };
    const mark = (x: number, z: number) => { const [px, pz] = at(x, z); anchors.push([px, y, pz]); };
    const seg = (x0: number, z0: number, x1: number, z1: number, per: number, b: number) => {
      const n = Math.max(2, Math.round(Math.hypot(x1 - x0, z1 - z0) * per * q));
      for (let i = 0; i <= n; i++) put(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, b);
    };
    const rect = (x0: number, z0: number, x1: number, z1: number, per: number, b: number) => {
      seg(x0, z0, x1, z0, per, b); seg(x1, z0, x1, z1, per, b); seg(x1, z1, x0, z1, per, b); seg(x0, z1, x0, z0, per, b);
    };
    const ring = (x: number, z: number, r: number, per: number, b: number) => {
      const n = Math.max(6, Math.round(Math.PI * 2 * r * per * q));
      for (let i = 0; i < n; i++) put(x + Math.cos((i / n) * Math.PI * 2) * r, z + Math.sin((i / n) * Math.PI * 2) * r, b);
    };
    // the sheet: a dense edge and a sparse fill
    rect(-1, -0.68, 1, 0.68, 150, 1);
    for (let i = 0, n = Math.round(650 * q); i < n; i++) put(-1 + rnd() * 2, -0.68 + rnd() * 1.36, 0.12, 0);
    if (l === 0) {
      // tokens: a grid of swatches
      for (let r = 0; r < 3; r++) for (let c = 0; c < 6; c++) rect(-0.82 + c * 0.28, -0.5 + r * 0.36, -0.62 + c * 0.28, -0.22 + r * 0.36, 90, 0.55);
      mark(0.68, -0.36);
    } else if (l === 1) {
      // icons: rings and crosses on a grid
      for (let c = 0; c < 4; c++) for (let r = 0; r < 2; r++) {
        const x = -0.66 + c * 0.44, z = -0.26 + r * 0.52;
        if ((c + r) % 2) ring(x, z, 0.13, 70, 0.6);
        else { seg(x - 0.13, z, x + 0.13, z, 80, 0.6); seg(x, z - 0.13, x, z + 0.13, 80, 0.6); }
      }
      mark(0.66, -0.26);
    } else if (l === 2) {
      // components: a button, an input, a row
      rect(-0.8, -0.48, -0.1, -0.22, 110, 0.7);
      rect(-0.8, -0.06, 0.8, 0.18, 90, 0.5);
      rect(-0.8, 0.32, 0.8, 0.52, 70, 0.4);
      ring(0.62, 0.42, 0.06, 80, 0.6);
      mark(0.8, -0.06);
    } else if (l === 3) {
      // screens: three phones
      for (let c = 0; c < 3; c++) {
        const x = -0.72 + c * 0.55;
        rect(x, -0.56, x + 0.34, 0.56, 110, 0.65);
        seg(x + 0.06, -0.4, x + 0.28, -0.4, 80, 0.45);
        seg(x + 0.06, 0.38, x + 0.28, 0.38, 80, 0.45);
      }
      mark(0.72, -0.2);
    } else {
      // flows: nodes joined in order
      const nodes = [[-0.7, -0.3], [-0.1, 0.25], [0.55, -0.2]] as const;
      nodes.forEach(([x, z], i) => {
        rect(x - 0.13, z - 0.1, x + 0.13, z + 0.1, 120, 0.75);
        const next = nodes[i + 1];
        if (next) seg(x + 0.13, z, next[0] - 0.13, next[1], 70, 0.45);
      });
      mark(0.55, -0.3);
    }
  }
  // dust between the sheets, never lit as current
  for (let i = 0, n = Math.round(500 * q); i < n; i++) pts.push([(rnd() - 0.5) * 1.6, (rnd() - 0.5) * GAP * 5, (rnd() - 0.5) * 2, -1, 0.05 + rnd() * 0.2]);
  return { pts, anchors };
}

/** Any CSS colour, as the browser resolves it, in 0..1 sRGB. */
function rgb(css: string): [number, number, number] {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const x = c.getContext('2d')!;
  x.fillStyle = css; x.fillRect(0, 0, 1, 1);
  const d = x.getImageData(0, 0, 1, 1).data;
  return [d[0]! / 255, d[1]! / 255, d[2]! / 255];
}

const VS = `
attribute vec4 a_p; attribute float a_b;
uniform float u_yaw, u_scale, u_dpr, u_active, u_dark;
uniform float u_lift[5];
uniform vec2 u_center, u_res;
uniform vec3 u_ink, u_acc;
varying vec4 v_c;
void main() {
  float lift = 0.0;
  for (int i = 0; i < 5; i++) if (abs(float(i) - a_p.w) < 0.5) lift = u_lift[i];
  vec3 p = vec3(a_p.x, a_p.y + lift, a_p.z);
  float cy = cos(u_yaw), sy = sin(u_yaw), cp = cos(${PITCH.toFixed(3)}), sp = sin(${PITCH.toFixed(3)});
  vec3 r = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy);
  vec3 v = vec3(r.x, r.y * cp - r.z * sp, r.y * sp + r.z * cp);
  float s = ${DIST.toFixed(1)} / (${DIST.toFixed(1)} - v.z);
  vec2 px = u_center + vec2(v.x, -v.y) * s * u_scale;
  gl_Position = vec4(px / u_res * 2.0 - 1.0, 0.0, 1.0);
  gl_Position.y = -gl_Position.y;
  bool on = abs(a_p.w - u_active) < 0.5;
  float a = (0.16 + 0.62 * a_b) * (on ? 1.25 : 0.7) * clamp(0.55 + v.z * 0.45, 0.3, 1.0);
  gl_PointSize = (1.3 + a_b * 1.2) * s * u_dpr * (u_dark > 0.5 ? 1.0 : 0.9);
  v_c = vec4(on && a_b > 0.4 ? u_acc : u_ink, min(a, 1.0));
}`;
const FS = `
precision mediump float;
varying vec4 v_c;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.15, d) * v_c.a;
  gl_FragColor = vec4(v_c.rgb * a, a);
}`;

export function startCloud(canvas: HTMLCanvasElement, opts: {
  view: () => View;
  /** Called after each frame with the active sheet's anchor, in CSS px on the canvas. */
  onAnchor: (x: number, y: number) => void;
  ink: string; accent: string; dark: boolean; still: boolean;
}) {
  const small = canvas.clientWidth < 640;
  const { pts, anchors } = build(small ? 0.6 : 1);
  const lift = new Float32Array(LAYERS);
  let active = 0, ink = rgb(opts.ink), acc = rgb(opts.accent), dark = opts.dark;
  let W = 0, H = 0, dpr = 1, view: View = { cx: 0, cy: 0, size: 1 }, raf = 0, last = 0, t = 0, onScreen = true;
  const yaw = () => -0.5 + (opts.still ? 0 : 0.32 * Math.sin(t * 0.16));

  /** The same projection as the vertex shader, for the anchor and the 2D fallback. */
  const project = (x: number, y: number, z: number, a: number) => {
    const cy = Math.cos(a), sy = Math.sin(a), cp = Math.cos(PITCH), sp = Math.sin(PITCH);
    const rx = x * cy + z * sy, rz = -x * sy + z * cy;
    const vy = y * cp - rz * sp, vz = y * sp + rz * cp;
    const s = DIST / (DIST - vz);
    return [view.cx + rx * s * view.size, view.cy - vy * s * view.size, vz] as const;
  };

  const gl = canvas.getContext('webgl', { antialias: false, premultipliedAlpha: true, alpha: true });
  let draw: () => void;
  if (gl) {
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog); gl.useProgram(prog);
    const data = new Float32Array(pts.length * 5);
    pts.forEach((p, i) => data.set(p, i * 5));
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const ap = gl.getAttribLocation(prog, 'a_p'), ab = gl.getAttribLocation(prog, 'a_b');
    gl.enableVertexAttribArray(ap); gl.vertexAttribPointer(ap, 4, gl.FLOAT, false, 20, 0);
    gl.enableVertexAttribArray(ab); gl.vertexAttribPointer(ab, 1, gl.FLOAT, false, 20, 16);
    const u = (n: string) => gl.getUniformLocation(prog, n);
    const U = { yaw: u('u_yaw'), scale: u('u_scale'), dpr: u('u_dpr'), active: u('u_active'), dark: u('u_dark'), lift: u('u_lift'), center: u('u_center'), res: u('u_res'), ink: u('u_ink'), acc: u('u_acc') };
    gl.enable(gl.BLEND);
    draw = () => {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      // dark adds light where points cross, so dense edges glow; light lays ink over the page
      gl.blendFunc(gl.ONE, dark ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(U.yaw, yaw()); gl.uniform1f(U.dpr, dpr);
      gl.uniform1f(U.active, active); gl.uniform1f(U.dark, dark ? 1 : 0); gl.uniform1fv(U.lift, lift);
      gl.uniform2f(U.res, canvas.width, canvas.height);
      gl.uniform3fv(U.ink, ink); gl.uniform3fv(U.acc, acc);
      // the shader works in device px, so the scale goes in device px too
      gl.uniform2f(U.center, view.cx * dpr, view.cy * dpr); gl.uniform1f(U.scale, view.size * dpr);
      gl.drawArrays(gl.POINTS, 0, pts.length);
    };
  } else {
    const x = canvas.getContext('2d')!;
    const css = (c: number[], a: number) => `rgba(${c.map((v) => Math.round(v * 255)).join(',')},${a})`;
    draw = () => {
      x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
      const a = yaw();
      for (const [px, py, pz, l, b] of pts) {
        const on = l === active;
        const [sx, sy, vz] = project(px, py + (lift[l] ?? 0), pz, a);
        x.fillStyle = css(on && b > 0.4 ? acc : ink, Math.min(1, (0.16 + 0.62 * b) * (on ? 1.25 : 0.7) * Math.max(0.3, Math.min(1, 0.55 + vz * 0.45))));
        // square points read heavier than the shader's soft round ones
        const r = (1.3 + b * 1.2) / 3;
        x.fillRect(sx - r, sy - r, r * 2, r * 2);
      }
    };
  }

  const frame = () => {
    draw();
    const [ax, ay, az] = anchors[active]!;
    const [sx, sy] = project(ax, ay + lift[active]!, az, yaw());
    opts.onAnchor(sx, sy);
  };
  const resize = () => {
    dpr = Math.min(2, devicePixelRatio || 1);
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    view = opts.view();
  };
  const step = (now: number) => {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
    last = now; t += dt;
    let moving = false;
    for (let l = 0; l < LAYERS; l++) {
      const goal = l === active ? 0.07 : 0;
      lift[l]! += (goal - lift[l]!) * Math.min(1, dt * 5);
      if (Math.abs(goal - lift[l]!) > 0.001) moving = true;
    }
    frame();
    raf = onScreen && !document.hidden && (!opts.still || moving) ? requestAnimationFrame(step) : 0;
  };
  const kick = () => { if (!raf && onScreen && !document.hidden) { last = 0; raf = requestAnimationFrame(step); } };

  resize();
  if (opts.still) lift[0] = 0.07;
  frame();
  kick();
  const ro = new ResizeObserver(() => { resize(); frame(); });
  ro.observe(canvas);
  const io = new IntersectionObserver(([e]) => { onScreen = !!e?.isIntersecting; kick(); });
  io.observe(canvas);
  document.addEventListener('visibilitychange', kick);

  return {
    setActive(i: number) {
      active = i;
      if (opts.still) { lift.fill(0); lift[i] = 0.07; frame(); } else kick();
    },
    setColors(nextInk: string, nextAcc: string, nextDark: boolean) { ink = rgb(nextInk); acc = rgb(nextAcc); dark = nextDark; frame(); },
    stop() { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); document.removeEventListener('visibilitychange', kick); },
  };
}
