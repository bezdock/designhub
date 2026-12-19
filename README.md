# DesignHub

Design systems your coding agents follow. Claude agents create, update and follow a project's design system. You only view and approve.

[Site](https://designhub.bezdock.com) · [Docs](https://designhub.bezdock.com/docs/) · [Live demo](https://designhub.bezdock.com/app?demo) · [Contrast checker](https://designhub.bezdock.com/tools/contrast) · [Token checker](https://designhub.bezdock.com/tools/tokens) · Apache-2.0 · by [Bezdock](https://bezdock.com)

![DesignHub](apps/review/public/og.png)

Everything lives in each project's own repo under `design/` (tokens, component contracts, icons, flows, status in the files). DesignHub itself is stateless:

| Piece | Where | What it does |
|---|---|---|
| Format | `packages/format` | Zod schemas, validator (aliases, themes, APCA + WCAG contrast, contract rules, SVG rules, status rules), manifest, `DESIGN.md` + CSS + Tailwind v4 + TS generation, code checks |
| MCP server | `packages/mcp` | 9 tools (incl. `design_migrate`), compact text, every reply starts with `rev`. Orient costs ~100 tokens |
| Review app | `apps/review` | Inbox of `in_review` items across repos, previews in light and dark, PR diff. Approve / Reject queue up; Submit review writes one commit on the PR branch and posts the `DesignHub review` check |
| Plugin | `plugin/` | MCP server + hooks + skills for Claude Code, bundled (no npm install) |
| CLI | `packages/cli` | `@bezdock/designhub` on npm: `init`, `check`, `build`, `migrate`, `mcp`, `hook`, `host` |
| CI | `check/` | GitHub Action: validation, drift, approvals only through the review app |

Spec: [docs/SPEC.md](docs/SPEC.md).

## Use it in a project

The quickest start, in the repo:

```sh
npx @bezdock/designhub init
```

It adds the plugin to the repo's Claude Code settings (or configures Cursor, Codex CLI or Gemini CLI with `--agent`) and writes the CI check. See the [CLI README](packages/cli/README.md) for every command. By hand:

1. In Claude Code: `/plugin marketplace add bezdock/designhub`, then `/plugin install designhub@designhub`.
2. Ask Claude for UI work. With no `design/` yet, the `designhub-bootstrap` skill proposes one (brand intake, tokens from your existing CSS, contracts), all `in_review`.
3. Agents open a PR with their `design/` changes. Review it in DesignHub Review: queue Approve and Reject, then Submit review (one commit on the PR branch). Merge on GitHub.
4. Make the `DesignHub review` check required on your default branch (Settings, Branches). Only the DesignHub GitHub App can post it, so an agent cannot approve its own work, even with your git credentials.
5. Add the CI gate:

```yaml
# .github/workflows/design.yml
on: pull_request
jobs:
  design:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: bezdock/designhub/check@v1
```

The job needs `permissions: { contents: read, pull-requests: write }`. On a PR it validates `design/`, checks the UI files the PR changes, and keeps one sticky comment with pending items, violations, new ignores and a Review App link. Set `comment: false` to skip the comment, or `review-url` for a self-hosted app (set one up with `npx @bezdock/designhub host`, see [Self-hosting](https://designhub.bezdock.com/docs/self-hosting)). Adding `design/generated/** linguist-generated` to `.gitattributes` folds generated files in PR diffs.

What the plugin enforces while Claude works:

- Session start: the manifest (~150 tokens) and any rejection notes are injected.
- Before an edit: raw colors, px font sizes, off-scale spacing or radius, raw durations, unknown tokens and draft/deprecated tokens are blocked with the token to use instead. Hand edits to `design/` are blocked (`design_propose` validates and keeps status).
- After an edit: impeccable's detector runs if the project has `impeccable` installed.
- Stop: changed files are checked; Claude cannot finish with violations (3 rounds max).
- Shell: commands that write into `design/` (redirects, `sed -i`, `tee`, `cp`, `mv`, scripts) are blocked, and a `design/` change that appears after any Bash call without `design_propose` stops the turn. Git moves (checkout, pull, rebase) re-baseline.
- Escapes need a reason: `designhub-ignore[hardcoded-color]: brand partner logo` on the line or the line above. A bare `designhub-ignore` is an error, and CI lists every ignore a PR adds.
- `manifest.json` carries `gen`, the generator version. Tools refuse a `design/` written by a newer generator instead of misreading it; update the plugin.
- Contrast pairs can be `{ "fg", "bg", "size", "over", "exempt" }`: `size: "ui"` checks non-text 3:1, translucent colors are composited over `over`, `exempt` (with a reason) skips decorative pairs, and pairs within 5% of the minimum are warned about.

### Monorepos

Put a `designhub.json` at the repo root that lists the folders with their own `design/`:

```json
{ "systems": ["apps/web", "apps/admin"] }
```

MCP tools then take an optional `system` (default: the first), hooks check each file against the system of its folder, CI checks every system, and the review app lists each system as its own entry. One "DesignHub review" check covers them all.

### Preview deployments

Set a preview URL template in the manifest with `design_propose` (kind `manifest`, `{ "preview": "https://pr-{pr}.myapp.pages.dev/{path}" }`). Placeholders: `{pr}`, `{branch}` (slugged), `{sha}`, `{path}`. A component contract with `"preview": "/design/button"` then shows that page from the PR's preview deployment inside the review app.

### Blast radius and migrations

The review app shows, for a token change, the tokens that alias it in any theme and the components bound to it. The PR comment adds how many UI files use each pending item. When an item is deprecated with `replacedBy`, `design_migrate` (or `npx @bezdock/designhub migrate . --write`) rewrites CSS vars, component names and import paths to the replacement. It is a dry run without `write`.

### Cursor, Codex CLI and Gemini CLI

```sh
npx @bezdock/designhub init --agent codex    # or cursor, gemini
```

| Agent | MCP server | Rules | Guard hooks |
| --- | --- | --- | --- |
| Codex CLI | `.codex/config.toml` | `AGENTS.md` | `.codex/hooks.json`: session start, edits (apply_patch), shell, stop. Trust them with `/hooks`. |
| Gemini CLI | `.gemini/settings.json` | `GEMINI.md` | `.gemini/settings.json`: session start, edits, shell |
| Cursor | `.cursor/mcp.json` | `.cursor/rules/designhub.mdc` | none; the CI check enforces the same rules |

The config runs the CLI through `npx`, so it can be committed and works for everyone. With `npm i -g @bezdock/designhub` before `init`, it calls `designhub` directly, which starts the hooks faster. Without npm, `node plugin/dist/setup.mjs codex` from a clone of the `v1` tag writes the same config with absolute paths.

## Deploy the review app (Cloudflare Pages)

Pages project via Git integration on `bezdock/designhub`, production branch `main`:
root directory `apps/review`, framework None, build command `cd ../.. && pnpm install --frozen-lockfile && pnpm build:review`, output `dist`, env `NODE_VERSION=22`, `SKIP_DEPENDENCY_INSTALL=1`. Edge functions are in `apps/review/functions/`, with their logic in `apps/review/server/`.

1. Open `https://<deployment>/setup`, press Create GitHub App (pre-filled: private, Contents + Pull requests + Checks write).
2. Add the values it shows to the Pages project (Settings, Variables and Secrets): `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, plus `SESSION_SECRET` (any random 32+ characters). Redeploy. `/setup` closes once `GITHUB_CLIENT_ID` is set.
3. Install the app on the repos that have `design/`, and sign in at `/app` (or `/` on a self-hosted install). `/app?demo` works without any setup and never writes to GitHub.

### Deploy on Vercel instead

Import the repository as a Vercel project with the root directory left empty and framework Other. `vercel.json` runs `pnpm build:vercel`, which builds the site and writes Vercel's Build Output: one Node function (`apps/review/vercel/`) serving every page and API route through the same handler as the Docker image, with `/assets/` on the CDN. Add `DESIGNHUB_URL`, create the app at `/setup`, add its values as Sensitive environment variables and redeploy. See [self-hosting](https://designhub.bezdock.com/docs/self-hosting#deploy-on-vercel).

### Environments and operations

`apps/review/wrangler.jsonc` holds the bindings. Production (`main`) uses the `designhub-flags` KV namespace and the `designhub` D1 database; every other branch is the Pages `preview` environment, with `designhub-flags-staging` and `designhub-staging`. Secrets are set per environment in the dashboard.

- **Staging:** deploy the `staging` branch, add `staging.designhub.bezdock.com` as its custom domain, and put it behind Cloudflare Access. Create a separate GitHub App ("DesignHub (Staging)") through `https://staging.designhub.bezdock.com/setup` and add its values to the Preview environment.
- **Kill switches:** keys in the FLAGS KV namespace, picked up everywhere within 60 seconds. `GLOBAL_READ_ONLY=1` pauses all writes to GitHub, `MAINTENANCE_BANNER=<text>` shows a notice on every page, `DISABLE_NEW_SIGNUPS=1` pauses sign-in for people not already signed in, `DISABLE_WEBHOOK_INGEST=1` drops webhooks (Phase 2). Delete the key to turn it off.
- **Health:** `GET /api/health` returns the deployed version and commit and whether KV and D1 answer (503 if one fails). Point an uptime monitor at it.
- **Logs:** every `/api/` request writes one JSON line (`requestId`, `route`, `httpStatus`, `durationMs`, `errorCode`); browser crashes arrive as `errorCode: "client_error"`. Cookies, tokens, query strings and bodies are never logged.

Security model: the GitHub user token stays in an AES-GCM sealed, HttpOnly cookie; the browser reads GitHub through a read-only proxy (`/api/github/*`) and writes only through `/api/review/submit`. Pages ship a `script-src 'self'` CSP.

Keys: `j` / `k` move, `a` approve, `r` reject (note inline, `⌘↵` to queue), `u` undo, `A` approve all without problems, `s` submit review, `1`-`5` switch views.

## Develop

### Run it locally

Node 22 and pnpm 10. Everything below runs from a clone of this repo, with nothing published. The same guide is on the site: [Run it locally](https://designhub.bezdock.com/docs/run-locally).

```sh
pnpm install
pnpm build
```

**Review app, demo data.** No GitHub setup. Sign-in and the `/api/` routes are not served here.

```sh
pnpm --filter @designhub/review dev   # http://localhost:4317/app?demo
```

**Review app, real sign-in.** The same server the Docker image runs:

```sh
cp .env.example .env
pnpm --filter @designhub/review build:node
cd apps/review && PORT=8787 DESIGNHUB_URL=http://localhost:8787 SESSION_SECRET="$(openssl rand -base64 48)" node --env-file=../../.env dist-node/server.mjs
```

Open http://localhost:8787/setup and create a test GitHub App. Add the `GITHUB_*` values it shows to `.env` and restart. Until `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are set, the server runs with sign-in off; `/app?demo` and `/api/health` still work.

**Plugin.** In any test repo, start Claude Code with your local build of the plugin instead of the published one. Run `pnpm build` again after each change.

```sh
claude --plugin-dir /path/to/designhub/plugin
```

**CLI.** Run the local build against any repo with `design/`. `fixtures/sample` is a ready-made one.

```sh
node packages/cli/dist/designhub.mjs check fixtures/sample
```

### Before you commit

```sh
pnpm lint        # writing rules (slop-check) and knip
pnpm test        # build + unit tests (format, MCP incl. token budgets and stdio e2e, review app, plugin hooks/CI)
pnpm e2e         # Playwright on the review app in demo mode, when you changed apps/review
```

`design/generated` and `packages/format/schemas` are committed build outputs; CI fails if they are stale. `plugin/dist` is not on `main`: run the **release** workflow (Actions, version `X.Y.Z` matching `plugin.json`) to build it, smoke-test a fresh install, tag `vX.Y.Z` and move `v1`. The marketplace entry and `check@v1` read that tag.

## Choices that differ from the spec

- `rev` is a content hash of `design/` (minus outputs) instead of a git sha. It changes exactly when the system changes, works before commit, and the review app can compute it in the browser.
- Token outputs come from a small built-in generator instead of Style Dictionary, so the same code runs in Node, the browser (review app rebuilds outputs in the approval commit) and the bundled plugin.
- Agents never write `design/` by hand: hooks route every change through `design_propose`, which validates and manages status.

## License

[Apache-2.0](LICENSE). Copyright 2026 Bezdock.
