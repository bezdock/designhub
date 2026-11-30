# DesignHub Spec v0.1

Status: draft for review. Scope: step 1 of 4 (spec only, no code).

## 1. Goal

Claude agents create, update and follow a project's design system. The human never edits designs by hand; they only **view and approve**. Everything lives in the project's own repo, so there is no database, no sync and no shared brand kit across repos.

Priorities, in order of tie-breaking: **quality, low token usage, anti-AI-slop, review UX**.

### Non-goals (v1)

- Freeform canvas editing, pixel layout tools, multiplayer cursors.
- Cross-repo shared brand kits (each repo is self-contained; copying is an explicit agent action).
- Full screen mockups as the source of truth. Code is the screen; `design/` is the system and contracts.

## 2. Architecture

```
 project repo                         DesignHub (stateless)
 ├─ design/        <── read/write ──  MCP server (stdio, runs locally in Claude Code)
 │   manifest.json                    Claude Code plugin (MCP + hooks + skills)
 │   tokens/ ...   <── read (GitHub) ─ Review web app  ──Approve/Reject──> commit or PR
 └─ src/ ...       <── checked by ──── anti-slop hooks + CI action
```

- **Source of truth:** `design/` folder in each repo, versioned by git.
- **Status lives in the files** (section 3.3). Git history is the audit log.
- **Approval = a git write** by the human's GitHub identity. Agents can never set `approved`.

## 3. Repo format: `design/`

```
design/
  manifest.json            # tiny index, the only file an agent reads first
  brand.md                 # brand strategy: audience, metaphor, voice, do/don't (<= 60 lines)
  tokens/
    color.tokens.json      # W3C DTCG 2025.10
    type.tokens.json
    space.tokens.json      # spacing, radius, size
    motion.tokens.json     # duration, easing
    themes/light.tokens.json, dark.tokens.json   # semantic aliases per theme
  components/
    button.contract.json   # one contract per component
  icons/
    arrow-right.svg        # optimized, currentColor, 24 grid
  flows/
    onboarding.flow.json   # node graph of screens + transitions
  reviews/
    2026-11-30-button.md   # rejection notes (append-only), referenced from items
  generated/               # build outputs, never hand-edited, never read by agents
    tokens.css, tokens.ts, DESIGN.md
```

### 3.1 manifest.json (budget: ~150 tokens)

Hard cap enforced by a validator: 1,200 bytes. Counts and hashes only, no content.

```json
{
  "v": 1,
  "name": "Sitering",
  "stack": "react-tailwind4",
  "themes": ["light", "dark"],
  "tokens": { "color": 42, "type": 9, "space": 14, "motion": 6, "hash": "a1f3" },
  "components": { "button": "approved", "input": "in_review", "card": "draft" },
  "icons": 31,
  "flows": ["onboarding", "checkout"],
  "pending": 3,
  "rev": "7c2e9d1"
}
```

`rev` is the git short sha of the last `design/` change, so agents can cache slices and skip re-reads when it has not moved. When `components` exceeds 25 entries, it collapses to counts per status and the agent lists by status instead.

### 3.2 Tokens

- Format: **W3C Design Tokens Format Module 2025.10** (stable). `$value`, `$type`, `$description`, aliases as `{color.brand.500}`.
- Two tiers only: **primitives** (`color.brand.500`) and **semantic** (`color.text.default`, `color.surface.raised`). Components reference semantic tokens only. This is what makes theming and contrast checks tractable.
- Colors stored in `oklch` (perceptual, wide-gamut), with hex generated in `generated/`.
- Themes: semantic aliases per theme file; resolved with the DTCG Resolver Module.
- Build: **Style Dictionary v5** (DTCG-native) emits `tokens.css`, `tokens.ts`, Tailwind v4 `@theme` and a `DESIGN.md` (Google DESIGN.md format) so tools like impeccable and Stitch read the same system.

### 3.3 Status metadata

Every item (token group file, contract, SVG, flow) carries:

```json
"$extensions": { "designhub": {
  "status": "in_review",            // draft | in_review | approved | deprecated
  "by": "agent",                    // agent | <github login>
  "note": "reviews/2026-11-30-button.md",
  "replacedBy": null                // set when deprecated
}}
```

- SVGs carry it in a `<metadata>` element (`data-designhub-status` is stripped by SVGO, so we whitelist this element).
- Token granularity: status is per **file** by default, with per-token override allowed. Per-file keeps review fast; override covers "approve the palette except this one red".
- Transitions: agent may set `draft -> in_review`, and anything `-> draft` on edit. Only the review app (human identity) sets `approved` or `deprecated`. Editing an approved item sends it back to `in_review` automatically (the MCP does this, and CI rejects an approved item whose content hash changed without a human commit).
- Code may only consume `approved` items. `in_review` items can be used behind a flag in prototypes; hooks warn.

### 3.4 Component contracts

Describe behavior and styling bindings, not implementation. Small enough to fit in ~300 tokens.

```json
{
  "name": "button",
  "anatomy": ["root", "icon?", "label"],
  "props": { "variant": ["primary", "secondary", "ghost"], "size": ["sm", "md"] },
  "states": ["default", "hover", "focus-visible", "active", "disabled", "loading"],
  "tokens": {
    "primary.root.bg": "{color.action.primary}",
    "primary.root.bg@hover": "{color.action.primary-hover}",
    "root.radius": "{radius.control}",
    "label.type": "{type.label.md}"
  },
  "a11y": { "role": "button", "minTarget": 24, "focusRing": "{color.focus}" },
  "rules": ["One primary per view", "Loading keeps width"],
  "impl": "src/components/Button.tsx",
  "$extensions": { "designhub": { "status": "approved", "by": "akhiakl" } }
}
```

`impl` links contract to code, which lets the review app render the real component (section 5.3) and lets hooks check drift.

### 3.5 Icons (SVG)

- 24x24 viewBox, `fill`/`stroke="currentColor"`, no inline styles, no IDs that collide, no raster.
- Optimized with SVGO (preset-default plus removeDimensions, keep viewBox, keep `<metadata>`), target < 1.5 KB.
- Name = kebab-case meaning, not shape (`archive`, not `box-down`).

### 3.6 Flows

Lightweight node graph, not screens. Rendered as a node diagram in the review app.

```json
{
  "name": "onboarding",
  "nodes": [
    { "id": "welcome", "screen": "src/app/welcome/page.tsx", "states": ["empty"] },
    { "id": "signup", "screen": "src/app/signup/page.tsx", "states": ["error", "loading"] }
  ],
  "edges": [{ "from": "welcome", "to": "signup", "on": "cta.click" }]
}
```

## 4. MCP server

Stateless, local stdio server bundled in the plugin. Reads and writes the working tree; never talks to GitHub (the review app does that). TypeScript, `@modelcontextprotocol/sdk`.

### 4.1 Two-step access

1. `design_manifest()` returns manifest.json (~150 tokens). Always called first; the plugin's SessionStart hook injects it so most sessions need zero tool calls to orient.
2. Pull only the slice needed.

### 4.2 Tools (8 total, small schemas to keep the tool list cheap)

| Tool | Input | Returns |
|---|---|---|
| `design_manifest` | none | manifest |
| `design_tokens` | `group`, `theme?`, `path?` (glob like `color.text.*`), `resolved?` | flat `name: value` lines, not JSON trees (about 40% fewer tokens) |
| `design_component` | `name`, `fields?` | contract or chosen fields |
| `design_icon` | `name`, `format: svg \| jsx \| ref` | SVG body, or just the import path (`ref`, ~10 tokens) |
| `design_flow` | `name` | nodes and edges |
| `design_find` | `query` | top 5 matches across tokens, components, icons with one-line summaries |
| `design_propose` | `kind`, `name`, `content`, `reason` | writes file as `draft` or `in_review`, validates, runs checks, returns violations |
| `design_check` | `paths?` | anti-slop and contract violations for code or `design/` items |

Rules: outputs are compact text, never pretty JSON; every response states `rev` so the agent can skip repeats; `design_propose` refuses `approved` status; no tool returns `generated/`.

### 4.3 Token budget targets

| Task | Budget |
|---|---|
| Orient in a session | <= 200 |
| Build a button using the system | <= 600 |
| Propose a new component | <= 1,200 (excluding the agent's own reasoning) |

Measured in CI by an eval script that replays these tasks and counts tool I/O tokens.

## 5. Review web app

The human's only surface. Read and approve, nothing else.

### 5.1 Data

- Signs in with GitHub (GitHub App, fine-grained, repo contents + pull requests). Lists repos that have `design/manifest.json`.
- Reads files via GitHub API at a branch or PR head. No server-side storage; a stateless edge function only holds the OAuth exchange.

### 5.2 Views

- **Inbox:** everything `in_review` across repos, grouped by repo, newest first. The default screen.
- **Tokens:** swatches with contrast pairs (APCA Lc and WCAG ratio shown on real text/surface pairs), type scale specimens at real sizes, spacing and radius rulers, motion previews. Light and dark side by side.
- **Icons:** grid on light, dark and brand surfaces at 16/20/24 px, with byte size.
- **Components:** state matrix (every variant x state). Rendered from the contract with token CSS, and, when the repo has a preview build, the real `impl` in an iframe.
- **Flows:** node graph (React Flow), click a node to see its screen states.
- **Diff mode:** for a PR, before/after for every changed item. This is the core review experience.

### 5.3 Actions

- **Approve:** one commit changing `status` to `approved`, `by` to the login. On a PR, approves via a commit to the PR branch, then the human merges in GitHub.
- **Reject with note:** writes `reviews/<date>-<item>.md`, sets item to `draft`. The note is what the agent reads next time (`design_component` returns the latest note).
- **Approve all in view**, keyboard first (`j/k`, `a`, `r`). Nothing else is editable.

### 5.4 Stack

Vite + React + TypeScript, Tailwind v4 using DesignHub's own `design/` folder (dogfooding), React Flow for flows, Octokit, deployed on Vercel (Cloudflare Pages also supported). The app itself must pass its own anti-slop checks.

## 6. Claude Code plugin

One install gives the MCP server, hooks, skills and a CI action.

### 6.1 Hooks

| Event | Check | Action |
|---|---|---|
| SessionStart | inject manifest (+ rejected notes summary) | context, ~150 tokens |
| PreToolUse Edit/Write on UI files | **hardcoded values**: hex/rgb/oklch colors, px font sizes, spacing outside the scale, raw `ms` durations | block with the matching token name suggested |
| PreToolUse on UI files | **unapproved usage**: references to `draft` or `deprecated` tokens/components | warn (`in_review`), block (`deprecated`, with `replacedBy`) |
| PreToolUse on `design/**` | schema validation, status rule (no agent `approved`), manifest size cap | block |
| PreToolUse on `*.svg` | not SVGO-optimized, hardcoded colors instead of `currentColor`, > 1.5 KB, raster embedded | auto-optimize then allow, block if still failing |
| PostToolUse on `design/tokens/**` | **contrast**: every declared text/surface pair per theme, APCA Lc >= 60 body, >= 45 large; WCAG 2.2 AA as floor | block with failing pairs |
| PostToolUse Edit/Write on UI files | **generic defaults / AI slop**: impeccable detector (62 deterministic rules: overused fonts, purple-blue gradients, nested cards, gradient text, icon tiles above headings, gray on color, etc.) | feedback to agent |
| Stop | run `design_check` on changed files; refuse to finish with blocking violations, max 3 rounds | gate |

Hooks are deterministic Node scripts, no LLM calls, each < 300 ms on a typical edit. Output is one line per violation (`file:line rule -> fix`) to keep feedback cheap.

### 6.2 Skills

- `designhub` (core): how to use the manifest-first workflow, propose-don't-approve, token-only styling. Short (< 150 lines), loads references on demand.
- `designhub-bootstrap`: create `design/` for a new or existing repo. Uses brand intake (below), extracts tokens from existing CSS when present, proposes everything as `in_review`.

### 6.3 Third-party skills: adopt, wrap, or reference

| Source | What it is | Decision |
|---|---|---|
| **impeccable** (pbakaus, Apache-2.0) | 24 design commands, critique/audit, 62-rule deterministic slop detector with CLI, SARIF, hooks; writes PRODUCT.md / DESIGN.md | **Adopt as dependency.** Use its detector inside our PostToolUse hook and CI (`npx impeccable detect --json`). Use `critique`/`audit`/`polish` as recommended commands. Feed it our generated `DESIGN.md` so its design-system checks use approved tokens. Do not install its own hook separately (avoid double runs). |
| **brandkit** (Leonxlnx/imagegen-skills; moved out of taste-skill) | Image-generation skill for brand-guideline boards and logo concepts; strong brand-strategy intake (metaphor, audience, ownability) | **Wrap.** `designhub-bootstrap` runs its strategy intake and writes `brand.md`. Board images are optional mood references stored outside `design/` (they are not the system). Logo concepts become SVG proposals only after a human picks one. Install: `npx skills add https://github.com/Leonxlnx/imagegen-skills --skill brandkit` (the URL in the original request now redirects here). |
| **taste-skill** `design-taste-frontend` 2.5 (MIT) | Opinionated marketing-site builder: deals palettes/fonts, layouts, browser checker and finish gate | **Reference, scoped.** Recommended for marketing/landing pages only. Its palette and font "deal" conflicts with an approved system, so our skill instructs: when `design/` exists, use approved tokens and skip the deal. Its copy-lint and browser checker are worth running on landing pages. |
| **frontend-design** (Anthropic official plugin) | Guidance to avoid generic aesthetics | **Reference.** Lightweight; good default for net-new UI when no system exists yet. Superseded once `design/` is approved. |
| Style Dictionary v5, SVGO, apca-w3, culori | Token build, SVG optimization, contrast, color math | **Adopt as libraries.** |

Rule: one source of truth wins. Third-party skills may critique and suggest; only `design_propose` changes the system, and only a human approves.

### 6.4 CI

GitHub Action `designhub/check`: validates `design/` schema and status rules, rebuilds `generated/` and fails on drift, runs impeccable SARIF on UI files, and enforces "approved content changed without human commit = fail".

## 7. Anti-slop rules owned by DesignHub

Beyond impeccable's detector, rules that need the design system:

1. No color, font size, spacing, radius, shadow or duration that is not a token reference.
2. No more than one accent hue per view unless the contract allows it.
3. Type scale ratio consistent (one ratio per system, checked at bootstrap).
4. Every interactive component contract defines `focus-visible`, `disabled` and, where async, `loading`.
5. Every text/surface semantic pair passes contrast in every theme.
6. Icons from `design/icons` only; no emoji as icons; no mixed icon libraries.
7. Bootstrap refuses known generic defaults unless the human approves them explicitly: Inter/Roboto-only systems, purple-to-blue primary gradients, 8px-radius-everything, gray-500 body text on white.

## 8. Recommended stack

| Piece | Choice | Why |
|---|---|---|
| Language | TypeScript everywhere, Node 22 | One toolchain across MCP, hooks, app |
| Monorepo | pnpm workspaces: `packages/format` (schemas, validator), `packages/mcp`, `packages/checks` (hook rules), `apps/review`, `plugin/` | Shared validator used by MCP, hooks, CI and app |
| Schemas | Zod -> JSON Schema | One definition, runtime + editor validation |
| Tokens | Style Dictionary v5, DTCG 2025.10 | Standard, future-proof |
| Tests | Vitest; golden-file fixtures; token-budget evals | Quality and budget are measured, not hoped |

## 9. Delivery plan (steps 2 to 4)

2. `packages/format` + `packages/mcp` + a sample repo fixture. Done when the token-budget evals pass.
3. `apps/review`: Inbox, Tokens, Icons, Components, Diff, Approve/Reject. Done when a full review of the fixture's PR takes < 2 minutes.
4. `plugin/`: hooks, skills, CI action, impeccable and brandkit wiring. Done when an end-to-end run on a fresh repo bootstraps, gets rejected once, fixes per note, and is approved with zero hand edits.

## 10. Decisions (2026-11-30)

1. Token status: per file, with per-token override.
2. Review app hosting: Vercel (switched from Cloudflare Pages on 2026-11-30: Vercel is the host Claude can deploy to; Cloudflare wrappers kept).
3. Approve: agents propose `design/` changes on a PR branch; Approve and Reject commit to that branch; Akhil merges on GitHub.
4. First target: the sample fixture repo inside designhub only. Real repos come later.
