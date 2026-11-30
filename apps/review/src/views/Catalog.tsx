import type { Loaded } from '../lib/model';
import { StatusChip } from '../ui/StatusChip';
import { ComponentPreview, ContractFacts, ContrastTable, FlowGraph, IconPreview, Section, TokenTable } from './previews';

export type CatalogView = 'tokens' | 'icons' | 'components' | 'flows';

/** Whole-system views for one branch or PR head. Read-only. */
export function Catalog({ loaded: l, view }: { loaded: Loaded; view: CatalogView }) {
  const d = l.design;
  const empty = (what: string) => <p className="text-body text-ink-muted">No {what} in design/ yet.</p>;
  switch (view) {
    case 'tokens':
      return d.tokenFiles.length ? (
        <>
          {d.tokenFiles.map((f) => (
            <Section key={f.path} title={f.group} aside={f.meta && <StatusChip status={f.meta.status} />}>
              <TokenTable design={d} path={f.path} />
              <ContrastTable design={d} path={f.path} />
            </Section>
          ))}
        </>
      ) : empty('tokens');
    case 'icons':
      return d.icons.length ? (
        <div className="grid gap-4">
          {d.icons.map((i) => (
            <Section key={i.path} title={i.name} aside={i.meta && <StatusChip status={i.meta.designhub.status} />}>
              <IconPreview design={d} svg={i.svg} name={i.name} />
            </Section>
          ))}
        </div>
      ) : empty('icons');
    case 'components':
      return d.contracts.length ? (
        <>
          {d.contracts.map((c) => c.data && (
            <Section key={c.path} title={c.name} aside={<StatusChip status={c.data.$extensions.designhub.status} />}>
              <ComponentPreview design={d} contract={c.data} />
              <div className="mt-3"><ContractFacts contract={c.data} /></div>
            </Section>
          ))}
        </>
      ) : empty('components');
    case 'flows':
      return d.flows.length ? (
        <>
          {d.flows.map((f) => f.data && (
            <Section key={f.path} title={f.name} aside={<StatusChip status={f.data.$extensions.designhub.status} />}>
              <FlowGraph flow={f.data} />
              <ul className="mt-2 grid gap-1 font-mono text-code text-ink-muted">
                {f.data.nodes.map((n) => <li key={n.id}>{n.id}{n.screen ? ` → ${n.screen}` : ''}{n.states?.length ? ` [${n.states.join(', ')}]` : ''}</li>)}
              </ul>
            </Section>
          ))}
        </>
      ) : empty('flows');
  }
}
