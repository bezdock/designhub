---
title: Convert Tokens Studio and Style Dictionary tokens to DTCG
nav: Convert tokens to DTCG
description: How to move design tokens from Tokens Studio or Style Dictionary to the W3C Design Tokens format (DTCG 2025.10), what changes, and what you have to fix by hand.
---

The W3C Design Tokens Community Group format, DTCG, is the shared file format for design tokens. Version 2025.10 is the first stable one. DesignHub stores tokens in it, and so do a growing number of tools. If your tokens come from Tokens Studio or an older Style Dictionary setup, they are close to DTCG but not the same.

The free [token checker](/tools/tokens) converts a file in your browser and lists every change. This page explains what it changes, so you can check the result.

## What changes

| Before | After, in DTCG 2025.10 |
| --- | --- |
| `value`, `type`, `description` | `$value`, `$type`, `$description` |
| Types such as `sizing`, `spacing`, `borderRadius`, `fontSizes` | `dimension` |
| `fontFamilies`, `fontWeights`, `lineHeights`, `boxShadow`, `time` | `fontFamily`, `fontWeight`, `number`, `shadow`, `duration` |
| `"16px"` or a bare `16` | `{ "value": 16, "unit": "px" }` |
| `"#2563eb"` | A color object with a color space and components. The converter writes oklch and keeps the hex as `hex`. |
| `"150%"` line height | `1.5` |
| `"700"` font weight | `700` |
| `"Inter, sans-serif"` | `["Inter", "sans-serif"]` |
| `"200ms"` | `{ "value": 200, "unit": "ms" }` |
| `"cubic-bezier(0.2, 0, 0, 1)"` | `[0.2, 0, 0, 1]` |
| Tokens Studio references like `$colors.primary` | `{colors.primary}` |
| Names like `fontSize` or `Font Size` | `font-size` |

References are rewritten to follow renamed tokens, so `{Colors.Primary}` still points at the token after it becomes `colors.primary`.

## What you fix by hand

- **Math.** Tokens Studio allows formulas such as `{spacing.base} * 2`. DTCG has no math. The checker lists each one; set the value yourself, or add a token for it.
- **Theme and set metadata.** `$themes` and `$metadata` belong to Tokens Studio, not to the token file. They are left out. In DTCG, put each theme in its own file, or keep one file per mode.
- **Names DTCG can't use.** A name can't start with `$` or contain `{`, `}` or `.`. The checker lists any it couldn't rename.

## Check the result

Paste the converted file back into the [token checker](/tools/tokens). It validates the file against DTCG 2025.10: types, units, color objects and broken references.

To use the tokens with coding agents, run `npx @bezdock/designhub init` in the repo and ask your agent to set up a design system from the converted file. It proposes them as `design/tokens/*.tokens.json`, one file per theme under `themes/`, and you approve them in the review app. DesignHub then checks contrast between the color pairs you list and generates CSS variables, a Tailwind theme and a TypeScript file. See [the design folder](/docs/design-folder).
