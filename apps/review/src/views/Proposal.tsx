import { pairContrast, pairParts, type ReviewItem, tokensCss } from '@designhub/format/core';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { core, designFiles } from '../lib/core';
import { type Design, type Loaded, themeSets } from '../lib/model';

/** Every contrast pair the system declares, across its token files. */
function pairsOf(design: Design) {
  return design.tokenFiles.flatMap((f) => f.meta?.pairs ?? []);
}

/** Pairs that pass, per theme: the "3 of 4 pass" under each phone. */
function passCounts(design: Design): Record<string, { ok: number; all: number }> {
  const pairs = pairsOf(design);
  const out: Record<string, { ok: number; all: number }> = {};
  for (const { theme, set } of themeSets(design)) {
    let ok = 0;
    let all = 0;
    for (const p of pairs) {
      if (pairParts(p).exempt) continue;
      try { const c = pairContrast(set, p); if (c) { all++; if (c.ok) ok++; } } catch { all++; }
    }
    out[theme || 'light'] = { ok, all };
  }
  return out;
}

/** One rendered screen, 390 wide, scaled to its box. */
function Shot({ html, title }: { html?: string; title: string }) {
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
    <div ref={box} className="absolute inset-0 overflow-hidden">
      {html && scale > 0
        ? <iframe title={title} srcDoc={html} sandbox="" tabIndex={-1} className="pointer-events-none absolute top-0 left-0 h-[844px] w-[390px] origin-top-left border-0" style={{ transform: `scale(${scale})` }} />
        : <div aria-hidden className="dh-shimmer size-full" />}
    </div>
  );
}

/** A phone: a thick ink bezel around the render. */
function Phone({ html, title, dark }: { html?: string; title: string; dark: boolean }) {
  return (
    <div data-theme="dark" className={`rounded-sheet border-[clamp(0.25rem,0.6vw,0.375rem)] bg-canvas shadow-lg shadow-edge ${dark ? 'border-canvas' : 'border-raised'}`}>
      <div className="relative aspect-[390/844] overflow-hidden rounded-panel" role="img" aria-label={title}>
        <Shot html={html} title={title} />
      </div>
    </div>
  );
}

/** The screen in light and dark, side by side, each with how many contrast pairs pass. */
export function Phones({ files, css, id, design, themes = ['light', 'dark'], board = false }: {
  files: Record<string, string>; css: string; id: string; design: Design; themes?: ('light' | 'dark')[]; board?: boolean;
}) {
  const [html, setHtml] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    setHtml({});
    for (const theme of ['light', 'dark'] as const) {
      core<{ html: string }>({ cmd: 'render', files, id, platform: 'web', theme, tokens_css: css, frame: false })
        .then((r) => live && setHtml((h) => ({ ...h, [theme]: r.html })), () => undefined);
    }
    return () => { live = false; };
  }, [files, css, id]);
  const pass = passCounts(design);
  const phones = (
    <div className={`grid gap-[clamp(0.75rem,2.5vw,2.5rem)] ${themes.length > 1 ? 'grid-cols-2' : 'mx-auto w-full max-w-[16rem] grid-cols-1'}`}>
      {themes.map((t) => {
        const p = pass[t];
        const low = p && p.ok < p.all;
        return (
          <figure key={t} className="grid min-w-0 gap-2.5">
            <Phone html={html[t]} title={`${id}, ${t}`} dark={t === 'dark'} />
            <figcaption className="flex items-center justify-between gap-2 px-0.5 text-caption text-ink-muted">
              <span className="capitalize">{t}</span>
              {p && p.all > 0 && <span className={board ? (low ? 'text-status-deprecated' : 'text-status-approved') : ''}>{p.ok} of {p.all} pass</span>}
            </figcaption>
          </figure>
        );
      })}
    </div>
  );
  if (!board) return phones;
  return (
    <div className="dh-canvas rounded-sheet border border-line px-[clamp(1rem,4vw,3rem)] py-[clamp(1.25rem,3vw,2.25rem)]">
      <div className="mx-auto max-w-xl">{phones}</div>
    </div>
  );
}

/** Who proposed the change and what they were asked, from the pull request. */
export function Asked({ loaded: l, item }: { loaded: Loaded; item: ReviewItem }) {
  const t = l.target;
  const who = item.by === 'agent' ? 'An agent' : `@${item.by}`;
  return (
    <div className="rounded-sheet border border-line bg-panel/75 p-4 shadow-md shadow-edge backdrop-blur-xl">
      <p className="text-caption text-ink-muted">{who} proposed this{t.kind === 'pr' ? ` on #${t.number}` : ` on ${t.ref}`}</p>
      {t.kind === 'pr' && t.title && <p className="mt-1 text-body font-semibold text-ink">“{t.title}”</p>}
      <p className="mt-1 font-mono text-code text-ink-muted">{t.ref}</p>
    </div>
  );
}

/** A small headed group in the right column, as on the canvas: label and aside above a card. */
export function Group({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2" aria-label={title}>
      <header className="flex items-baseline justify-between gap-3 text-caption font-semibold text-ink-muted">
        <h3>{title}</h3>{aside && <span className="font-medium">{aside}</span>}
      </header>
      <div className="rounded-sheet border border-line bg-panel/75 p-4 shadow-md shadow-edge backdrop-blur-xl">{children}</div>
    </section>
  );
}

/** Contrast pairs as one compact table: Lc in each theme and pass or low. */
export function ContrastCard({ design }: { design: Design }) {
  const pairs = pairsOf(design).filter((p) => !pairParts(p).exempt);
  const sets = themeSets(design);
  if (!pairs.length) return null;
  return (
    <Group title="Contrast" aside="APCA and WCAG">
      <table className="w-full text-body-sm">
        <thead>
          <tr className="text-left text-caption text-ink-muted">
            <th className="pb-1.5 font-medium">Pair</th>
            {sets.map(({ theme }) => <th key={theme} className="w-12 pb-1.5 font-medium capitalize">{theme || 'Value'}</th>)}
            <th className="w-14 pb-1.5"><span className="sr-only">Result</span></th>
          </tr>
        </thead>
        <tbody>
          {pairs.map((pair) => {
            const { fg, bg } = pairParts(pair);
            const cs = sets.map(({ set }) => { try { return pairContrast(set, pair); } catch { return undefined; } });
            const ok = cs.every((c) => c?.ok);
            return (
              <tr key={`${fg}/${bg}`}>
                <td className="py-1 pr-2 font-mono text-code text-ink">{fg.replace('color.', '')} <span className="text-ink-faint">on</span> {bg.replace('color.', '')}</td>
                {cs.map((c, i) => <td key={i} className="py-1 font-mono text-code text-ink">{c ? Math.abs(c.lc) : '?'}</td>)}
                <td className="py-1 text-right">
                  <span className={`inline-flex h-6 items-center rounded-full border border-line bg-canvas px-2 text-caption font-medium ${ok ? 'text-status-approved' : 'text-status-deprecated'}`}>{ok ? 'Pass' : 'Low'}</span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Group>
  );
}

/** Files the pull request touches under design/, with lines added or changed. */
export function FilesCard({ loaded: l }: { loaded: Loaded }) {
  if (!l.base) return null;
  const head = l.head.files;
  const base = l.base.files;
  const rows = Object.keys(head).filter((p) => p.startsWith('design/') && !p.startsWith('design/generated/') && head[p] !== base[p]).sort().map((p) => {
    const was = base[p];
    const now = head[p]!.split('\n');
    if (was === undefined) return { p, mark: `+${now.length}`, add: true };
    const old = new Set(was.split('\n'));
    return { p, mark: `~${now.filter((x) => !old.has(x)).length}`, add: false };
  });
  if (!rows.length) return null;
  return (
    <Group title="Files" aside={`${rows.length} changed`}>
      <ul className="-my-1 divide-y divide-line">
        {rows.map((r) => (
          <li key={r.p} className="flex items-center justify-between gap-3 py-2.5">
            <span className="min-w-0 truncate font-mono text-code text-ink">{r.p}</span>
            <span className={`shrink-0 font-mono text-code ${r.add ? 'text-status-approved' : 'text-ink-muted'}`}>{r.mark}</span>
          </li>
        ))}
      </ul>
    </Group>
  );
}

/** The design check on this file in one line: passed, or how many problems. */
export function CheckNote({ errors, warnings }: { errors: number; warnings: number }) {
  return (
    <section aria-label="Checks" className="flex items-start gap-2.5 rounded-sheet border border-line bg-panel/75 p-4 shadow-md shadow-edge backdrop-blur-xl">
      <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${errors ? 'bg-reject' : 'bg-approve'}`} />
      <p className="text-body-sm text-ink-muted">
        <strong className="font-semibold text-ink">{errors ? `${errors} blocking ${errors === 1 ? 'problem' : 'problems'}.` : 'Design check passed.'}</strong>{' '}
        {errors ? 'Approve stays off until they are fixed.' : `Tokens and contracts only, no raw colours or sizes${warnings ? `, ${warnings} ${warnings === 1 ? 'warning' : 'warnings'}` : ''}.`}
      </p>
    </section>
  );
}

/** Two small phones, light and dark, for a screen's row in the inbox. */
export function MiniPhones({ loaded: l, id }: { loaded: Loaded; id: string }) {
  const files = useMemo(() => designFiles(l.head.files), [l.head.files]);
  const css = useMemo(() => { try { return tokensCss(l.design); } catch { return ''; } }, [l.design]);
  const [html, setHtml] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    for (const theme of ['light', 'dark'] as const) {
      core<{ html: string }>({ cmd: 'render', files, id, platform: 'web', theme, tokens_css: css, frame: false })
        .then((r) => live && setHtml((h) => ({ ...h, [theme]: r.html })), () => undefined);
    }
    return () => { live = false; };
  }, [files, css, id]);
  return (
    <span aria-hidden className="flex shrink-0 gap-0.5">
      {(['light', 'dark'] as const).map((t) => (
        <span key={t} data-theme="dark" className="relative block h-15 w-7.5 overflow-hidden rounded-control border-2 border-canvas bg-canvas">
          <Shot html={html[t]} title={`${id}, ${t}`} />
        </span>
      ))}
    </span>
  );
}

/** A repo's first screens as small light phones, for its card. */
export function RepoShots({ loaded: l }: { loaded: Loaded }) {
  const files = useMemo(() => designFiles(l.head.files), [l.head.files]);
  const css = useMemo(() => { try { return tokensCss(l.design); } catch { return ''; } }, [l.design]);
  // full screens only: sheets and dialogs make poor thumbnails
  const ids = Object.entries(files).filter(([p, src]) => /^design\/screens\/[^/.]+\.screen$/.test(p) && !/^screen \S+ [^\n]*\bkind=/.test(src)).map(([p]) => p.slice(15, -7)).slice(0, 3);
  const [html, setHtml] = useState<Record<string, string>>({});
  useEffect(() => {
    let live = true;
    for (const id of ids) {
      core<{ html: string }>({ cmd: 'render', files, id, platform: 'web', theme: 'light', tokens_css: css, frame: false })
        .then((r) => live && setHtml((h) => ({ ...h, [id]: r.html })), () => undefined);
    }
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, css, ids.join()]);
  if (!ids.length) return null;
  return (
    <span aria-hidden className="flex justify-center gap-2 rounded-panel bg-sunken px-3 pt-3 pb-0 [mask-image:linear-gradient(black_80%,transparent)]">
      {ids.map((id) => (
        <span key={id} data-theme="dark" className="relative block aspect-[390/844] w-[22%] overflow-hidden rounded-t-control border-2 border-b-0 border-canvas bg-canvas">
          <Shot html={html[id]} title={id} />
        </span>
      ))}
    </span>
  );
}
