---
title: The designhub CLI
nav: CLI
description: The designhub command line on npm. Set up a repo for Claude Code, Cursor, Codex CLI or Gemini CLI, validate design/, run the MCP server, or self-host the review app.
---

The CLI is `@bezdock/designhub` on npm. It needs Node 22 or later and has no other dependencies.

```sh
npx @bezdock/designhub init
```

To call it as `designhub`, install it globally with `npm i -g @bezdock/designhub`.

## Commands

| Command | What it does |
| --- | --- |
| `init [dir]` | Sets up a repo for your agents and adds the CI check |
| `check [root] [files...]` | Validates `design/`, and the UI files you name. Exits 1 on errors. |
| `build [root]` | Regenerates `design/manifest.json` and `design/generated/` |
| `migrate [root] [--write]` | Rewrites deprecated tokens and components to their replacements |
| `mcp [--root <dir>]` | Runs the MCP server over stdio |
| `hook <event> --agent=<name>` | Runs a guard hook, for Codex CLI and Gemini CLI |
| `host [dir]` | Sets up your own review app with Docker |
| `demo [dir]` | Writes a sample app with screens and opens its clickable prototype |
| `brand add\|pull\|status` | Inherits a shared brand from its own repo. See [Shared brand](/docs/brand). |

Screen commands (`ctx`, `q`, `screens`, `screen`, `op`, `new`, `play`, `render`, `gen`, `drift`, `diff`, `comments`, `ask`, `put`) run in a native binary that npm installs for your platform. See [Screens and interactions](/docs/screens).

Every command takes `--help`.

## init

`init` sets up each agent the repo already has config for, or Claude Code when it finds none. Choose agents with `--agent`, repeated for several:

```sh
npx @bezdock/designhub init --agent claude --agent cursor
```

| Agent | Files |
| --- | --- |
| Claude Code | `.claude/settings.json` gets the DesignHub marketplace and plugin, so everyone who trusts the repo is offered the plugin |
| Codex CLI | `.codex/config.toml`, `.codex/hooks.json`, rules in `AGENTS.md` |
| Gemini CLI | `.gemini/settings.json`, rules in `GEMINI.md` |
| Cursor | `.cursor/mcp.json`, `.cursor/rules/designhub.mdc` |

It also writes `.github/workflows/design.yml` with the [CI check](/docs/ci), unless the file exists or you pass `--no-ci`. It merges into existing settings and never overwrites them, so running it twice changes nothing. Commit the files: other agents run the CLI through `npx`, which works on any machine with Node. After a global install, `init` writes `designhub` instead, which starts the hooks faster.

## check

```sh
npx @bezdock/designhub check
npx @bezdock/designhub check . src/components/Button.tsx
```

The first form validates `design/`: tokens, aliases, contrast pairs, component contracts, icons and status. The second also checks the UI files you name for raw colors, sizes, spacing, radius and durations, and suggests the token to use:

```text
src/components/Button.tsx:1 hardcoded-color: #2563eb -> var(--color-text-muted)
1 errors, 0 warnings
```

Name a folder to check every UI file in it: `designhub check . src`.

It is the same check the GitHub Action runs, so you can run it before you push.

### React Native

With `"target": "react-native"` in the manifest ([how to set it](/docs/design-folder#react-native)), the check also reads the plain numbers in styles, in `.tsx`, `.jsx` and the `.ts` files that import `react-native`:

```text
src/app/index.tsx:209 hardcoded-size: height: 56 -> size.button
src/app/index.tsx:214 hardcoded-spacing: paddingTop: 18 -> space.inset
```

It covers padding, margin, gap, font size, line height, letter spacing, radius, durations, and width and height from 24 up once the system has `size` tokens. Token keys (`space[3]`), factors (`space.inset * 2`) and percentages pass. Positions such as `top` and `left` aren't checked. A value that belongs to a drawing can carry an [ignore with a reason](/docs/agents#allowing-an-exception).

## host

```sh
npx @bezdock/designhub host
```

Creates a GitHub App, writes `.env` and `compose.yaml`, and starts the review app with Docker. [Self-hosting](/docs/self-hosting#quick-start-with-docker) covers the options.
