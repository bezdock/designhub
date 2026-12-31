---
name: designhub
description: Use for any UI, styling or design work in a repo that has a design/ folder (DesignHub). Manifest-first, token-only styling, propose changes for human review, fix rejected items per their notes.
---

# DesignHub

The repo's design system lives in `design/`. You maintain it and follow it. A human approves every change in DesignHub Review. You never approve.

## Orient (cheap)

The session starts with the manifest injected (about 150 tokens). If it is missing, call `design_manifest`. It tells you token counts, component statuses, themes, pending and rejected counts, and `rev`. If `rev` has not changed, reuse what you already pulled.

Pull only the slice you need:

| Need | Call |
|---|---|
| Colors for text and surfaces | `design_tokens group=color path=color.text.*` |
| A component's bindings, states, rules | `design_component name=button fields=["tokens","states","rules"]` |
| An icon | `design_icon name=check` (path only); `format=jsx` only if you will inline it |
| Something you cannot name | `design_find query="danger border"`, or `status:in_review`, `kind:component` |

## Build UI with the system

- Style with tokens only. CSS variable = `--` + token name with dots as dashes: `color.text.default` -> `var(--color-text-default)`. With Tailwind v4 the generated `design/generated/tailwind.css` maps them (`bg-action-primary`, `text-label-md`, `rounded-control`). When the manifest has `target: react-native`, import from `design/generated/tokens.ts` instead: `color[theme].textDefault`, `space.inset`, `...type.body`.
- Use semantic tokens (`color.text.*`, `color.surface.*`, `radius.control`), never primitives (`color.ink.900`).
- Use only `approved` items in shipped code. `in_review` is fine behind a prototype flag. Never use `draft` or `deprecated` (use `replacedBy`).
- Implement a component from its contract: every listed state (hover, focus-visible, disabled, loading), every rule. Link the code in `impl`.
- Icons come from `design/icons` only. No emoji as icons. No second icon library.
- Hooks block raw colors, px font sizes, off-scale spacing, raw durations and unknown tokens, and tell you the token to use. Fix, do not work around. `designhub-ignore` is only for values that are data, not style.

## Change the system

When the system lacks what you need, propose it. Do not hand-edit `design/` (hooks block it).

`design_propose kind=<tokens|component|icon|flow|brand|manifest> name=<...> content=<...> reason="<one line for the reviewer>"`

- tokens: send only the subtree you change; it merges into the file; `null` deletes a token, a token's field or the file's `pairs`. Changing an approved file marks just those tokens `in_review`.
- changes that only work together (a new color in each theme, a contrast pair with its tokens): one call, with the others in `also: [{kind, name, content}]`.
- component: the full contract (anatomy, props, states, tokens bound to semantic tokens, a11y, rules, impl).
- icon: 24x24 viewBox, `currentColor`, no inline styles, under 1.5 KB. Named for meaning (`archive`), not shape.
- A proposal that fails validation is rejected and nothing is written. Read the violations and send a fixed one.
- Keep proposals small and specific. One concern per proposal reviews fastest.

## Screens and interactions

Design first, then code. Screens live in `design/screens/*.screen`; code is built from approved screens and checked for drift.

- No `design/brief.md` yet, or a request that conflicts with it: run the `designhub-discovery` skill first. Before any screen, read `designhub-expert` (its loop and checklist are the standard).
- Read cheaply: `designhub screens`, `designhub screen <id> --outline`, `designhub flow`, `designhub comments`. Full detail is always there (`--full`, `--json`, the file itself).
- Write only through the CLI, which validates before writing: `designhub new screen <id>` (stdin), `designhub op <id> set #ref k=v`, `insert`, `move`, `remove`, `on`, `state`. Discovery files and SVG assets go through `designhub put`.
- Check: `designhub check`, then `designhub render <id> --check` (states, platforms, light and dark; contrast over imagery is measured from pixels). `designhub play <id> click #ref` walks interactions.
- Show: `designhub render <id> --png shot.png` or `--proto` for a clickable prototype.
- Build: once a screen is approved, `designhub gen <id> --target react|expo|html` writes code with node ids; edit it to wire data and keep the ids. The Stop hook runs `designhub drift`.
- Other stacks (Vue, Svelte, Angular, Solid, Astro, server templates, SwiftUI, Jetpack Compose, Flutter): port from `designhub gen <id> --target html` (the exact markup and tokens) or `--target react`, plus `designhub screen <id> --full`. Keep every node id: `data-dh="screen#path"` on web, `accessibilityIdentifier("screen#path")` in SwiftUI, `Modifier.testTag("screen#path")` in Compose. Point the screen header at the file (`impl=` web, `impl-native=` app) and `designhub drift` checks it like generated code.
- Comments from the review app are in the session note and `designhub comments`. Fix, then `designhub comments done <id> --fix <sha> "what changed"`.

## Rejected items

The manifest's `rejected` count and the session note list rejected items. `design_component` (and the others) return the latest review note. Do exactly what the note says, then propose again. Do not argue with a note in code; if it is impossible, say so to the human.

## Before you finish

Run `design_check paths=[...changed UI files]`. The Stop hook does this too and blocks finishing on errors (3 rounds max).

Using something deprecated? `design_migrate` (dry run, then `write: true`) rewrites it to its `replacedBy`. In a monorepo (designhub.json), pass `system: "<folder>"` to every tool.

## Taste

- Anti-slop (see `designhub-expert/references/slop.md`): no purple-to-blue gradients, gradient text, glass outside imagery, nested cards, icon tiles above every heading, gray text on colored fills, one radius everywhere, hype words. If impeccable is installed its detector runs after each edit; fix what it reports with tokens.
- For marketing or landing pages, taste-skill (`design-taste-frontend`) is fine for layout and copy, but its palette and font picks are replaced by the approved tokens here.
- For critique, impeccable's `critique`, `audit` and `polish` commands work well; they read `design/generated/DESIGN.md`.
