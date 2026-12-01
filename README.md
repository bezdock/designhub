# DesignHub

Design systems your coding agents follow. Claude agents create, update and follow a project's design system. You only view and approve.

[Site](https://designhub.bezdock.com) · [Live demo](https://designhub.bezdock.com/?demo) · Apache-2.0 · by [Bezdock](https://bezdock.com)

![DesignHub](apps/review/public/og.png)

Everything lives in each project's own repo under `design/` (tokens, component contracts, icons, flows, status in the files). DesignHub itself is stateless:

| Piece | Where | What it does |
|---|---|---|
| Format | `packages/format` | Zod schemas, validator (aliases, themes, APCA + WCAG contrast, contract rules, SVG rules, status rules), manifest, `DESIGN.md` + CSS + Tailwind v4 + TS generation, code checks |
| MCP server | `packages/mcp` | 8 tools, compact text, every reply starts with `rev`. Orient costs ~100 tokens |
| Review app | `apps/review` | Inbox of `in_review` items across repos, previews in light and dark, PR diff, Approve / Reject with note. Decisions are commits on the PR branch |
| Plugin | `plugin/` | MCP server + hooks + skills for Claude Code, bundled (no npm install) |
| CI | `check/` | GitHub Action: validation, drift, approvals only through the review app |

Spec: [docs/SPEC.md](docs/SPEC.md).

## Use it in a project

1. In Claude Code: `/plugin marketplace add bezdock/designhub`, then `/plugin install designhub@designhub`.
2. Ask Claude for UI work. With no `design/` yet, the `designhub-bootstrap` skill proposes one (brand intake, tokens from your existing CSS, contracts), all `in_review`.
3. Agents open a PR with their `design/` changes. Review it in DesignHub Review; Approve and Reject commit to that branch. Merge on GitHub.
4. Add the CI gate:

```yaml
# .github/workflows/design.yml
on: pull_request
jobs:
  design:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: bezdock/designhub/check@main
```

What the plugin enforces while Claude works:

- Session start: the manifest (~150 tokens) and any rejection notes are injected.
- Before an edit: raw colors, px font sizes, off-scale spacing or radius, raw durations, unknown tokens and draft/deprecated tokens are blocked with the token to use instead. Hand edits to `design/` are blocked (`design_propose` validates and keeps status).
- After an edit: impeccable's detector runs if the project has `impeccable` installed.
- Stop: changed files are checked; Claude cannot finish with violations (3 rounds max).

## Deploy the review app (Cloudflare Pages)

Pages project via Git integration on `bezdock/designhub`, production branch `main`:
root directory `apps/review`, framework None, build command `cd ../.. && pnpm install --frozen-lockfile && pnpm build:review`, output `dist`, env `NODE_VERSION=22`, `SKIP_DEPENDENCY_INSTALL=1`. Sign-in functions are in `apps/review/functions/` (Vercel equivalents in `apps/review/api/`).

1. Open `https://<deployment>/setup`, press Create GitHub App (pre-filled: private, Contents + Pull requests write).
2. Add the two values it shows to the Pages project (Settings, Variables and Secrets) as `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`, then redeploy.
3. Install the app on the repos that have `design/`, and sign in. `/?demo` works without any setup and never writes to GitHub.

Keys: `j` / `k` move, `a` approve, `r` reject (note inline, `⌘↵` to send), `A` approve all without problems, `1`-`5` switch views.

## Develop

```sh
pnpm install
pnpm test        # build + unit tests (format, MCP incl. token budgets and stdio e2e, review app, plugin hooks/CI)
pnpm e2e         # Playwright on the review app in demo mode
pnpm --filter @designhub/review dev   # http://localhost:4317/?demo
node packages/format/dist/cli.js check fixtures/sample
```

`plugin/dist`, `design/generated` and `packages/format/schemas` are committed build outputs; CI fails if they are stale.

## Choices that differ from the spec

- `rev` is a content hash of `design/` (minus outputs) instead of a git sha. It changes exactly when the system changes, works before commit, and the review app can compute it in the browser.
- Token outputs come from a small built-in generator instead of Style Dictionary, so the same code runs in Node, the browser (review app rebuilds outputs in the approval commit) and the bundled plugin.
- Agents never write `design/` by hand: hooks route every change through `design_propose`, which validates and manages status.

## License

[Apache-2.0](LICENSE). Copyright 2026 Bezdock.
