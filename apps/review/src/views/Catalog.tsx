import type { Loaded } from '../lib/model';
import { StatusChip } from '../ui/StatusChip';
import { Icon } from '../ui/Icon';
import { ComponentPreview, ContractFacts, ContrastTable, IconPreview, Section, TokenTable } from './previews';
import { FlowGraph } from './FlowGraph';
import { TokensBoard } from './Tokens';

export type CatalogView = 'tokens' | 'icons' | 'components' | 'flows';

/** Whole-system views for one branch or PR head. Read-only. */
export function Catalog({ loaded: l, view, theme = 'light' }: { loaded: Loaded; view: CatalogView; theme?: 'light' | 'dark' }) {
  const d = l.design;
  // inherited from the brand repo: reviewed there, read-only here
  const from = (inherited?: boolean) => inherited && d.brandLock ? <span className="text-caption text-ink-muted" title="Change it in the brand repo, or override it in this repo">from {d.brandLock.repo}</span> : null;
  const aside = (inherited: boolean | undefined, chip: React.ReactNode) => <span className="flex items-center gap-2">{from(inherited)}{chip}</span>;
  const empty = (what: string) => <p className="rounded-panel border border-dashed border-line-strong px-4 py-10 text-center text-body text-ink-muted">No {what} in design/ yet. Agents add them with design_propose.</p>;
  switch (view) {
    case 'tokens':
      return d.tokenFiles.length ? (
        <>
          <TokensBoard loaded={l} theme={theme} />
          <details className="group mt-10 mb-4">
            <summary className="-ml-2 inline-flex h-9 cursor-pointer list-none items-center gap-1.5 rounded-control px-2 text-body-sm font-medium text-ink-muted hover:bg-ink/6 hover:text-ink">Every token file<Icon name="down" size={14} className="transition-transform duration-(--motion-duration-fast) group-open:rotate-180" /></summary>
            <div className="mt-4">
              {d.tokenFiles.map((f) => (
                <Section key={f.path} title={f.group} aside={aside(f.inherited, f.meta && <StatusChip status={f.meta.status} />)}>
                  <TokenTable design={d} path={f.path} />
                  <ContrastTable design={d} path={f.path} />
                </Section>
              ))}
            </div>
          </details>
        </>
      ) : empty('tokens');
    case 'icons':
      return d.icons.length ? (
        <ul className="grid gap-4 lg:grid-cols-2">
          {d.icons.map((i) => (
            <li key={i.path} className="rounded-panel border border-line bg-panel p-4">
              <div className="mb-3 flex items-baseline justify-between gap-3">
                <h3 className="text-title-sm text-ink">{i.name}</h3>
                {aside(i.inherited, i.meta && <StatusChip status={i.meta.designhub.status} />)}
              </div>
              <IconPreview design={d} svg={i.svg} name={i.name} />
            </li>
          ))}
        </ul>
      ) : empty('icons');
    case 'components':
      return d.contracts.length ? (
        <>
          {d.contracts.map((c) => c.data && (
            <Section key={c.path} title={c.name} aside={aside(c.inherited, <StatusChip status={c.data.$extensions.designhub.status} />)}>
              <ComponentPreview design={d} contract={c.data} />
              <div className="mt-4"><ContractFacts contract={c.data} /></div>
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
              <ul className="mt-3 divide-y divide-line rounded-panel border border-line bg-panel">
                {f.data.nodes.map((n) => (
                  <li key={n.id} className="grid gap-1 px-4 py-2.5 sm:grid-cols-[10rem_1fr_auto] sm:items-center sm:gap-4">
                    <span className="text-body-sm font-medium text-ink">{n.label ?? n.id}</span>
                    <span className="font-mono text-code break-all text-ink-muted">{n.screen ?? 'no screen yet'}</span>
                    {n.states?.length ? <span className="text-caption text-ink-muted">{n.states.join(' · ')}</span> : <span />}
                  </li>
                ))}
              </ul>
            </Section>
          ))}
        </>
      ) : empty('flows');
  }
}
