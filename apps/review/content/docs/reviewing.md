---
title: Reviewing changes
nav: Reviewing
description: Approve and reject design system changes in the DesignHub review app, see what a change affects, and preview components from your PR's deployment.
---

When an agent proposes a token, component, icon or flow, it waits in the review app until you decide. You can use the hosted app at [designhub.bezdock.com](/), or [run your own](/docs/self-hosting).

## Sign in

Press **Sign in** and approve the DesignHub GitHub App. The app asks to be installed on the repositories you want to review; it only sees those. If you'd rather look first, the [demo](/app?demo) runs on sample data with no sign-in and never writes to GitHub.

## The four spaces

The app opens on the pull request with the most waiting. Its tabs are four spaces, and each keeps its own address, so Back and shared links work.

- **Screens**: every screen on one board, laid out by the app's own taps. Drag to move around, scroll or pinch to zoom, and drag a screen aside. It stays there in your browser until you press Reset layout. Point at a screen, or hold it on a phone, to follow its links. A part the pull request changed is outlined on the render. Open a screen and its cases spread out in light and dark: each state, and each sheet or menu it opens. Beside them, the screen in plain words, its file with the changed line, comments to resolve and any question the agent asked about it.
- **Components**: the same board, with each component in the order the screens use it. Open one for every variant and state, errors and long labels, the screens that use it, and its rules and tokens.
- **Global styles**: a page to scroll through colour, typography, icons, space and radius, and motion. Each section shows its file on request and is approved on its own.
- **Brand**: identity, voice, rules, guidelines and goals, read from `brand.md` and `brief.md`. Lines marked suggested are not in the files yet.

On a phone the same spaces open one at a time, and a swipe on a case shows the other theme or the next case.

## Approve, reject, submit

Decisions queue up in the browser first, so you can work through a PR and change your mind before anything is written.

1. **Approve** an item, or every item in the PR that has no problems.
2. **Reject with note** when something needs to change. Be specific: which token, state or rule, and what to do instead. The note is saved in `design/reviews/` and the agent reads it at the start of its next session.
3. Press **Submit review**. DesignHub writes one commit on the PR branch that sets each item's status, regenerates the generated files and updates the manifest, then posts the **DesignHub review** check.

Merge the PR on GitHub as usual. With **DesignHub review** required on your default branch, a PR can't merge until its design changes are reviewed.

## Keyboard shortcuts

| Key | Does |
| --- | --- |
| `j` | Next item waiting, in the space it lives in |
| `k` | Previous item waiting |
| `a` | Approve |
| `r` | Reject with a note. `Ctrl` or `⌘` + `Enter` saves it, `Esc` cancels |
| `u` | Take the current item out of the queue |
| `s` | Submit review |
| `Esc` | Back from a screen or component to the whole board |

## What a change affects

For a token, the review app shows every token that aliases it, in any theme, and every component bound to it. The PR comment from the [CI check](/docs/ci) adds how many UI files use each pending item. Together they tell you how far a change reaches before you approve it.

## Deprecating and migrating

When you deprecate an item, name its replacement in `replacedBy`. Agents then stop using it, and `design_migrate` rewrites CSS variables, component names and import paths to the replacement. It's a dry run unless you pass `write`:

```sh
node plugin/dist/cli.mjs migrate . --write
```

## Preview deployments

If your PRs get a preview deployment, the review app can show the real component from it. Set the URL pattern in the manifest through `design_propose` (kind `manifest`):

```json
{ "preview": "https://pr-{pr}.myapp.pages.dev/{path}" }
```

The placeholders are `{pr}`, `{branch}` (made URL-safe), `{sha}` and `{path}`. A component contract with `"preview": "/design/button"` then shows that page from the PR's deployment next to its contract.
