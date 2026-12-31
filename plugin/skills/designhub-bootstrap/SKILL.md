---
name: designhub-bootstrap
description: Create a design/ folder (DesignHub design system) for a new or existing repo. Use when there is no design/manifest.json and the work involves UI, or when asked to set up a design system.
---

# Bootstrap a DesignHub design system

Everything you create is proposed as `in_review`; the human approves it in DesignHub Review. Work through `design_propose` only.

## 1. Brand intake (design/brand.md, max 60 lines)

Run the `designhub-discovery` skill first (multiple-choice questions, research, brief.md). For brand, also settle audience, the one metaphor, voice and what makes it ownable as multiple-choice questions; the brandkit skill's strategy intake (`npx skills add https://github.com/Leonxlnx/imagegen-skills --skill brandkit`) is a good source of options. Write `brand.md` with sections Audience, Metaphor, Voice, Do, Don't. Board images and logo concepts are optional references kept outside `design/`.

`design_propose kind=brand name=brand content="<markdown>" reason="brand intake"`

## 2. Name and stack

`design_propose kind=manifest name=manifest content={"name":"<product>","stack":"<react-tailwind4|react-css|vue|svelte|react-native-expo|...>"} reason="bootstrap"`

For React Native, add `"target":"react-native"`: tokens.ts then holds numbers and hex, and the hooks read plain numbers in styles. Put the font names the app loads on each `fontFamily` token: `$extensions.designhub.faces: {"400":"Inter_400Regular","600":"Inter_600SemiBold"}`.

## 3. Read what exists

Run the extractor on the existing UI code. The DesignHub CLI path is in the session-start note.

`node <cli> extract src`

It counts hardcoded colors, font sizes, spacing, radius and durations. Cluster near-duplicates (colors that differ by a hair, 15px vs 16px) into one scale. Existing CSS variables and a Tailwind config are also good sources.

## 4. Tokens (DTCG 2025.10)

Propose one file at a time: `color`, `type`, `space` (spacing, radius, size), `motion`, then `themes/light` and `themes/dark`.

- Two tiers. Primitives hold values (`color.ink.900` in `oklch`). Semantic tokens alias them (`color.text.default: {color.ink.900}`) and live in theme files when they differ per theme. Components bind to semantic tokens only.
- Colors in oklch: `{"colorSpace":"oklch","components":[L, C, H]}`.
- Declare contrast pairs on the color file: `$extensions.designhub.pairs: [["color.text.default","color.surface.default"], ...]`. Validation enforces APCA Lc 60 for body text (45 large, 30 UI) and WCAG AA in every theme.
- One type ratio for the whole scale (for example 1.2 or 1.25).

## 5. Refuse generic defaults

Do not propose these unless the human explicitly asks: Inter/Roboto-only type, purple-to-blue primaries or gradients, one radius for everything, gray-500 body text on white. Derive choices from brand.md's metaphor instead and say why in `reason`.

## 6. Components and icons

Contracts for the components the code already has (button, input, card...), each with anatomy, props, states (`focus-visible` and `disabled` for anything interactive, `loading` when async), token bindings, a11y and rules, and `impl` pointing at the code. Icons: 24 grid, currentColor, named for meaning.

## 7. Hand off

Run `design_check`. Tell the human how many items are waiting and that they review them in DesignHub Review. Do not refactor UI code to the new tokens until they are approved, unless asked.
