import { parseDesign, tokensCss } from '@designhub/format/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { core, designFiles, type ScreenInfo } from '../lib/core';
import { NO_BARS } from '../lib/near';
import type { Tree } from '../lib/twin';

export type Theme = 'light' | 'dark';
export interface Box { x: number; y: number; w: number; h: number }

/** design/ files of a snapshot, with their tokens as CSS, computed once per snapshot. */
export function useDesignFiles(all: Record<string, string> | undefined) {
  return useMemo(() => {
    if (!all) return undefined;
    const files = designFiles(all);
    let css = '';
    try { css = tokensCss(parseDesign(files)); } catch { /* broken tokens: the render shows unstyled, checks say why */ }
    return { files, css };
  }, [all]);
}

const cache = new Map<string, Promise<string>>();
/** One screen rendered by the core. Cached per request, so boards with many cards render each once. */
export function useScreenHtml(d: { files: Record<string, string>; css: string } | undefined, id: string | undefined, o: { state?: string; theme: Theme; platform?: string; proto?: boolean }) {
  const [html, setHtml] = useState<string>();
  const [err, setErr] = useState<string>();
  const key = d && id ? JSON.stringify([id, o.state ?? 'default', o.theme, o.platform ?? '', !!o.proto, d.css.length, Object.keys(d.files).length]) : '';
  useEffect(() => {
    if (!d || !id) return;
    let live = true;
    const k = `${key}|${hash(d.files)}`;
    if (!cache.has(k)) cache.set(k, core<{ html: string }>({ cmd: o.proto ? 'prototype' : 'render', files: d.files, id, state: o.state ?? 'default', ...(o.platform ? { platform: o.platform } : {}), theme: o.theme, tokens_css: d.css, frame: false, ...(o.proto ? { player: '/proto-player.js' } : {}) }).then((r) => r.html));
    cache.get(k)!.then((h) => { if (live) { setHtml(h); setErr(undefined); } }, (e: Error) => { cache.delete(k); if (live) setErr(e.message); });
    return () => { live = false; };
  }, [key, d, id, o.state, o.theme, o.platform, o.proto]);
  return { html, err };
}

const seen = new WeakMap<object, string>();
function hash(files: Record<string, string>) {
  let h = seen.get(files);
  if (h) return h;
  let x = 0x811c9dc5;
  for (const [p, t] of Object.entries(files)) for (const s of [p, t]) for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 0x01000193);
  h = (x >>> 0).toString(36);
  seen.set(files, h);
  return h;
}

/** The screens and patterns of a design folder, variants included. */
export function useScreens(files: Record<string, string> | undefined) {
  const [list, setList] = useState<ScreenInfo[]>();
  useEffect(() => {
    if (!files) return;
    let live = true;
    core<ScreenInfo[]>({ cmd: 'screens', files }).then((l) => live && setList(l), () => live && setList([]));
    return () => { live = false; };
  }, [files]);
  return list;
}

/** The node tree of a screen, with source lines: what Twin ties together. */
export function useTree(files: Record<string, string> | undefined, id: string | undefined) {
  const [tree, setTree] = useState<Tree>();
  useEffect(() => {
    if (!files || !id) { setTree(undefined); return; }
    let live = true;
    core<Tree>({ cmd: 'tree', files, id }).then((t) => live && setTree(t), () => live && setTree(undefined));
    return () => { live = false; };
  }, [files, id]);
  return tree;
}

/**
 * A rendered screen at its real width, scaled into its box. With `paths`, reports where each node sits,
 * in unscaled screen pixels, so tethers and outlines can point at it.
 */
export function Live({ html, title, width = 390, height = 844, scale, screen, paths, onBoxes, className = '' }: {
  html?: string; title: string; width?: number; height?: number; scale: number; screen?: string; paths?: string[]; onBoxes?: (b: Record<string, Box>) => void; className?: string;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const want = paths?.join('|') ?? '';
  useEffect(() => {
    const f = frame.current;
    if (!f || !html || !onBoxes || !screen) return;
    const measure = () => {
      const doc = f.contentDocument;
      if (!doc) return;
      const out: Record<string, Box> = {};
      for (const p of want.split('|').filter(Boolean)) {
        const el = doc.querySelector(`[data-dh="${CSS.escape(`${screen}#${p}`)}"]`);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (r.width && r.height) out[p] = { x: r.left, y: r.top, w: r.width, h: r.height };
      }
      onBoxes(out);
    };
    f.addEventListener('load', measure);
    if (f.contentDocument?.readyState === 'complete') measure();
    return () => f.removeEventListener('load', measure);
  }, [html, want, screen, onBoxes]);
  return (
    <div className={`relative overflow-hidden ${className}`} style={{ width: width * scale, height: height * scale }}>
      {html ? (
        // same origin, no scripts: the board can read where each part landed, the render can do nothing
        <iframe ref={frame} title={title} srcDoc={html + NO_BARS} sandbox="allow-same-origin" tabIndex={-1} aria-hidden
          className="pointer-events-none absolute top-0 left-0 origin-top-left border-0" style={{ width, height, transform: `scale(${scale})` }} />
      ) : <div className="dh-shimmer size-full" />}
    </div>
  );
}

/** The screen as a clickable prototype: taps, keys and sheets work. Scripts run in an opaque origin, so the page stays out of reach. */
export function Proto({ html, title, width = 390, height = 844, scale }: { html?: string | undefined; title: string; width?: number; height?: number; scale: number }) {
  return (
    <div className="relative overflow-hidden" style={{ width: width * scale, height: height * scale }}>
      {html
        ? <iframe title={title} srcDoc={html} sandbox="allow-scripts" className="absolute top-0 left-0 origin-top-left border-0" style={{ width, height, transform: `scale(${scale})` }} />
        : <div className="dh-shimmer size-full" />}
    </div>
  );
}

/** Every screen's node tree, for edges, x-ray and captions. */
export function useTrees(files: Record<string, string> | undefined, ids: string[]) {
  const [trees, setTrees] = useState<Record<string, Tree>>({});
  const want = ids.join(',');
  useEffect(() => {
    if (!files) return;
    let live = true;
    void Promise.all(want.split(',').filter(Boolean).map((id) => core<Tree>({ cmd: 'tree', files, id }).then((t) => [id, t] as const, () => undefined)))
      .then((r) => { if (live) setTrees(Object.fromEntries(r.filter((x): x is readonly [string, Tree] => !!x))); });
    return () => { live = false; };
  }, [files, want]);
  return trees;
}
