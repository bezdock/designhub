---
title: DesignHub docs
nav: Overview
description: How DesignHub works, how to add it to a project, and how to review what your coding agents propose.
---

DesignHub keeps a project's design system as plain files in the repo, under `design/`. Your coding agents read those files before they write UI, they can't use a raw color or an off-scale size without being stopped, and any change they make to the design system waits for a person to approve it.

You don't edit tokens by hand and you don't keep a design tool in sync. Agents propose. You look and approve.

## How the pieces fit

| Piece | Runs | What it does |
| --- | --- | --- |
| `design/` folder | In your repo | Tokens (W3C DTCG), component contracts, icons, flows and each item's review status |
| Plugin | In Claude Code, on your machine | An MCP server the agent reads the design system through, plus hooks that block hardcoded values while it works |
| Review app | [designhub.bezdock.com](/?demo) or self-hosted | An inbox of everything waiting for review, with light and dark previews. Approvals become one commit on the agent's PR |
| CI check | GitHub Actions | Validates `design/` and the UI files a PR changes, and refuses approvals that didn't come from the review app |

Nothing about your design system is stored by DesignHub. The repo is the source of truth, and every decision is a commit you can read in `git log`.

## Where to start

- [Getting started](/docs/getting-started): install the plugin, let Claude propose a first design system, and review it.
- [The design folder](/docs/design-folder): what goes in `design/` and how items move from draft to approved.
- [Reviewing changes](/docs/reviewing): approve and reject in the review app, preview deployments, and what a change affects.
- [What agents can and can't do](/docs/agents): the rules the plugin enforces, escape hatches, and setup for Cursor, Codex CLI and Gemini CLI.
- [CI check](/docs/ci): the GitHub Action, its inputs and the PR comment.
- [Self-hosting](/docs/self-hosting): run your own review app on Cloudflare Pages.

Want to look around first? The [live demo](/?demo) runs the review app on sample data and never writes to GitHub.
