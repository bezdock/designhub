---
title: The design folder
nav: Design folder
description: What goes in a project's design/ folder, the W3C DTCG token format DesignHub uses, component contracts, icon rules and review status.
---

Everything DesignHub knows about a project lives in its `design/` folder. Agents change it only through the MCP server's `design_propose` tool, which validates each change and keeps its status. Hand edits are blocked by the plugin and caught by CI.

```text
design/
  manifest.json          small index, the first thing an agent reads
  brand.md               audience, metaphor, voice, do and don't (60 lines max)
  tokens/
    color.tokens.json    W3C DTCG 2025.10
    type.tokens.json
    space.tokens.json    spacing, radius, size
    motion.tokens.json   duration, easing
    themes/
      light.tokens.json  semantic aliases per theme
      dark.tokens.json
  components/
    button.contract.json one contract per component
  icons/
    arrow-right.svg
  flows/
    onboarding.flow.json screens and how you move between them
  reviews/               rejection notes, append-only
  generated/             build output: tokens.css, tokens.ts, Tailwind theme, DESIGN.md
```

## The manifest

`manifest.json` is an index of counts and statuses, capped at 1,200 bytes so an agent can read it for about 150 tokens. The plugin puts it into every Claude Code session at the start, so most sessions need no tool call to know what's there.

```json
{
  "v": 1,
  "name": "Acme",
  "stack": "react-tailwind4",
  "themes": ["light", "dark"],
  "tokens": { "color": 42, "type": 9, "space": 14, "motion": 6, "hash": "a1f3" },
  "components": { "button": "approved", "input": "in_review" },
  "icons": 31,
  "flows": ["onboarding"],
  "pending": 3,
  "rev": "7c2e9d1"
}
```

`rev` is the short commit of the last `design/` change. Every MCP reply starts with it, so an agent can skip re-reading what hasn't changed. Above 25 components, the list collapses to a count per status.

## Tokens

Tokens use the [W3C Design Tokens Format](https://www.designtokens.org/tr/2025.10/format/) (2025.10): `$value`, `$type`, `$description`, and aliases written as `{color.brand.500}`.

There are two tiers:

- **Primitives** hold raw values, like `color.brand.500`. Colors are stored in `oklch`.
- **Semantic tokens** say what a value is for, like `color.text.default` or `color.surface.raised`, and alias a primitive. Each theme file maps them to different primitives.

Components bind to semantic tokens only. That keeps theming to one file per theme and lets DesignHub check contrast for every pair in every theme.

### Contrast pairs

Each color token file can list the text and surface pairs to check, in its `$extensions.designhub.pairs`. The validator checks every pair in every theme with APCA and WCAG. A pair is `["color.ink", "color.canvas"]`, optionally with a size (`body`, `large` or `ui`), or an object:

| Field | Meaning |
| --- | --- |
| `fg`, `bg` | The two tokens |
| `size` | `body` (default), `large`, or `ui` for borders, focus rings and icons, checked at 3:1 |
| `over` | For a translucent background, the opaque surface under it |
| `exempt` | Skip the pair and say why, for example `"disabled state"` |

A pair that passes within 5 points (APCA Lc) of its minimum gets a warning, so you see it before a small change breaks it.

### Generated files

`design/generated/` holds `tokens.css`, `tokens.ts`, a Tailwind v4 `@theme`, and a `DESIGN.md` that other tools can read. They're rebuilt on every proposal, never edited by hand and never read by agents. CI fails if they're out of date.

### React Native

React Native can't read CSS variables. Set the target in the manifest, through `design_propose` (kind `manifest`, content `{ "target": "react-native" }`), and `tokens.ts` holds plain values instead:

```ts
import { color, space, type } from '../design/generated/tokens';

const t = color[theme]; // 'light' or 'dark'
<Text style={{ ...type.body, color: t.textDefault, marginTop: space.inset }} />
```

There is one export per token group, with the rest of the name in camel case: `color.text.default` is `color[theme].textDefault` and `space.4` is `space[4]`. Sizes are in dp (1rem is 16), durations in ms, colors in hex, and text styles are ready to spread. Groups that a theme overrides are keyed by theme first. The other generated files stay the same.

A custom font has one name per weight in React Native. List the names your app loads on the `fontFamily` token, and each text style gets the right one:

```json
"body": {
  "$value": ["Inter", "sans-serif"],
  "$extensions": { "designhub": { "faces": { "400": "Inter_400Regular", "600": "Inter_600SemiBold" } } }
}
```

A text style with a weight that has no name fails the check. Without `faces`, styles use the family name and `fontWeight`.

The target also changes the code check, see [CLI](/docs/cli#react-native). It needs version 1.1.0 or later of the CLI, the plugin and the CI check. Older ones reject the field, so update all three before you set it.

## Status

Every item (a token file, a contract, an icon, a flow) carries a status:

| Status | Meaning |
| --- | --- |
| `draft` | Work in progress |
| `in_review` | Waiting for a person in the review app |
| `approved` | Code may use it |
| `deprecated` | Being replaced. `replacedBy` names the replacement |

Agents can move an item to `draft` or `in_review`. Only the review app can set `approved` or `deprecated`, and it does that as you. Editing an approved item sends it back to `in_review`, and CI rejects an approved item whose content changed without a review.

Status is stored in each file's `$extensions.designhub` block:

```json
"$extensions": { "designhub": { "status": "in_review", "by": "agent", "note": "reviews/2026-11-30-button.md" } }
```

It applies to a whole token file by default. You can override it per token, for example to approve a palette except one red.

## Component contracts

A contract describes a component's parts, props, states and which tokens style it. It doesn't contain the implementation.

```json
{
  "name": "button",
  "anatomy": ["root", "icon?", "label"],
  "props": { "variant": ["primary", "secondary", "ghost"], "size": ["sm", "md"] },
  "states": ["default", "hover", "focus-visible", "active", "disabled", "loading"],
  "tokens": {
    "primary.root.bg": "{color.action.primary}",
    "primary.root.bg@hover": "{color.action.primary-hover}",
    "root.radius": "{radius.control}"
  },
  "a11y": { "role": "button", "minTarget": 24, "focusRing": "{color.focus}" },
  "rules": ["One primary per view", "Loading keeps width"],
  "impl": "src/components/Button.tsx"
}
```

`impl` links the contract to its code, so the hooks can check that the component matches and the review app can show the real thing.

## Icons

Icons are SVG files that follow these rules. The validator reports each one it breaks.

- `viewBox="0 0 24 24"`, with no `width` or `height` on the `<svg>`. Size icons with CSS.
- `fill` and `stroke` are `currentColor` or `none`.
- No `style` attributes or `<style>` elements.
- No embedded raster images.
- No scripts or event handlers.
- No `id` attributes, because they collide when icons are inlined (a warning).
- 1,536 bytes at most.
- Named for what they mean, not what they look like: `archive`, not `box-down`.

An icon's status lives in a `<metadata>` element, because SVG optimizers strip data attributes:

```xml
<metadata>{"designhub":{"status":"in_review","by":"agent"}}</metadata>
```

## Flows

A flow is a small graph of screens and how you move between them. The review app draws it as a diagram.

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

## Monorepos

Put a `designhub.json` at the repo root that lists each folder with its own `design/`:

```json
{ "systems": ["apps/web", "apps/admin"] }
```

MCP tools then take an optional `system` (the first one by default), hooks check each file against the system of its folder, CI checks every system, and the review app lists each one separately. One **DesignHub review** check covers them all.
