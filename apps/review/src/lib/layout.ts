import { useCallback, useEffect, useState } from 'react';
import type { Pt } from './wires';

type Moved = Record<string, Pt>;

function read(key: string): Moved {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    if (!v || typeof v !== 'object') return {};
    return Object.fromEntries(Object.entries(v as Moved).filter(([, p]) => Number.isFinite(p?.x) && Number.isFinite(p?.y)));
  } catch { return {}; }
}

/** Where cards were put by hand, kept in this browser for each repo and board. A card not in here sits where the board lays it out. One board per mount: give the caller a `key` that changes with it. */
export function useMoved(board: string) {
  const key = `dh-board:${board}`;
  const [moved, setMoved] = useState(() => read(key));
  useEffect(() => {
    try {
      if (Object.keys(moved).length) localStorage.setItem(key, JSON.stringify(moved));
      else localStorage.removeItem(key);
    } catch { /* storage blocked: the places last while the board is open */ }
  }, [key, moved]);
  /** Moves a card by a step, from `at` when it has not been moved before. */
  const move = useCallback((id: string, at: Pt, dx: number, dy: number) => setMoved((m) => { const p = m[id] ?? at; return { ...m, [id]: { x: p.x + dx, y: p.y + dy } }; }), []);
  const reset = useCallback(() => setMoved({}), []);
  return { moved, move, reset };
}

/** The rect that holds every card, with room for the top row's titles. */
export function boundsOf(at: Iterable<Pt>, w: number, h: number) {
  const ps = [...at];
  if (!ps.length) return { x: 0, y: 0, w, h };
  const x = Math.min(...ps.map((p) => p.x)), y = Math.min(...ps.map((p) => p.y)) - 60;
  return { x, y, w: Math.max(...ps.map((p) => p.x)) + w - x, h: Math.max(...ps.map((p) => p.y)) + h - y };
}
