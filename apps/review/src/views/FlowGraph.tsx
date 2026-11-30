import type { Flow } from '@designhub/format/core';
import { Background, Controls, type Edge, MarkerType, type Node, Position, ReactFlow } from '@xyflow/react';
import { useEffect, useState } from 'react';

/* ---------- flows ---------- */

export function FlowGraph({ flow, onPick }: { flow: Flow; onPick?: (id: string) => void }) {
  const wide = useWide();
  const depth = new Map<string, number>([[flow.nodes[0]!.id, 0]]);
  for (let i = 0; i < flow.nodes.length; i++) {
    for (const e of flow.edges) if (depth.has(e.from) && !depth.has(e.to)) depth.set(e.to, depth.get(e.from)! + 1);
  }
  const lanes = new Map<number, number>();
  const nodes: Node[] = flow.nodes.map((n) => {
    const d = depth.get(n.id) ?? 0;
    const lane = lanes.get(d) ?? 0;
    lanes.set(d, lane + 1);
    return {
      id: n.id,
      position: wide ? { x: d * 330, y: lane * 120 } : { x: lane * 200, y: d * 150 },
      sourcePosition: wide ? Position.Right : Position.Bottom,
      targetPosition: wide ? Position.Left : Position.Top,
      className: 'dh-node',
      data: {
        label: (
          <span className="grid gap-1 text-left">
            <span className="text-body-sm font-medium">{n.label ?? n.id}</span>
            {n.states?.length ? <span className="flex flex-wrap gap-1">{n.states.map((s) => <span key={s} className="rounded-sm bg-sunken px-1.5 text-caption text-ink-muted">{s}</span>)}</span> : null}
          </span>
        ),
      },
    };
  });
  const edges: Edge[] = flow.edges.map((e, i) => ({
    id: `e${i}`, source: e.from, target: e.to, type: 'smoothstep', markerEnd: { type: MarkerType.ArrowClosed },
    ...(e.on ? { label: e.on, labelBgPadding: [6, 3] as [number, number], labelBgBorderRadius: 4, labelBgStyle: { fill: 'var(--color-panel)' }, labelStyle: { fill: 'var(--color-ink-muted)', fontFamily: 'var(--type-family-mono)' } } : {}),
  }));
  const span = Math.max(...lanes.values(), 1);
  const height = wide ? `${Math.max(16, span * 8 + 6)}rem` : `${Math.max(20, lanes.size * 9.5 + 2)}rem`;
  return (
    <div className="dh-flow overflow-hidden rounded-panel border border-line bg-sunken" style={{ height }} data-testid="flow-graph">
      <ReactFlow key={wide ? 'h' : 'v'} nodes={nodes} edges={edges} fitView fitViewOptions={{ padding: 0.15, maxZoom: 1 }} minZoom={0.3} nodesDraggable={false} nodesConnectable={false}
        panOnScroll={false} zoomOnScroll={false} preventScrolling={false} onNodeClick={(_, n) => onPick?.(n.id)} proOptions={{ hideAttribution: true }}>
        <Background gap={16} size={1} color="var(--color-line-strong)" />
        <Controls showInteractive={false} position="bottom-right" />
      </ReactFlow>
    </div>
  );
}

function useWide() {
  const q = '(min-width: 48rem)';
  const [wide, setWide] = useState(() => typeof matchMedia === 'undefined' || matchMedia(q).matches);
  useEffect(() => {
    const m = matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}
