import { tokensCss } from '@designhub/format/core';
import { useEffect, useMemo, useState } from 'react';
import { core, designFiles, type ScreenInfo } from '../lib/core';
import type { Loaded } from '../lib/model';
import { repoKey } from '../lib/source';
import { Button } from '../ui/Button';
import { Group } from './Proposal';

type Target = 'react' | 'expo' | 'html';
type Finding = { screen: string; file: string; rule: string; msg: string; warn: boolean };
type Out = { cmd: string; files: { path: string; code: string }[]; error?: string; dry?: boolean };

const TARGETS: [Target, string][] = [['react', 'React'], ['expo', 'Expo'], ['html', 'HTML']];

/** Code from the design: pick a screen and a target, run the same generator the CLI runs, and see which code files drifted. */
export function Code({ loaded: l }: { loaded: Loaded }) {
  const files = useMemo(() => designFiles(l.head.files), [l.head.files]);
  const code = useMemo(() => Object.fromEntries(Object.entries(l.head.files).filter(([p]) => !p.startsWith('design/') && /\.(tsx|jsx|ts|js|vue|svelte|html|swift|kt)$/.test(p))), [l.head.files]);
  const css = useMemo(() => { try { return tokensCss(l.design); } catch { return ''; } }, [l.design]);
  const [list, setList] = useState<ScreenInfo[]>([]);
  const [cur, setCur] = useState<string>();
  const [target, setTarget] = useState<Target>('react');
  const [out, setOut] = useState<Out>();
  const [drift, setDrift] = useState<Finding[]>();
  const repo = repoKey(l.target.repo);

  useEffect(() => {
    core<ScreenInfo[]>({ cmd: 'screens', files }).then((xs) => {
      const s = xs.filter((x) => x.kind === 'screen' && !x.variant_of).sort((a, b) => Number(b.status === 'approved') - Number(a.status === 'approved'));
      setList(s);
      setCur((c) => c ?? s[0]?.id);
    }, () => setList([]));
    if (Object.keys(code).length) core<Finding[]>({ cmd: 'drift', files, code }).then(setDrift, () => setDrift([]));
    else setDrift(undefined);
  }, [files, code]);

  const run = async (id = cur, t = target) => {
    if (!id) return;
    const ready = list.find((s) => s.id === id)?.status === 'approved';
    const cmd = `designhub gen ${id} --target ${t}${ready ? '' : ' --dry --unapproved'}`;
    try {
      const fs = t === 'html'
        ? [{ path: `site/${id}.html`, code: (await core<{ html: string }>({ cmd: 'prototype', files, id, theme: 'light', tokens_css: css, frame: false, player: 'dh-player.js' })).html }]
        : await core<{ path: string; code: string }[]>({ cmd: 'gen', files, ids: [id], target: t });
      setOut({ cmd, files: fs, dry: !ready });
    } catch (e) { setOut({ cmd, files: [], error: (e as Error).message }); }
  };
  useEffect(() => { void run(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [cur, target, files]);

  const screen = list.find((s) => s.id === cur);
  const approved = list.filter((s) => s.status === 'approved').length;
  const drifted = drift ? new Set(drift.filter((f) => !f.warn).map((f) => f.file)) : undefined;
  const checked = drift ? [...new Set([...Object.keys(code).filter((p) => drift.some((f) => f.file === p) || /data-dh=|testID=/.test(code[p]!)), ...drift.map((f) => f.file)])] : [];
  const main = out?.files[0];
  const seg = (on: boolean) => `h-8 rounded-control px-3.5 text-body-sm font-semibold ${on ? 'bg-raised text-ink shadow-sm shadow-edge' : 'text-ink-muted hover:text-ink'}`;

  return (
    <div className="grid gap-5">
      <p className="mt-4 text-body text-ink-muted">Approved screens build straight from the files. Same input, same output.</p>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-6">
          <Group title="Screens" aside={approved ? `${approved} approved` : `${list.length} in review`}>
            <ul className="-m-2 grid gap-0.5" aria-label="Screens to build">
              {list.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => setCur(s.id)} aria-pressed={cur === s.id}
                    className={`flex w-full items-center justify-between gap-3 rounded-panel px-3 py-2.5 text-left ${cur === s.id ? 'bg-sunken' : 'hover:bg-sunken/60'}`}>
                    <span className="min-w-0 truncate font-mono text-code text-ink">{s.id}</span>
                    <span className="shrink-0 text-caption text-ink-muted">{s.status === 'approved' ? repo : 'in review'}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Group>
          <Group title="Drift" aside={drift && drifted ? <span className={drifted.size ? 'text-status-deprecated' : 'text-status-approved'}>{drifted.size} drifted, {Math.max(0, checked.length - drifted.size)} match</span> : 'from CI'}>
            {drift ? (
              <ul className="-my-1 divide-y divide-line">
                {checked.map((p) => {
                  const fs = drift.filter((f) => f.file === p && !f.warn);
                  return (
                    <li key={p} className="grid gap-1 py-2.5">
                      <span className="flex items-center gap-2.5">
                        <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${fs.length ? 'bg-accent' : 'bg-approve'}`} />
                        <span className="min-w-0 flex-1 truncate font-mono text-code text-ink">{p}</span>
                        <span className={`shrink-0 text-caption ${fs.length ? 'text-status-deprecated' : 'text-status-approved'}`}>{fs.length ? 'drift' : 'match'}</span>
                      </span>
                      {fs[0] && <span className="pl-4 text-caption text-ink-muted">{fs[0].msg}{fs.length > 1 ? ` (and ${fs.length - 1} more)` : ''}</span>}
                    </li>
                  );
                })}
              </ul>
            ) : <p className="text-body-sm text-ink-muted">Drift compares your app code with these screens. Run <code className="font-mono text-code text-ink">designhub drift</code> in the repo; CI runs it on every pull request.</p>}
          </Group>
        </div>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] content-start gap-4">
          <div className="flex items-center gap-2">
            <div role="group" aria-label="Target" className="inline-flex gap-0.5 rounded-panel border border-line bg-sunken p-1">
              {TARGETS.map(([t, label]) => <button key={t} type="button" aria-pressed={target === t} onClick={() => setTarget(t)} className={seg(target === t)}>{label}</button>)}
            </div>
            <Button variant="primary" className="ml-auto" onClick={() => void run()} disabled={!cur}>Run</Button>
          </div>
          <section data-theme="dark" aria-label="Generated code" className="min-w-0 overflow-hidden rounded-sheet border border-line bg-canvas text-ink shadow-lg shadow-edge">
            <header className="flex items-center gap-2 border-b border-line px-4 py-3">
              <span aria-hidden className="flex gap-1.5">{[0, 1, 2].map((i) => <span key={i} className="size-2.5 rounded-full bg-raised" />)}</span>
              <span className="ml-2 truncate font-mono text-code text-ink-muted">{repo}</span>
            </header>
            <pre className="max-h-[32rem] overflow-auto p-4 font-mono text-code leading-relaxed">
              <span className="text-ink">$ {out?.cmd ?? 'designhub gen'}</span>{'\n'}
              {out?.error ? <span className="text-status-deprecated">{out.error}</span> : main ? <span className="text-ink-muted">{main.code}</span> : null}
              {out && !out.error && out.files.map((f) => <span key={f.path} className={`block ${out.dry ? 'text-ink-faint' : 'text-status-approved'}`}>{out.dry ? `would write ${f.path}` : `✓ wrote ${f.path}`}</span>)}
              {out?.dry && screen && !out.error && <span className="block text-ink-faint">Dry run: {screen.id} is still in review, so nothing is written until you approve it.</span>}
            </pre>
          </section>
          {drift && (
            <pre data-theme="dark" aria-label="Drift output" className="overflow-auto rounded-sheet border border-line bg-canvas p-4 font-mono text-code leading-relaxed text-ink shadow-lg shadow-edge">
              <span>$ designhub drift</span>{'\n'}
              <span className="text-ink-muted">checked {list.length} screens against {checked.length} files</span>{'\n'}
              <span className={drifted?.size ? 'text-status-deprecated' : 'text-status-approved'}>{drifted?.size ?? 0} drifted, {Math.max(0, checked.length - (drifted?.size ?? 0))} match</span>
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
