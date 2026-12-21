import { useMemo } from 'react';
import { commentsOf, type FileRow, lineDiff, type Part, shortDate, twinOf } from '../lib/twin';
import { mono } from '../ui/Desk';
import { useTree } from './Live';

export type TwinMode = 'words' | 'file' | 'off';
export const MODES: { id: TwinMode; label: string }[] = [{ id: 'words', label: 'Plain words' }, { id: 'file', label: 'File' }, { id: 'off', label: 'Screen only' }];
type Snap = { files: Record<string, string>; css: string };

/** Fixture data a screen renders with, for one state. */
export function screenData(files: Record<string, string>, id: string, state = 'default'): Record<string, unknown> {
  const src = files[`design/screens/${id}.screen`] ?? '';
  const path = /^\s+data (\S+)/m.exec(src)?.[1];
  try { return (JSON.parse(files[`design/${path}`] ?? '{}') as Record<string, Record<string, unknown>>)[state] ?? {}; } catch { return {}; }
}

/** Everything Twin shows for one screen: parts, file rows, which rows each part owns. */
export function useTwin(head: Snap | undefined, base: Snap | undefined, id: string, platforms: string[], login?: string) {
  const tree = useTree(head?.files, id);
  const baseTree = useTree(base?.files, id);
  const path = `design/screens/${id}.screen`;
  return useMemo(() => {
    if (!head || !tree) return undefined;
    const twin = twinOf({ tree, ...(baseTree ? { base: baseTree } : {}), screen: id, platforms, data: screenData(head.files, id), ...(base ? { baseData: screenData(base.files, id) } : {}), comments: commentsOf(head.files), ...(login ? { login } : {}) });
    const rows = lineDiff(base?.files[path], head.files[path] ?? '');
    const owner = (l?: number) => (l === undefined ? undefined : twin.parts.find((p) => p.lines.includes(l))?.path);
    return { twin, rows: rows.map((r) => ({ ...r, part: r.kind === 'del' ? owner(rows[rows.indexOf(r) + 1]?.line) : owner(r.line) })), path };
  }, [head, base, tree, baseTree, id, platforms, login, path]);
}

/** One part in plain words, with what changed and the comment it answers. */
export function PartText({ p }: { p: Part }) {
  return (
    <>
      <span className="font-semibold">{p.title}</span>
      <span className="leading-(--text-body-sm--line-height) text-desk-muted">{p.words}</span>
      {p.change && (
        <span className="mt-1.5 rounded-md bg-desk-change/12 px-2.5 py-2 leading-(--text-body-sm--line-height)">
          <span className="font-medium text-desk-signal-text">Changed.</span> {p.change}{p.asked ? `, as the ${shortDate(p.asked.at)} comment asked.` : '.'}
        </span>
      )}
    </>
  );
}

/** The .screen file, the changed line struck and the new one added. Pointing at a line lights up its part. */
export function FileRows({ rows, sel, onSel }: { rows: (FileRow & { part?: string | undefined })[]; sel?: string | undefined; onSel: (p: string) => void }) {
  return (
    <div className="overflow-x-auto py-2.5">
      {rows.map((r, i) => (
        <div key={i} onMouseEnter={() => r.part && onSel(r.part)} onClick={() => r.part && onSel(r.part)}
          className={`flex h-5.5 min-w-max items-center transition-colors duration-(--motion-duration-fast) ${r.part ? 'cursor-pointer' : ''} ${r.kind === 'add' ? 'bg-desk-ok/12' : r.kind === 'del' ? 'bg-desk-no/10' : r.part && r.part === sel ? 'bg-desk-raise' : ''}`}>
          <span className={`w-9 shrink-0 pr-2.5 text-right text-desk-muted ${mono}`}>{r.n ?? ''}</span>
          <span className={`w-3.5 shrink-0 ${mono} ${r.kind === 'del' ? 'text-desk-no' : 'text-desk-ok'}`}>{r.kind === 'del' ? '-' : r.kind === 'add' ? '+' : ''}</span>
          <span className={`whitespace-pre ${mono} ${r.kind === 'del' ? 'text-desk-muted line-through' : 'text-desk-ink'} ${r.kind === 'add' ? 'dh-typed' : ''}`}>{r.text}</span>
        </div>
      ))}
    </div>
  );
}
