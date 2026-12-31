# DesignHub Spec v0.2

Status: v0.1 (sections 1 to 10) is built. v0.2 (section 11) adds screens, rendering and a native CLI, and is in review.

## 1. Goal

Claude agents create, update and follow a project's design system. The human never edits designs by hand; they only **view and approve**. Everything lives in the project's own repo, so there is no database, no sync and no shared brand kit across repos.

Priorities, in order of tie-breaking: **quality, low token usage, anti-AI-slop, review UX**.

### Non-goals (v1)

- Freeform canvas editing, pixel layout tools, multiplayer cursors.
- Cross-repo shared brand kits (each repo is self-contained; copying is an explicit agent action).
- Pixel mockups as the source of truth. Since v0.2, screens are structured files (section 11) that code must match, not drawings.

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
| `design_propose` | `kind`, `name`, `content`, `reason`, `also?` | writes file as `draft` or `in_review`, validates, runs checks, returns violations |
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

## 11. v0.2: screens, interactions, rendering, native CLI

Goal: agents design whole screens and the interactions between and within them, not only the system; the human only views and approves; then code is built from the approved designs (11.10). Decided 2026-12-15: compact text syntax, hybrid rendering, screens are the source of truth, CLI rewritten in Rust now.

### 11.0 Principles

1. **Quality first.** DesignHub should design like an expert UX and UI designer. Token budgets (11.7, 11.11) cover tool overhead and the build path, never design thinking: discovery, research, critique and iteration take what they need. When a cheaper path fails a quality check, the cheaper path fails.
1a. **The tool saves tokens, the agent is never limited.** Savings come only from what DesignHub does: compact formats, slice reads, caching by rev, deterministic code generation and text-based check reports. Nothing truncates, caps or summarises away what an agent asks for: every command has a full-detail form (`--full`, `--json`, the whole file), agents can always read any file, and no hook or budget limits their reasoning or output. Budgets are measured, never enforced on a running agent.
2. **UX leads, UI stays high.** Work goes discovery, then journeys and information architecture, then wireframe screens, then visual design. Each stage is reviewed. Visual polish is never skipped; it just comes after the structure is right.
3. **Mobile first, responsive by default.** Every screen is designed at phone size first; larger widths are overrides. A screen without a phone layout is invalid.
4. **Web and native.** The same format designs web apps, iOS and Android apps, following each platform's conventions.

### 11.0a Discovery: ask before designing

Before an agent designs branding, a system or screens, it runs a discovery step, like a designer's kickoff. It asks the human questions as multiple-choice decisions (Claude Code's question prompt, or the review app's Questions panel), always with a recommended option and an "other" escape, never as free-text interviews.

Topics, asked only when not already answered in `design/`:

| Topic | Examples |
| --- | --- |
| Users | who they are, context of use (on the move, at a desk), expertise, accessibility needs |
| Goals | the jobs the product does, the one task that must be easiest, success measures |
| Brand | personality on 3 to 5 axes (calm or energetic, playful or serious), references liked and disliked, existing assets |
| Content | real content types and volumes, languages, empty and extreme cases |
| Platforms | web, iOS, Android, desktop; which first; native or cross-platform |
| Constraints | stack, existing components, deadlines, compliance |

Answers are written to `design/brief.md` (users, goals, platforms, constraints) and `design/brand.md` (as today), each with status, so the human approves the brief like any other item. Agents re-ask only when a later request conflicts with the brief. Pending questions are files in `design/questions/` so the review app can show them and agents can read the answers (`designhub questions`).

UX artifacts produced after discovery, each reviewed before the next:

1. **Journeys:** `design/flows/*.flow.json` with the user goal per flow and the steps, before any screen exists.
2. **Information architecture:** `design/ia.json`, the screen map and navigation model (tabs, stack, sidebar).
3. **Wireframes:** screens with `fidelity=wire`, rendered in neutral tokens so review focuses on structure, hierarchy and interactions.
4. **Visual design:** the same screens at `fidelity=final` with the brand system applied.

Agents critique their own work against the brief and the impeccable rules before proposing, and say in one line which brief goal each screen serves.

### 11.1 New folders

```
design/
  screens/inbox.screen        # one screen, every state and breakpoint
  patterns/list-detail.screen # approved reusable layouts, same syntax, header "pattern"
  fixtures/inbox.json         # sample data for rendering (<= 4 KB each)
  kit.json                    # optional: contract name -> real component import, for the kit tier
```

Flow nodes gain `"screen": "inbox"` (a screen id). The old code-path value stays valid and means "no screen yet". The manifest adds `"screens": {"inbox": "in_review"}` with the same 25-entry collapse rule as components, and the 1,200-byte cap holds.

### 11.2 Screen syntax

Indent-based, two spaces, one node per line. Compiled by the core to a JSON tree that every tool shares.

```
screen inbox route=/app impl=src/app/inbox/page.tsx
  states default empty loading error
  data fixtures/inbox.json
  status in_review by=agent note=reviews/2026-12-15-inbox.md

shell app-shell
  main stack gap=space.6 pad=space.8
    #header row justify=between
      text type.title "Inbox"
      button variant=secondary size=sm icon=filter "Filter"
    list each=items
      item-row name={.name} status={.status}
    @empty text type.body color.ink-muted "Nothing to review"
  @md main pad=space.12
```

Grammar (EBNF, comments with `--`):

```
file      = header { line } ;
header    = ("screen" | "pattern") id { attr } NL { meta } ;
meta      = INDENT ("states" id+ | "data" path | "status" status { attr }) NL ;
line      = INDENT [ "#" id ] [ "@" cond ] node { arg } NL ;
node      = primitive | component | "use" id ;            -- use = insert a pattern
primitive = "shell" | "stack" | "row" | "grid" | "frame" | "scroll" | "text" | "media" | "slot" | "list" ;
arg       = token | attr | string | binding ;
attr      = key "=" ( token | id | number | binding ) ;
token     = dotted name present in tokens/ ;
binding   = "{" "." path "}" ;                              -- field of the fixture row
cond      = state | breakpoint ;                            -- @empty, @md, @lg
```

Rules (validator errors unless noted):

0. The base layout is the phone layout. `@md` and `@lg` only override upward; there are no max-width-only rules.
1. Components must exist in `components/` and their props must match the contract enums. `draft` components are errors; `in_review` ones warn.
2. Every size, gap, padding, colour, type and radius argument is a token name. Numbers are only allowed for `grid cols=`, `list max=` and `media ratio=`. There is no px or hex syntax.
3. Every state listed in `states` has at least one `@state` override, except `default`.
4. Node ids: explicit `#id`, otherwise a path id (`main/list/item-row`). Ids are unique per file.
5. Copy follows the repo's copy rules (no em dashes, the slop word list). Strings over 160 characters warn.
6. Max depth 12 and 200 nodes per screen (warn at 120). A bigger screen is split or uses patterns.
7. Editing an approved screen sends it back to `in_review`, as with every other item.

### 11.2a Platforms: web and native

The header names the platforms: `screen inbox platform=web,ios,android`. One file, with platform overrides like breakpoints: `@ios`, `@android`, `@web`.

- **Navigation models:** `ia.json` declares `stack`, `tabs`, `drawer` or `sidebar`. On native they map to the platform's own (navigation stack and tab bar on iOS, top app bar and navigation bar on Android).
- **Native primitives:** `safe-area`, `nav-bar`, `tab-bar`, `sheet` (detents), `list` with native row styles, `action-sheet`, `toast` or snackbar. Platform components follow Human Interface Guidelines and Material 3 unless the contract overrides them.
- **Platform behaviour:** iOS edge-swipe back and Android system back are implied for `go` and must lead somewhere; `haptic` is an action; Dynamic Type and font scaling are required, tested at the largest size.
- **Tokens:** sizes in tokens resolve to px on web and pt or dp on native; motion tokens map to platform springs.
- **Rendering:** native screens render in device frames (status bar, notch or island, home indicator, Android nav bar) with safe areas, at a compact and a large phone and a tablet.
- **Checks added:** targets 44 pt (iOS) and 48 dp (Android), content under unsafe areas, unhandled system back, text truncation at the largest font scale.
- **Code:** `gen` targets `react-tailwind4` (web) first, then `expo` (React Native, iOS and Android from one codebase), then SwiftUI and Jetpack Compose if needed.

### 11.3 Interactions

Interactions are part of the screen file, not a separate tool, so one approval covers how a screen looks and how it behaves. Every interaction uses motion tokens (3.2) and is reviewed as a clickable prototype.

```
    button variant=primary "Approve"
      on click -> state approving
      on done -> go detail with=motion.push
    item-row name={.name}
      on click -> go detail id={.id} with=motion.push
      on swipe-left -> state rejecting
      on long-press -> open sheet actions
    @approving button loading
  on key j -> focus next item-row
  on key esc -> back with=motion.pop
```

Grammar addition:

```
handler = INDENT "on" event "->" action { attr } NL ;
event   = "click" | "hover" | "focus" | "submit" | "done" | "error"
        | "swipe-left" | "swipe-right" | "long-press" | "scroll-end"
        | "key" key | "enter" | "leave" ;                 -- enter/leave = screen lifecycle
action  = "go" screen | "back" | "state" id | "open" overlay id | "close"
        | "focus" target | "toggle" id | "set" binding value ;
overlay = "sheet" | "dialog" | "popover" | "toast" ;
```

- `with=` names a motion token that holds a transition (duration, easing, and a preset: `fade`, `push`, `pop`, `slide-up`, `scale`, `shared` for shared-element moves by node id). Raw durations are invalid, as everywhere else.
- Overlays (`sheet`, `dialog`, `popover`, `toast`) are screens with `kind=overlay` and use the same syntax.
- Component-level interaction (hover, pressed, loading) stays in the contract's states; a screen only says when a state is entered.
- Flows (3.6) are derived from `go` and `back` actions, so the flow graph cannot drift from the screens. Hand-written flow edges become optional labels.

Interaction checks, reported like render checks:

| Check | Fails when |
| --- | --- |
| dead-end | a screen has no way back or forward, except declared end states |
| target | `go` names a screen or `open` names an overlay that does not exist |
| keyboard | an action reachable by click or gesture has no keyboard or focus path |
| gesture-only | a swipe or long-press action has no visible alternative |
| reduced-motion | a transition token has no reduced-motion variant |
| state-cover | every async action (`done`, `error`) has the matching states declared |
| loop | an `enter` handler sends to a screen whose `enter` sends back |

### 11.4 Rendering

The `render` crate (also compiled to WebAssembly for the review app) turns a screen tree, tokens and component renderers into static HTML and CSS. Static renders carry no JavaScript. Prototype renders add one small player script (under 8 KB) that runs the handlers from 11.3: navigation, states, overlays, gestures, keys and token-driven transitions, with View Transitions where the browser has them.

- **Contract tier:** each component is drawn from its contract: anatomy parts as elements, token bindings per part and state. Used when no kit exists.
- **Kit tier:** when `design/kit.json` exists and the PR has a preview deployment or the repo builds the kit entry, components render as the real ones. Chosen automatically; the active tier is shown on every render.

Deterministic checks on the rendered DOM, per state at 390 (first), 768 and 1280 px for web, and at compact phone, large phone and tablet in device frames for native, light and dark. One output line per issue: `<screen>@<width> <theme> <node>: <problem> -> <fix>`.

| Check | Fails when |
| --- | --- |
| overflow | text is clipped or a node overflows its parent |
| overlap | two sibling boxes intersect |
| phone-scroll | the page scrolls sideways at 390 |
| target | an interactive box is under 24 px (warns under 44 on phones) |
| contrast | an actual text and background pair fails the 3.3 thresholds |
| primary | more than one primary action is visible |
| accent | more than one accent hue is visible, unless a contract allows it |
| headings | heading levels skip |
| measure | a text block runs over 80 characters per line |
| states | a declared state renders the same as `default` |

### 11.5 Edit ops

Agents change screens with ops instead of rewriting files. Ops apply in order, are validated as a whole, and the changed lines are printed.

```
set <node> <arg>...                       set #header/text "Review"
insert <before|after|in> <node>: <line>   insert after #header: banner variant=info "Synced"
move <node> <before|after|in> <node>
remove <node>
use <pattern> <before|after|in> <node>
state <name> [remove]
on <node> <event> -> <action>              on #approve click -> go detail with=motion.push
off <node> <event>
```

### 11.6 CLI (Rust)

One static binary per platform, published as `@bezdock/designhub-<os>-<arch>` optional packages of `@bezdock/designhub`, so `npx @bezdock/designhub` keeps working. Targets: linux x64 and arm64, macOS x64 and arm64, windows x64. The format logic moves to the crate `designhub-core`; the MCP server and review app use the same core through WebAssembly, so there is one implementation.

Output is terse lines by default, JSON with `--json`. Every response starts with `rev <sha>`; reads are cached in `.designhub/cache` by rev.

| Command | Returns |
| --- | --- |
| `ctx [files...]` | manifest plus only the tokens, components and screens those files use |
| `q <text>` | top 5 matches across tokens, components, patterns and screens, one line each |
| `tokens <glob> [--theme t] [--resolved]` | `name: value` lines |
| `component <name> [--fields a,b]` | contract or chosen fields |
| `screen <name> [--outline \| --node id \| --state s]` | outline (ids and node kinds), one node, or one state |
| `op <screen> '<op>'...` | applies ops (11.5), prints changed lines and violations |
| `flow [name]` | the interaction graph derived from screens, one `from -event-> to` line per edge, plus interaction check results |
| `play <flow> [--steps 'click #approve,swipe-left main/list/0']` | runs a scripted path through the prototype and prints each screen, state and transition reached |
| `render <screen> [--w 390,1280] [--theme both] [--png] [--video]` | check report (11.4); `--video` records a prototype path; PNG paths only with `--png` |
| `gen <screen> --stack react-tailwind4` | code scaffold with `data-dh="<node id>"` attributes |
| `drift <screen>` | differences between the screen tree and the rendered code's `data-dh` tree |
| `diff [--since rev]` | changed `design/` items since a rev |
| `comments [id] [--open] [--on x]`, `comments done <id> --fix <sha> "reply"` | open comments one line each, a thread in full, or marks one addressed (11.8a) |

`init`, `check`, `build`, `migrate`, `mcp`, `hook` and `host` keep their behaviour. `render` and `drift` need a browser: they use Playwright's Chromium when present and print the install command otherwise. Nothing else has a runtime dependency.

Budgets, measured in CI on the fixture: cold start under 10 ms, `hook` under 20 ms p95, `ctx` under 30 ms.

### 11.7 Token budgets (tool I/O)

| Task | Budget |
| --- | --- |
| Orient | 200 |
| Read one screen outline | 150 |
| Change copy or one prop | 100 |
| Check a rendered screen | 120 |
| Propose a new screen with 4 states | 1,500 |
| Add an interaction (one handler) | 80 |
| Read a flow's interaction graph | 150 |

### 11.8 Review app

- **Screens:** the screens of a flow on one board, each marked designed, built, or drifted. Width (390, 768, 1280), theme and state toggles. View only.
- **Prototype:** play any flow as a clickable prototype at phone or desktop width: tap, swipe, keys and real transitions. Hotspots can be shown, and every handler is listed beside the screen. Approve and reject work on interactions too (`inbox#approve on click`).
- **Interaction diff:** changed handlers and transitions listed (`#approve click: go detail -> state approving`), with a side by side replay of the old and new path.
- **Diff:** tree diff first (`#header/button: variant primary -> secondary`), then side by side and an overlay slider.
- **Comments:** comment on any node, interaction, token, component or flow edge; agents act on them (11.8a). Reject with note is a comment.
- **Variants:** an agent may propose up to 3 variants (`inbox.a.screen`, `inbox.b.screen`). Picking one approves it and deletes the others in the same commit.
- **Code:** when the PR has a preview deployment, the real route shows next to the screen with `drift` results.
- **Phones:** one card per screen state, swipe to approve or reject.

### 11.8a Comments for agents

The human can comment on anything in the review app, and agents pick comments up and act on them. Comments are the only way the human gives direction besides Approve and Reject. No database: comments are files in the repo, written in the same batched review commit as approvals.

Storage, one file per thread:

```
design/comments/c-0012.md
---
on: inbox#header            # screen node, inbox#approve:click (interaction), token color.ink, component button.primary@hover, flow onboarding
status: open                # open | addressed | resolved
by: akhiakl
at: 2026-12-15T10:51Z
fix: null                   # commit sha set by the agent when addressed
---
Title reads as generic. Use "Review" and drop the subtitle on phones.

> agent (2026-12-15): Changed #header/text, removed subtitle @sm. Commit 3f1c2aa.
```

- Anchors use the same ids as ops and diffs, so a comment always points at one node, interaction, token, component state or flow edge. Comments can also sit on a whole screen or on a pixel point of a render (stored as the nearest node id plus offset).
- Status rules match approval rules: agents may set `addressed` and must fill `fix` with the commit; only the human sets `resolved` (or reopens). Rejecting an item writes an open comment, so Reject with note and comments are one mechanism.
- Replies are appended to the same file. The agent replies once per fix, in one line.
- When the PR has a GitHub review thread on the same item, the review app mirrors the comment there with a link back, so it is visible on GitHub too.

Agent access, cheap by design:

- The SessionStart hook adds one line: `3 open comments (designhub comments)`.
- `designhub comments [--open] [--on inbox]` prints one line per thread: `c-0012 inbox#header akhiakl: Title reads as generic. Use "Review"...`. Full text with `designhub comments c-0012`.
- MCP gets the same through `design_comments`.
- `designhub comments done c-0012 --fix <sha> "one-line reply"` sets `addressed`, records the fix and appends the reply.
- The Stop hook warns when a session changed an anchored item but left its open comment untouched.

Review app:

- Comment button on every node, interaction, token, component state and flow edge, and on the prototype while playing. Keyboard: `c`.
- A Comments panel lists open, addressed and resolved threads; addressed ones show the before and after of the fix so the human resolves in one click.
- Phones: long-press a part of a screen to comment.

### 11.9 Demos

Every screen feature ships with a demo that runs without sign-in. The demo starts from discovery (the questions and the approved brief), then journeys, wireframes, final screens, and one flow on web and as a native app:

- **Fixture:** the sample repo (Ledgerline) gets 4 screens (inbox, detail, settings, onboarding) with fixtures, all 4 states, a pattern, interactions between them (push, sheet, swipe to reject, keyboard j/k), and a PR fixture with one changed screen, open and addressed comments (one on a node, one on an interaction, one on a token), and a 3-variant proposal.
- **`?demo` mode:** the review app's demo opens the Screens board on that fixture as a clickable prototype, with diff, comments (add, see an agent's fix, resolve), variant picking and drift shown on canned data.
- **Landing:** the hero flow gains a screen run, using the real CLI and app UI (no invented UI): the agent runs `designhub op`, `render` and `play`, the report lines appear, the screen renders and plays its transitions, the human leaves a comment, the agent runs `designhub comments` and fixes it, and the human resolves it, picks a variant and approves. One more animated tile shows a screen at 390 and 1280 switching states.
- **Docs:** a Screens page and an Interactions page with the syntax, ops and embedded live prototypes, and a recorded terminal demo of the CLI.
- **CLI:** `designhub demo` copies the fixture into a temp folder and prints the commands to try, so anyone can run the loop locally.

### 11.10 Design first, then code

Code is built only from approved designs. The pipeline has two gates, both decided by a human:

1. **Design PR.** Agents propose tokens, components, screens and interactions under `design/` only. The human reviews them as static screens and clickable prototypes and approves or rejects with notes. No UI code changes in this PR (CI fails a design PR that touches UI files, unless they are generated outputs).
2. **Build.** Once the design PR is merged, agents implement from the approved items: `gen` writes the scaffold (layout, components, copy, handlers, transitions) from the approved screen at its approved rev, and the agent wires data and logic. The implementation PR records the design rev it was built from (`designhub: rev 7c2e9d1` in the PR body, written by `gen`).
3. **Code review.** The human checks the result against the design in the review app: the running preview next to the approved screen and prototype, with `drift` results.

Rules that enforce it:

- `gen` refuses screens that are not `approved`. Hooks block UI edits to a route whose screen is `draft` or `in_review` (warn only for files outside any screen).
- A design change after code exists goes through a new design PR first; code follows in its own PR.
- The Stop hook and CI run `drift` on UI files whose `data-dh` ids belong to a screen, and on screens changed since the recorded rev. Structural differences (missing node, wrong component, wrong variant, wrong copy) fail. `drift` also replays the flow's interaction graph against the running app (Playwright clicks by `data-dh` id) and fails when a handler leads somewhere else or uses a different transition token. Pixel differences are reported only.
- Screens without code yet show as "designed, not built" in the review app, so the build backlog is visible.

### 11.11 Token economics: the hard goal

Designing in DesignHub and then building must cost clearly fewer tokens than an agent coding the same UI directly. If it does not, the tool has no point, so this is a release gate, not a target.

The gate is a CI benchmark of the tool, never a limit on a running agent. It measures overhead and the build path only: tool I/O, file reads, edits and code generation. Discovery questions, design reasoning and critique are excluded and never capped (11.0). Quality gates run first: a path that fails a render, interaction or contrast check fails the benchmark regardless of tokens.

Where the savings come from:

- **Design is cheaper to write than code.** A screen file has no imports, class names, markup boilerplate or repeated state branches. It is expected to be about a quarter of the tokens of the equivalent TSX.
- **Code generation uses no LLM.** `gen` is deterministic: layout, components, copy, states, handlers and transitions come out of the compiler. The agent writes only data wiring and logic.
- **Agents read slices, not files.** `ctx`, `screen --node` and `tokens <glob>` return only what the task needs; generated code is never read back to understand the design.
- **Checks are text.** Render and interaction checks return report lines, so agents rarely pay for images.
- **Changes are ops plus regeneration.** A copy or prop change is one `op` and one `gen`, not an edit across several components.
- **Less rework.** Problems are rejected at the design stage, before code exists to rewrite.

Targets, total tokens per task (agent input plus output, design plus build), against the same task done by coding directly with the DesignHub plugin's rules:

| Task on the fixture | Direct coding | DesignHub | Gate |
| --- | --- | --- | --- |
| New screen, 4 states, 3 interactions | baseline | at most 40% of baseline | fail above 50% |
| Copy or prop change on an approved screen | baseline | at most 25% | fail above 40% |
| Add one interaction (sheet or push) | baseline | at most 35% | fail above 50% |
| Act on one comment on a node | baseline | at most 30% | fail above 50% |

Baselines are measured, not guessed: phase 1 records them before any feature is built.

Benchmark (`bench/tokens`), two layers:

1. **Deterministic, every CI run.** For each task the fixture has a reference solution both ways: the direct TSX diff, and the DesignHub path (screen file or ops, tool calls, wiring diff). The benchmark counts the tokens each path must read and write with the same tokenizer and fails on the gate column. Cheap and stable, so it runs on every PR.
2. **Live, weekly and before each release.** A scripted Claude Code run does each task both ways on a fresh copy of the fixture (3 runs each, median), recording total input and output tokens from the API usage fields. Results go into a table in the PR or release notes. A release is blocked if the live median misses a gate.

If a phase makes the benchmark worse, the phase is not done.

### 11.12 Delivery plan

| Phase | Delivers | Done when |
| --- | --- | --- |
| 0 | This section | Akhil approves this PR |
| 0.25 | Discovery: question flow, `brief.md`, `questions/`, `ia.json`, wireframe fidelity, designer skill rewrite | a fresh fixture goes from questions to an approved brief, journeys and wireframes with zero hand edits |
| 0.5 | `bench/tokens` with direct-coding baselines for the 4 tasks in 11.11 | baselines recorded in CI |
| 1 | `designhub-core` crate: parser, validator, screens, manifest, hooks; parity tests against the TypeScript format package | the existing suite passes against the Rust core |
| 2 | `render` crate, contract tier, prototype player, render and interaction checks, `designhub render`, `flow`, `play` | fixture demo screens render the same in CLI and app; seeded faults are caught |
| 3 | CLI commands in 11.6, cache, npm platform packages, skill rewrite | 11.6 timings, 11.7 budgets and the 11.11 deterministic gates pass in CI |
| 4 | Review app Screens view, prototype player, interaction diff, diff, comments (11.8a) with CLI, MCP and hook support, variants, WebAssembly core, `?demo` screens, landing screen run, Screens docs page, `designhub demo` | e2e passes at 390 and desktop, including the demo |
| 5 | Design-first gates (11.10), `gen` for react-tailwind4 including handlers and transitions, kit tier, `drift` (structure and interactions) in the hook and CI | a demo screen goes design PR, approval, generated build PR, and passes `check` and `drift` with zero hand edits; the live 11.11 benchmark meets every gate |
| 5b | Native: platform overrides, native primitives, device-frame rendering, platform checks, `gen --stack expo` | a demo flow renders and passes checks on web, iOS and Android, and the Expo build matches it under `drift` |
| 6 | DesignHub's own screens, then bezdock.com's screens moved into the format | both repos reviewed screen by screen |

Each phase is its own PR. The TypeScript format package stays until phase 4 ships, then is removed.
