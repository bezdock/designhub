# @bezdock/designhub

The command line for [DesignHub](https://designhub.bezdock.com): design systems your coding agents follow.

DesignHub keeps a project's tokens, components, icons and flows as files in its repo, under `design/`. Coding agents read them over MCP before they write UI, hooks block hardcoded values, and every change to the system is a proposal that a person approves in the [review app](https://designhub.bezdock.com/app?demo). This CLI sets a repo up for it and runs the same checks locally.

```sh
npx @bezdock/designhub init
```

Node 22 or later. No other dependencies.

## Commands

| Command | What it does |
| --- | --- |
| `init [dir]` | Sets up a repo. Adds the DesignHub plugin to `.claude/settings.json`, or configures other agents with `--agent`, and writes `.github/workflows/design.yml`. |
| `check [root] [files...]` | Validates `design/`. With files, also checks that UI code uses tokens instead of raw values. Exits 1 on errors. |
| `build [root]` | Regenerates `design/manifest.json` and `design/generated/` (CSS variables, Tailwind theme, `tokens.ts`, `DESIGN.md`). |
| `migrate [root] [--write]` | Rewrites deprecated tokens and components to their replacements. A dry run without `--write`. |
| `mcp [--root <dir>]` | Runs the DesignHub MCP server over stdio, for agents without the plugin. |
| `hook <event> --agent=<name>` | Runs a guard hook. `init` writes these for Codex CLI and Gemini CLI. |
| `host [dir]` | Sets up your own review app with Docker: creates the GitHub App, writes `.env` and `compose.yaml`, and starts it. |

Every command takes `--help`.

## Set up a repo

```sh
npx @bezdock/designhub init
```

`init` looks at the agent config the repo already has and sets up each one it finds. With none, it sets up Claude Code. Pick agents yourself with `--agent`, repeated for several:

```sh
npx @bezdock/designhub init --agent claude --agent codex
```

| Agent | What `init` writes |
| --- | --- |
| Claude Code | `.claude/settings.json`: the DesignHub marketplace and plugin. Everyone who trusts the repo is offered the plugin, with its MCP server, hooks and skills. |
| Codex CLI | `.codex/config.toml` (MCP server), `.codex/hooks.json` (guard hooks), rules in `AGENTS.md` |
| Gemini CLI | `.gemini/settings.json` (MCP server and hooks), rules in `GEMINI.md` |
| Cursor | `.cursor/mcp.json`, `.cursor/rules/designhub.mdc`. Cursor has no hooks, so the CI check enforces the rules. |

All of it is safe to commit. Other agents run the CLI through `npx`. If you install it globally first, `init` writes `designhub` instead, which starts each hook faster:

```sh
npm i -g @bezdock/designhub
designhub init --agent codex
```

`init` never overwrites: it merges into existing settings, appends the rules once, and skips the workflow if `design.yml` exists. Add `--no-ci` to skip the workflow.

Then ask your agent for UI work. With no `design/` yet, it proposes one from the colors, type and spacing already in your code. Open the pull request in the [review app](https://designhub.bezdock.com/app), approve or reject each item, and merge on GitHub. The [getting started guide](https://designhub.bezdock.com/docs/getting-started) walks through it.

## Check locally

```sh
npx @bezdock/designhub check                    # design/ only
npx @bezdock/designhub check . src/Button.tsx   # and these UI files
```

The output is one line per problem, with the closest token to use instead:

```text
src/Button.tsx:1 hardcoded-color: #2563eb -> var(--color-text-muted)
1 errors, 0 warnings
```

It runs the same validation as the `bezdock/designhub/check@v1` GitHub Action.

## Self-host the review app

```sh
npx @bezdock/designhub host
```

It asks for the address people will open, creates a private GitHub App through GitHub's own app-creation page, generates the session secret, writes `.env` and `compose.yaml` into `./designhub`, and starts the container. You need Docker with Compose. Options: `--url`, `--org`, `--port`, `--image`, `--no-start`, `--force`, `--yes`. The full guide, including Cloudflare Pages and Vercel, is at [designhub.bezdock.com/docs/self-hosting](https://designhub.bezdock.com/docs/self-hosting).

## Links

- [Docs](https://designhub.bezdock.com/docs/)
- [Live demo of the review app](https://designhub.bezdock.com/app?demo)
- [Source](https://github.com/bezdock/designhub)
- [Free APCA contrast checker](https://designhub.bezdock.com/tools/contrast) and [DTCG token checker](https://designhub.bezdock.com/tools/tokens)

Apache-2.0. A tool by [Bezdock](https://bezdock.com).
