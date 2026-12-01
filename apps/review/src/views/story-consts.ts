/** Shared by the landing and story.ts, so the landing doesn't import the format library. */
export const TOKEN = 'color.status.overdue';
/** The UI file the agent edits in the demo, and what it writes before and after the hook stops it. */
export const PAGE = 'src/app/ledger/page.tsx';
export const RAW = '<span style={{ color: "#c2410c", padding: "6px 10px" }}>Overdue</span>'; // designhub-ignore: the agent's mistake, as data
export const FIXED = '<span style={{ color: "var(--color-status-overdue)", padding: "var(--space-1) var(--space-2)" }}>Overdue</span>';
