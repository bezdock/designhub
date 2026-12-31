---
title: Changelog
description: What changed in DesignHub, newest first. New features in the plugin, CLI, review app and docs, also available as an Atom feed.
---

Subscribe with the [Atom feed](/changelog.xml). Releases of the plugin and CLI are on [GitHub](https://github.com/bezdock/designhub/releases).

## 2027-01-01

- The review app's loading screen fills the window and shows the board's own header, paper and list. It also stays until the board is ready, instead of leaving a blank page in between.
- Panning and zooming the Screens and Components boards stays quick with many screens. A move now slides what is already drawn, where it used to draw every screen again. Screens turn sharp the moment a zoom stops.

## 2026-12-31

- Version 1.1.0 of the plugin, CLI and CI check, with the changes to them since 1.0.0. The CLI now installs the program behind the screen commands for macOS, Linux and Windows, on Intel and ARM.
- Components, Global styles and Brand read a repo's page, text and accent colours whatever it calls them (`color.bg`, `color.muted`), so cards no longer turn dark with labels you can't read. Text styles with names of their own are all listed.
- Components are drawn as the shape their parts make: rings, range bars, sheets, tabs, segments, rows, cards and fields, each scaled to fit its cell. A state that changes nothing in the contract says "same as default".
- React Native target: with `"target": "react-native"` in the manifest, `tokens.ts` holds numbers, hex colors and font names, and the code check reads plain numbers in styles. See [React Native](/docs/design-folder#react-native).
- `designhub check` takes folders.
- `design_propose` takes several changes at once and checks them together, so a new color can go into every theme and a contrast pair can come with its tokens.
- `null` in a proposal also removes a file's contrast pairs and a token's own fields, and a motion preset stays when its token is approved.
- One mistake is reported once, on the token or file that holds it, instead of on everything that refers to it.
- The type scale warning accepts scales whose steps widen as they grow, as most app and web scales do.

## 2026-12-29

- Lines between screens run in the gaps between them, so they no longer cross screens, titles or labels. Point at a screen, or hold it on a phone, to follow only its own links.
- A screen or component you move on the board stays where you put it, in that browser. Reset layout puts them all back.
- Light and Dark on Global styles and Brand now change every section, and start on the theme the app is in.
- Icons shown as Fill are drawn properly: closed shapes go solid with the detail cut out, and icons made only of lines get heavier lines.
- Anything you can press shows the pointer cursor.

## 2026-12-21

- The review app is a board. Screens and Components lay out on one zoomable canvas, ruled like paper, with a list to jump to any screen or component. Open one and its cases spread out in light and dark.
- Global styles and Brand are pages to scroll through, with brand guidelines: clear space, colour pairs, type and numbers, access and motion.
- Icons open in place with their sizes, the screens that use them and each colour role, as outline or as a suggested fill.

## 2026-12-15

- Screens and interactions: `design/screens/*.screen` describes every screen, state and interaction with approved tokens and components. See [Screens and interactions](/docs/screens).
- The review app has a Screens view with live renders and clickable prototypes, and screens join the review queue. Approving a variant picks it.
- `designhub gen` builds React, Expo or static HTML from approved screens, and `designhub drift` checks the code still matches.
- New agent skills for discovery questions, design research and UX/UI expertise, and review comments that agents act on.
- Screen commands run in a native binary, so agents read less: the sample app takes 16% of the tokens of coding it directly.
- Shared brand: keep a brand in its own repo and inherit it with `designhub brand add`. Local tokens and components override it. See [Share one brand across projects](/docs/brand).
- Teams: comment on screens and resolve comments in the review app. Comments are committed under your GitHub login with your review. See [Work as a team](/docs/teams).

## 2026-12-13

- New CLI on npm, `@bezdock/designhub`. `npx @bezdock/designhub init` sets up a repo in one step: the Claude Code plugin through the project's settings, or Cursor, Codex CLI and Gemini CLI with `--agent`, plus the CI check. It also runs `check`, `build`, `migrate` and the MCP server. See [CLI](/docs/cli).
- The self-hosting setup moved from `create-designhub` to `designhub host`.
- New guide: [Convert Tokens Studio and Style Dictionary tokens to DTCG](/docs/migrate-to-dtcg).
- Fixes: the first `designhub build` in a repo now passes `designhub check` right away, every command answers `--help`, the MCP server reports its real version, a hook warning no longer skips Claude Code's own permission prompt for the edit, and unknown pages return a 404.

## 2026-12-12

- The hosted review app moved to [/app](/app?demo). Old links redirect.
- Self-host with Docker (`ghcr.io/bezdock/designhub`), Vercel or Cloudflare Pages. See [Self-hosting](/docs/self-hosting).
- GitHub webhooks with signature checks and a retry queue, and a daily backup of the database to R2.
- Free tools: an [APCA contrast checker](/tools/contrast) and a [DTCG token checker](/tools/tokens) that converts older token formats.
- These docs, with a share card for every page.
- Kill switches, a health check at `/api/health`, structured logs, and privacy, terms and security pages.

## 2026-12-09

- Reviews are batched: queue Approve and Reject, then Submit review writes one commit on the PR branch, and the DesignHub GitHub App posts the **DesignHub review** check. Make it required so an agent can't approve its own work.
- Sessions use a sealed, HttpOnly cookie, and every page ships a strict content security policy.
- The CI check also scans the UI files a PR changes, keeps one comment on the PR, and lists every new ignore with its reason.
- `design_migrate` rewrites deprecated tokens and components. Monorepos list their systems in `designhub.json`. The review app shows each change's blast radius and can embed the PR's preview deployment.
- Setup for Cursor, Codex CLI and Gemini CLI.

## 2026-12-02

- Apache-2.0 license.
- The landing page shows the real Claude Code and review app UI.

## 2026-11-30

- First version: the `design/` format with W3C DTCG tokens, the MCP server, the review app, and the Claude Code plugin with its guard hooks and skills.
