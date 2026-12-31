---
title: What agents can and can't do
nav: Agent rules
description: The rules the DesignHub plugin enforces while Claude Code works, the MCP tools agents use, how to allow an exception, and setup for Cursor, Codex CLI and Gemini CLI.
---

The plugin gives Claude Code the design system to read and stops it from working around it. Every rule below is checked again by the [CI check](/docs/ci), so a change that slips past a hook still can't merge.

## While Claude works

| When | What happens |
| --- | --- |
| Session start | The manifest (about 150 tokens) and any open rejection notes are added to the session, so Claude knows the design system and what you asked it to fix. |
| Before an edit | Raw colors, `px` font sizes, spacing or radius off the scale, raw durations, unknown tokens, and draft or deprecated tokens are blocked. In a [React Native](/docs/design-folder#react-native) project, plain numbers in styles count too. The message names the token to use instead. |
| After an edit | If the project has impeccable installed, its detector runs on the file. |
| Before stopping | Every changed file is checked. Claude can't finish with violations. After three rounds it stops and reports what's left. |
| Shell commands | Commands that write into `design/` (redirects, `sed -i`, `tee`, `cp`, `mv`, scripts) are blocked. A `design/` change that appears after a shell command without going through `design_propose` stops the turn. |

Edits to `design/` itself go through `design_propose` only. It validates the change, sets the status to `draft` or `in_review`, and rebuilds the generated files. It refuses to set `approved`.

Some changes only hold together: a new color needs a value in every theme, and a contrast pair needs both of its tokens. `design_propose` takes the rest of such a set in `also`, then checks and writes all of it or none of it. In token files, `null` removes a token, a field of a token, or the file's contrast `pairs`.

## MCP tools

The plugin's MCP server runs on your machine, reads and writes your working tree, and never talks to GitHub. Every reply is short text that starts with `rev`, the commit of the last `design/` change.

| Tool | What it returns |
| --- | --- |
| `design_manifest` | The manifest |
| `design_tokens` | Tokens as flat `name: value` lines, filtered by group, theme or a path like `color.text.*` |
| `design_component` | A component contract, or only the fields asked for |
| `design_icon` | An icon as SVG, as a React component, or just its import path |
| `design_flow` | A flow's screens and transitions |
| `design_find` | The five best matches across tokens, components and icons |
| `design_propose` | Validates a change and writes it as `draft` or `in_review`, or returns the problems and writes nothing |
| `design_check` | Problems in the given code or `design/` files |
| `design_migrate` | Rewrites uses of deprecated items to their replacements (dry run unless `write`) |

## Allowing an exception

Sometimes a raw value is right, like a partner's brand color in their logo. Name the rule and give a reason, on the same line:

```css
color: #e4002b; /* designhub-ignore[hardcoded-color]: partner logo uses their brand red */
```

or on the line above, with `-next-line`:

```css
/* designhub-ignore-next-line[hardcoded-color]: partner logo uses their brand red */
color: #e4002b;
```

A file that styles something other than your product, such as a third-party widget theme, can opt out whole with a comment in its first three lines:

```css
/* designhub-ignore-file: theme for the embedded map widget */
```

A bare `designhub-ignore` without a rule and a reason is an error. CI lists every ignore a PR adds, so they get reviewed too.

## Version mismatches

`manifest.json` records the generator version that wrote it. If a teammate's newer plugin wrote `design/`, older tools refuse to read it rather than misread it. Update the plugin and try again.

## Other agents

Cursor, Codex CLI and Gemini CLI use the same MCP server and rules. Run the setup for your agent in each project:

```sh
npx @bezdock/designhub init --agent codex    # or cursor, gemini
```

| Agent | MCP server | Rules file | Guard hooks |
| --- | --- | --- | --- |
| Codex CLI | `.codex/config.toml` | `AGENTS.md` | Session start, edits, shell and stop, in `.codex/hooks.json`. Trust them with `/hooks`. |
| Gemini CLI | `.gemini/settings.json` | `GEMINI.md` | Session start, edits and shell |
| Cursor | `.cursor/mcp.json` | `.cursor/rules/designhub.mdc` | None. The CI check enforces the same rules. |

The config runs the CLI through `npx`, so you can commit it and it works for everyone on the team. If you install the CLI globally first (`npm i -g @bezdock/designhub`), `init` writes `designhub` instead, which starts the hooks faster.
