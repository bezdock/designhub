---
title: Reviewing changes
nav: Reviewing
description: Approve and reject design system changes in the DesignHub review app, see what a change affects, and preview components from your PR's deployment.
---

When an agent proposes a token, component, icon or flow, it waits in the review app until you decide. You can use the hosted app at [designhub.bezdock.com](/), or [run your own](/docs/self-hosting).

## Sign in

Press **Sign in** and approve the DesignHub GitHub App. The app asks to be installed on the repositories you want to review; it only sees those. If you'd rather look first, the [demo](/app?demo) runs on sample data with no sign-in and never writes to GitHub.

## The inbox

The **Inbox** lists every open pull request that has items `in_review`, across all the repositories where the app is installed. Each item shows a preview in light and dark, plus what you need to judge it:

- **Tokens**: the value in each theme, contrast against the surfaces it's paired with, the tokens that alias it and the components that use it.
- **Components**: the contract's anatomy, props, states, token bindings, accessibility and rules. With a preview deployment set up, the real component from the PR.
- **Icons**: the icon at several sizes, in both themes.
- **Flows**: the screens and transitions as a diagram.

The other tabs (**Tokens**, **Icons**, **Components**, **Flows**) show the whole design system as it stands.

## Approve, reject, submit

Decisions queue up in the browser first, so you can work through a PR and change your mind before anything is written.

1. **Approve** an item, or every item in the PR that has no problems.
2. **Reject with note** when something needs to change. Be specific: which token, state or rule, and what to do instead. The note is saved in `design/reviews/` and the agent reads it at the start of its next session.
3. Press **Submit review**. DesignHub writes one commit on the PR branch that sets each item's status, regenerates the generated files and updates the manifest, then posts the **DesignHub review** check.

Merge the PR on GitHub as usual. With **DesignHub review** required on your default branch, a PR can't merge until its design changes are reviewed.

## Keyboard shortcuts

| Key | Does |
| --- | --- |
| `1` to `5` | Inbox, Tokens, Icons, Components, Flows |
| `j` or `↓` | Next item |
| `k` or `↑` | Previous item |
| `a` | Approve |
| `A` | Approve every item in this PR that has no problems |
| `r` | Reject with a note. `Ctrl` or `⌘` + `Enter` saves it, `Esc` cancels |
| `u` | Take the current item out of the queue |
| `s` | Submit review |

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
