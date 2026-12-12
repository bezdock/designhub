---
title: Self-hosting
description: Run your own DesignHub review app on Cloudflare Pages, with its own GitHub App, secrets, kill switches and health check.
---

The hosted review app at designhub.bezdock.com works for any repository. Run your own if your code can't pass through a third party, or if you want the app under your own domain. It's the same code, Apache-2.0.

## What you need

- A Cloudflare account (Pages, plus Workers KV and D1, all on the free plan)
- A fork of [bezdock/designhub](https://github.com/bezdock/designhub), or the repo itself
- Permission to create a GitHub App for your account or organization

## Create the Pages project

In Cloudflare, create a Pages project with the Git integration, pointing at the repository, with `main` as the production branch:

| Setting | Value |
| --- | --- |
| Root directory | `apps/review` |
| Framework preset | None |
| Build command | `cd ../.. && pnpm install --frozen-lockfile && pnpm build:review` |
| Output directory | `dist` |
| Environment variables | `NODE_VERSION=22`, `SKIP_DEPENDENCY_INSTALL=1` |

Edit `apps/review/wrangler.jsonc` to point at your own KV namespace (binding `FLAGS`) and D1 database (binding `DB`), or remove them. The app runs without both; the kill switches and the health check's storage probes need them.

## Create the GitHub App

1. Open `https://<your-deployment>/setup` and press **Create GitHub App**. It's pre-filled as a private app with these permissions:

   | Permission | Access | Used for |
   | --- | --- | --- |
   | Contents | Read and write | Reading `design/` and writing the review commit |
   | Pull requests | Read and write | Finding the PRs with items to review and reading their changes |
   | Checks | Read and write | Posting the **DesignHub review** check |
   | Metadata | Read | Required by GitHub |

2. GitHub sends you back to the setup page with the app's values. Add them to the Pages project under Settings, Variables and Secrets:

   | Name | Value |
   | --- | --- |
   | `GITHUB_CLIENT_ID` | From the setup page |
   | `GITHUB_CLIENT_SECRET` | From the setup page |
   | `GITHUB_APP_ID` | From the setup page |
   | `GITHUB_APP_PRIVATE_KEY` | From the setup page |
   | `SESSION_SECRET` | Any random string of 32 characters or more |

3. Redeploy. `/setup` closes once `GITHUB_CLIENT_ID` is set.
4. Install the app on the repositories that have `design/`, then sign in.

Point the CI check's `review-url` input at your deployment so the PR comment links there.

## How it keeps repositories safe

- Your GitHub token stays in an encrypted (AES-GCM), HttpOnly cookie. Page scripts never see it.
- The browser reads GitHub through a read-only proxy, and writes only through the review submit endpoint.
- Pages are served with a `script-src 'self'` content security policy.
- The **DesignHub review** check can only be posted by your app, so an agent with git access can't approve its own changes.

## Running it

| Tool | How |
| --- | --- |
| Health | `GET /api/health` returns the deployed version and commit and whether KV and D1 respond, with status 503 if one fails. Point an uptime monitor at it. |
| Logs | Every `/api/` request writes one JSON line with `requestId`, `route`, `httpStatus`, `durationMs` and `errorCode`. Browser crashes arrive with `errorCode: "client_error"`. Cookies, tokens, query strings and bodies are never logged. |
| Kill switches | Keys in the `FLAGS` KV namespace, picked up within a minute. Delete a key to turn it off. |

| Key | Effect |
| --- | --- |
| `GLOBAL_READ_ONLY=1` | Pauses every write to GitHub. Reading and browsing keep working |
| `MAINTENANCE_BANNER=<text>` | Shows the text at the top of every page |
| `DISABLE_NEW_SIGNUPS=1` | Pauses sign-in for anyone not already signed in |
| `DISABLE_WEBHOOK_INGEST=1` | Drops incoming webhooks |

## Staging

Every branch other than `main` deploys to the Pages preview environment, which has its own bindings in `wrangler.jsonc`. For a stable staging site, deploy a `staging` branch, give it a custom domain behind Cloudflare Access, create a second GitHub App through that domain's `/setup`, and add its five values to the preview environment.
