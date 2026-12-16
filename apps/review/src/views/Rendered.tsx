import { parseDesign, tokensCss } from '@designhub/format/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { core, designFiles } from '../lib/core';
import { fixtureFiles } from '../lib/demo';

import { NO_BARS } from '../lib/near';

export type Theme = 'light' | 'dark';
const key = (id: string, theme: Theme) => `${id}:${theme}`;

/** The sample repo's screens, rendered by the same core the review app uses, in both themes. */
export function useRenders(ids: readonly string[], on: boolean) {
  const [html, setHtml] = useState<Record<string, string>>({});
  const files = useMemo(() => designFiles(fixtureFiles().files), []);
  const want = ids.join(',');
  useEffect(() => {
    if (!on) return;
    const css = tokensCss(parseDesign(files));
    for (const id of want.split(',')) {
      for (const theme of ['light', 'dark'] as const) {
        void core<{ html: string }>({ cmd: 'render', files, id, platform: 'web', theme, tokens_css: css, frame: false })
          .then((r) => setHtml((h) => ({ ...h, [key(id, theme)]: r.html })), () => undefined);
      }
    }
  }, [on, files, want]);
  return (id: string, theme: Theme) => html[key(id, theme)];
}

/** A 390px-wide render, scaled to fit its box. */
function Frame({ html, title, className = '' }: { html?: string; title: string; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / 390));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} className={`absolute inset-0 overflow-hidden ${className}`}>
      {html && scale > 0 ? (
        <iframe title={title} srcDoc={html + NO_BARS} sandbox="" tabIndex={-1} aria-hidden className="pointer-events-none absolute top-0 left-0 h-[824px] w-[390px] origin-top-left border-0" style={{ transform: `scale(${scale})` }} />
      ) : <div className="dh-shimmer size-full" />}
    </div>
  );
}

/** One screen in a phone, light on the left and dark on the right, with the seam sweeping between them. */
export function Split({ light, dark, title, className = '' }: { light?: string; dark?: string; title: string; className?: string }) {
  return (
    <div data-theme="dark" className={`rounded-sheet bg-canvas p-1.5 shadow-lg shadow-edge ${className}`}>
      <div className="relative aspect-[390/824] overflow-hidden rounded-panel" role="img" aria-label={`${title}, light and dark`}>
        <Frame html={light} title={`${title}, light`} />
        <Frame html={dark} title={`${title}, dark`} className="dh-dark-half" />
        <span aria-hidden className="dh-seam absolute inset-y-0 w-0.5 -translate-x-1/2 bg-accent" />
      </div>
    </div>
  );
}
