---
title: Screens and interactions
nav: Screens
description: Design screens, states and interactions as text in design/screens, review them as clickable prototypes, then build the code from the approved screens.
---

Screens live in `design/screens/<id>.screen`. Each one is a short indented text file that uses only approved tokens and component contracts, so an agent can read or change one screen without loading the whole design system. Your agent writes them; you review them in the app as live renders and clickable prototypes.

Try it on a sample app first:

```sh
npx @bezdock/designhub demo
```

## The workflow

1. **Discovery.** The agent asks multiple choice questions and writes `design/brief.md` before any branding or screens.
2. **Design.** The agent proposes tokens, components and screens on a pull request. Mobile first, every state, interactions included.
3. **Review.** Open the PR in [the review app](/docs/reviewing). The Screens view renders each screen in light and dark, on web, iOS and Android, and plays it as a prototype. Comment, approve or reject.
4. **Build.** After the screens are approved, the agent builds the code from them. `designhub drift` checks in CI that the code still matches.

## A screen file

```text
screen ledgers route=/ledgers platform=web,ios,android title="Ledgers"
  states default empty loading
  data fixtures/ledgers.json
  status in_review by=agent

#page stack
  nav-bar style=large title="Ledgers"
    #new button variant=ghost size=sm icon=plus "New ledger"
      on click -> open sheet new-ledger with=motion.transition.sheet
  #list list each=ledgers
    list-row label={.name} amount={.balance}
      on click -> go ledger id={.id} with=motion.transition.push
  @empty use empty-state
@md #page pad=space.8 maxw=size.content.narrow
```

- Each line is `[#id] [@condition] kind args`. Kinds are layout primitives (`stack`, `row`, `grid`, `frame`, `text`, `media`) or component contracts (`button`, `list-row`).
- `@empty`, `@loading` and other states, and `@md` or `@lg` breakpoints, override nodes by id. The base is the phone layout.
- `on <event> -> <verb> <target> with=<transition token>` adds an interaction: `go`, `open sheet`, `back`, `set`, gestures such as `swipe-left`, and keys.
- Values are token names. A raw colour, size or duration is an error.

Expressive layouts use the same grammar: `glass=blur.glass` for frosted panels, `enter=motion.transition.enter` for entrance motion, `marquee`, absolute `inset` layers with `z`, gradient tokens as backgrounds, and SVG assets from `design/assets/`. Checks measure contrast on the rendered pixels, so text over images and gradients is covered.

## Variants

To compare directions, the agent writes `landing.a.screen`, `landing.b.screen` next to `landing.screen`. In the review queue, approving a variant picks it: it replaces the screen and the other variants are deleted in the same review commit. Variants are never routed or built.

## Checks

`designhub check` validates screens with the rest of `design/`: unknown tokens and components, missing states, unreachable screens, touch targets, copy filler, and contrast. `designhub render <screen> --check` adds browser checks on the rendered page. The CI check fails a PR whose approved screens have errors.

## Building from screens

```sh
designhub gen --all --target react   # React + Tailwind components with data-dh ids
designhub gen --all --target expo    # React Native screens with testID
designhub gen --all --target html    # static clickable pages, any stack
```

Generation is deterministic and uses no model. For Vue, Svelte, SwiftUI, Jetpack Compose or anything else, the agent ports the approved screen by hand and keeps the node ids (`data-dh`, `testID`, `accessibilityIdentifier`, `testTag`), so `designhub drift` can still compare the code to the design.

## Reading screens cheaply

The screen commands run in a native binary and print short text, so an agent spends its tokens on design work rather than on reading files:

| Command | What it prints |
| --- | --- |
| `designhub ctx [files...]` | The manifest, open comments and what the named code files use |
| `designhub screen <id> --outline` | One line per node |
| `designhub screen <id> --node #ref` | One node and its children |
| `designhub q <text>` | Matching tokens, components, screens and comments |
| `designhub comments` | Open review comments to act on |

The repo's benchmark compares a DesignHub session to coding the same screens directly. The sample app uses 16% of the tokens, and CI fails above 50%.
