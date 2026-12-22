---
title: Run DesignHub locally
nav: Run it locally
description: Run the review app, the Claude Code plugin and the CLI from a clone of the DesignHub repo, to test a change before you commit it.
---

This page is for changing DesignHub itself. Everything below runs from a clone of [bezdock/designhub](https://github.com/bezdock/designhub), with nothing published. To use DesignHub in your own project, start with [Getting started](/docs/getting-started) instead.

You need Node 22 and pnpm 10.

## Set up the clone

```sh
pnpm install
pnpm build
```

## Review app with demo data

No GitHub setup. Sign-in and the `/api/` routes are not served by the dev server.

```sh
pnpm --filter @designhub/review dev
```

Open http://localhost:4317/app?demo. Changes to `apps/review/src` reload in place.

## Review app with real sign-in

This is the same server the Docker image runs.

```sh
cp .env.example .env
pnpm --filter @designhub/review build:node
cd apps/review
PORT=8787 DESIGNHUB_URL=http://localhost:8787 \
  SESSION_SECRET="$(openssl rand -base64 48)" \
  node --env-file=../../.env dist-node/server.mjs
```

Open http://localhost:8787/setup and create a test GitHub App. Add the `GITHUB_*` values it shows to `.env`, then restart the server. Until `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` are set, the server runs with sign-in off, and the demo and `/api/health` still work. The webhook secret can stay empty: GitHub can't reach localhost. See [Self-hosting](/docs/self-hosting) for every setting.

## Plugin in Claude Code

In any test repo, start Claude Code with your local build of the plugin instead of the published one:

```sh
claude --plugin-dir /path/to/designhub/plugin
```

Run `pnpm build` again after each change, then start a new Claude Code session.

## CLI

Run the local build against any repo with `design/`. `fixtures/sample` in the clone is a ready-made one.

```sh
node packages/cli/dist/designhub.mjs check fixtures/sample
```

Every command in [the CLI page](/docs/cli) works the same way.

## Before you commit

```sh
pnpm lint
pnpm test
pnpm e2e
```

`pnpm lint` checks the writing rules and unused code, `pnpm test` builds everything and runs the unit tests, and `pnpm e2e` runs the browser tests on the review app. Run `pnpm e2e` when you changed `apps/review`. CI runs all three on every pull request.
