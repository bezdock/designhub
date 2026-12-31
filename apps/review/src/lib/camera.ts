import { useSyncExternalStore } from 'react';

/** Where a board looks: world point (0,0) sits at screen (x,y), drawn k times its size. */
export interface Cam { x: number; y: number; k: number }
export interface Rect { x: number; y: number; w: number; h: number }

const MIN = 0.08;
const MAX = 2;
/** How far the zoom may drift from the one the board was last drawn sharp at. Past it the board is drawn again, mid-gesture. */
export const DRIFT = 1.5;
/** This long after the last step, in ms, the board has come to rest. */
const REST = 120;
const clamp = (k: number) => Math.min(MAX, Math.max(MIN, k));

/**
 * Pan and zoom for a board. It lives outside React: a step moves the board's layers and renders nothing,
 * so it costs the same with 5 screens on the board or 500.
 */
export class Camera {
  /** where the board looks right now */
  now: Cam = { x: 0, y: 0, k: 0.34 };
  /** the zoom the board is drawn sharp at: `now.k` at rest, a little behind it during a gesture */
  drawn = 0.34;
  /** true from a gesture's first step until the board has come to rest */
  moving = false;
  /** the board's own size on screen */
  size = { w: 0, h: 0 };
  private el: HTMLElement | null = null;
  private watchers = new Set<() => void>();
  private rest = 0;
  private frame = 0;

  watch = (f: () => void) => { this.watchers.add(f); return () => { this.watchers.delete(f); }; };

  /** The board this camera moves. Returns the clean-up. */
  attach = (el: HTMLElement) => {
    this.el = el;
    const measure = () => { this.size = { w: el.clientWidth, h: el.clientHeight }; };
    measure();
    const ro = new ResizeObserver(() => { measure(); this.tell(); });
    ro.observe(el);
    return () => { ro.disconnect(); this.stop(); clearTimeout(this.rest); this.moving = false; this.drawn = this.now.k; this.el = null; };
  };

  /** Whether a world rect is on the board, or within `margin` screen px of it. */
  sees = (x: number, y: number, w: number, h: number, margin: number) => {
    const { now: c, size } = this;
    const l = c.x + x * c.k, t = c.y + y * c.k;
    return l < size.w + margin && t < size.h + margin && l + w * c.k > -margin && t + h * c.k > -margin;
  };

  zoomAt = (px: number, py: number, f: number) => {
    this.stop();
    const c = this.now, k = clamp(c.k * f);
    this.put({ k, x: px - ((px - c.x) * k) / c.k, y: py - ((py - c.y) * k) / c.k });
  };

  panBy = (dx: number, dy: number) => { this.stop(); this.put({ ...this.now, x: this.now.x + dx, y: this.now.y + dy }); };

  zoomStep = (f: number) => { this.zoomAt(this.size.w / 2, this.size.h / 2, f); };

  /** Fit a world rect into the visible area, leaving room for panels at the edges. */
  fit = (r: Rect, pad: { l?: number; r?: number; t?: number; b?: number } = {}, cap = 1, smooth = true) => {
    const el = this.el;
    if (!el || !r.w || !r.h) return;
    const l = pad.l ?? 40, rr = pad.r ?? 40, t = pad.t ?? 120, b = pad.b ?? 90;
    const w = this.size.w - l - rr, h = this.size.h - t - b;
    const k = clamp(Math.min(cap, w / r.w, h / r.h));
    const to = { k, x: l + (w - r.w * k) / 2 - r.x * k, y: t + (h - r.h * k) / 2 - r.y * k };
    this.stop();
    if (smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches) this.glide(el, to);
    else { this.put(to); this.settle(); }
  };

  private glide(el: HTMLElement, to: Cam) {
    const from = this.now;
    const token = (name: string) => getComputedStyle(el).getPropertyValue(name).trim();
    const slow = token('--motion-duration-slow');
    // an empty animation is only the clock: the browser works out the easing curve the token names
    const clock = el.animate([], { duration: parseFloat(slow) * (slow.endsWith('ms') ? 1 : 1000), easing: token('--motion-ease-out') });
    const step = () => {
      const p = clock.effect?.getComputedTiming().progress ?? 1;
      const at = (a: number, b: number) => a + (b - a) * p;
      this.put({ x: at(from.x, to.x), y: at(from.y, to.y), k: at(from.k, to.k) });
      if (p < 1) this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  private stop() { cancelAnimationFrame(this.frame); }

  private put(to: Cam) {
    this.now = to;
    const off = to.k / this.drawn;
    if (off > DRIFT || off < 1 / DRIFT) this.drawn = to.k;
    this.moving = true;
    clearTimeout(this.rest);
    this.rest = window.setTimeout(() => this.settle(), REST);
    this.tell();
  }

  private settle() { clearTimeout(this.rest); this.moving = false; this.drawn = this.now.k; this.tell(); }

  private tell() { for (const f of this.watchers) f(); }
}

/** The zoom the board is drawn at. Changes a few times in a long zoom and once at its end, not on every step. */
export const useDrawnZoom = (camera: Camera) => useSyncExternalStore(camera.watch, () => camera.drawn);

/** The zoom in whole percent, as it changes. */
export const useZoomPercent = (camera: Camera) => useSyncExternalStore(camera.watch, () => Math.round(camera.now.k * 100));
