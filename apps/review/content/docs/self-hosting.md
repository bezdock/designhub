---
title: Self-hosting
description: Run your own DesignHub review app on Cloudflare Pages, Vercel, or with Docker on any host, with its own GitHub App, secrets, kill switches and health check.
---

The hosted review app at designhub.bezdock.com works for any repository. Run your own if your code can't pass through a third party, or if you want the app under your own domain. It's the same code, Apache-2.0.

There are three ways to run it. All serve the same pages and API and use the same GitHub App and secrets.

| | Cloudflare Pages | Vercel | Docker, or Node on any host |
| --- | --- | --- | --- |
| Good for | A free, global deploy that updates on every push | A deploy that updates on every push, if your team already uses Vercel | Your own servers, a private network, or another cloud |
| Kill switches | Keys in a Workers KV namespace, live within a minute | Environment variables, applied on redeploy | Environment variables, applied on restart |
| Webhook retries | With a queue, see below | None | None |
| Needs | A Cloudflare account | A Vercel account | Docker, or Node 22 or later, and HTTPS in front |

You need permission to create a GitHub App for your account or organization. Docker needs no copy of the code: the setup command below uses the published image. Cloudflare Pages and Vercel build from a fork of [bezdock/designhub](https://github.com/bezdock/designhub).

A self-hosted install serves only the review app. With `DESIGNHUB_MODE=app`, which the Docker image and the Vercel deploy set for you, the home page opens the sign-in screen, and the landing page, legal pages, free tools and sitemap aren't served. Nothing on it is indexed by search engines. Docs stay available at `/docs`. The app itself lives at `/`, and links to `/app` go there too. With the full website (`DESIGNHUB_MODE` empty or `site`), the landing page is at `/` and the app moves to `/app`, as on designhub.bezdock.com; old links such as `/?demo` and `/?repo=…&pr=…` redirect to it.

## Quick start with Docker

On the machine that will run it, with Docker and Node 22 or later:

```sh
npx @bezdock/designhub host
```

It asks for the address people will open, then opens a page that creates a private GitHub App through GitHub's own app-creation screen. It generates the session secret, writes `.env` and `compose.yaml` into a `designhub` folder, starts the container and tells you where to install the app. Run it with `--help` for the options, such as `--org` for an organization's app or `--no-start` to only write the files.

If your browser is on another machine, open the page it prints through an SSH tunnel, or paste the address GitHub sends you to after creating the app.

To update later, run `docker compose pull && docker compose up -d` in that folder.

## Deploy on Cloudflare Pages

In Cloudflare, create a Pages project with the Git integration, pointing at the repository, with `main` as the production branch:

| Setting | Value |
| --- | --- |
| Root directory | `apps/review` |
| Framework preset | None |
| Build command | `cd ../.. && pnpm install --frozen-lockfile && pnpm build:review` |
| Output directory | `dist` |
| Environment variables | `NODE_VERSION=22`, `SKIP_DEPENDENCY_INSTALL=1` |

Edit `apps/review/wrangler.jsonc` to point at your own KV namespace (binding `FLAGS`) and D1 database (binding `DB`), or remove them. The app runs without both; the kill switches and the health check's storage probes need them.

Add the secrets under Settings, Variables and Secrets, choosing **Production** and the **Secret** type. Save each one as a Secret, not plain text, since `wrangler.jsonc` manages the plain variables.

For an app-only install, add `"DESIGNHUB_MODE": "app"` and `"DESIGNHUB_URL"` with your address to a `"vars"` block in `wrangler.jsonc`.

## Deploy on Vercel

Fork [bezdock/designhub](https://github.com/bezdock/designhub), then in Vercel add a new project and import your fork.

| Setting | Value |
| --- | --- |
| Root directory | The repository root (leave it empty) |
| Framework preset | Other |
| Build and install commands | Leave them empty: `vercel.json` sets them |
| Node.js version | 22.x |

The build turns the site into one Vercel Function that serves every page and API route, the same way the Docker image does, and puts the hashed files under `/assets/` on Vercel's CDN. Every push to `main` deploys to production and every other branch gets a preview.

1. Add `DESIGNHUB_URL` with your address, such as `https://review.example.com`, under Settings, Environment Variables, for Production. Deploy.
2. Open `/setup` on that address to create the GitHub App, as described below.
3. Add the values it shows as environment variables for Production, marking each secret as **Sensitive**, then redeploy. Vercel reads environment variables only when a deployment starts, so redeploy after every change, kill switches included.

The deploy serves only the review app. Set `DESIGNHUB_MODE=site` to serve the landing page and free tools as well. Vercel's Hobby plan is for personal, non-commercial use, so a company running DesignHub for its own work needs a paid plan.

## Run with Docker yourself

The image is published as `ghcr.io/bezdock/designhub`, tagged with each release and `latest`. To build it from source instead, use the `Dockerfile` at the repository root: Node, the built site and one bundled server file.

```sh
docker build -t designhub --build-arg GITHUB_SHA=$(git rev-parse HEAD) .
docker run -d -p 8787:8787 --env-file .env --restart unless-stopped designhub
```

Or, with `compose.yaml` from the repository root:

```sh
cp .env.example .env    # then fill it in
docker compose up -d
```

Without Docker, build and start it with Node 22 or later:

```sh
pnpm install --frozen-lockfile
pnpm build:review && pnpm --filter @designhub/review build:node
PORT=8787 node apps/review/dist-node/server.mjs
```

Put it behind a reverse proxy that serves HTTPS (Caddy, nginx, a load balancer), and set `DESIGNHUB_URL` to the public address. Browsers only keep the sign-in cookie over HTTPS, except on `localhost`.

| Variable | Value |
| --- | --- |
| `DESIGNHUB_URL` | The public address, such as `https://review.example.com`. Sign-in, the GitHub App and the check's links use it |
| `DESIGNHUB_MODE` | `app` serves only the review app, with no landing or public website pages. The image sets it; set it empty for the full website |
| `PORT` | The port to listen on. Default `8787` |
| `GLOBAL_READ_ONLY`, `MAINTENANCE_BANNER`, `DISABLE_NEW_SIGNUPS`, `DISABLE_WEBHOOK_INGEST` | The [kill switches](#running-it), read at start |

The server reads only these variables and the secrets below; nothing else in its environment reaches the app. On start it logs one line saying whether sign-in is ready and which secrets are missing.

## Create the GitHub App

1. Open `https://<your-deployment>/setup` and press **Create GitHub App**. It's pre-filled as a private app with these permissions:

   | Permission | Access | Used for |
   | --- | --- | --- |
   | Contents | Read and write | Reading `design/` and writing the review commit |
   | Pull requests | Read and write | Finding the PRs with items to review and reading their changes |
   | Checks | Read and write | Posting the **DesignHub review** check |
   | Metadata | Read | Required by GitHub |

2. GitHub sends you back to the setup page with the app's values. Add them as secrets on Cloudflare, as Sensitive environment variables on Vercel, or to `.env` for Docker:

   | Name | Value |
   | --- | --- |
   | `GITHUB_CLIENT_ID` | From the setup page |
   | `GITHUB_CLIENT_SECRET` | From the setup page |
   | `GITHUB_APP_ID` | From the setup page |
   | `GITHUB_APP_PRIVATE_KEY` | From the setup page |
   | `SESSION_SECRET` | Any random string of 32 characters or more, such as the output of `openssl rand -base64 48` |
   | `GITHUB_WEBHOOK_SECRET` | From the setup page. Not shown for a `localhost` install, because GitHub can't send webhooks there |

3. Redeploy on Cloudflare, or restart the container. `/setup` closes once `GITHUB_CLIENT_ID` is set.
4. Install the app on the repositories that have `design/`, then sign in.

**Add a repo** in the review app opens the app's own page on GitHub, where people choose repositories. GitHub then sends them back to the list. An app made before that was added doesn't: to turn it on, open the app's settings on GitHub, set the Setup URL to `https://<your-deployment>/start` (`/app/start` on an install that also serves the website) and tick **Redirect on update**.

Point the CI check's `review-url` input at your deployment so the PR comment links there.

## Webhooks

The app sends `push`, `pull_request` and installation events to `/api/webhooks/github`. DesignHub uses them to keep track of where the app is installed and which pushes changed `design/`.

- Each delivery's `X-Hub-Signature-256` is checked against `GITHUB_WEBHOOK_SECRET`. Anything unsigned or wrongly signed gets 401.
- Each `X-GitHub-Delivery` is accepted once, so redeliveries are dropped.
- GitHub gets `202` straight away. The event is processed after the response.
- Only the fields DesignHub needs are kept: never commit messages, author emails or file contents.

An app made before webhooks were added has its webhook switched off. To turn it on, open the app's settings on GitHub, tick **Active** under Webhook, set the URL to `https://<your-deployment>/api/webhooks/github`, set a secret, and subscribe to **Push** and **Pull request** events. Then add the same secret as `GITHUB_WEBHOOK_SECRET`.

### Queue and retries on Cloudflare

Without a queue, a failed event is logged and not retried. With one, a failed event is retried 3 times with growing delays (10, 20, 40 seconds), then kept in a dead-letter queue and in D1 for replay. Queues are included in the Workers free plan (10,000 operations a day, about 3,000 events).

1. Add the repository secrets `CLOUDFLARE_API_TOKEN` (with Workers Scripts, Queues, D1 and Workers R2 Storage edit access) and `CLOUDFLARE_ACCOUNT_ID`. The `webhooks` workflow then creates the two queues and the backup bucket, applies the D1 migrations and deploys the consumer Worker in `apps/webhooks`. Run it once by hand from the Actions tab.
2. Add the producer binding to `apps/review/wrangler.jsonc` as its comment shows, and deploy.

`/api/health` shows `"queue": "ok"` once the binding is live. The consumer logs every event, samples 1 in 100 for traces, logs `errorCode: "webhook_dead_letter"` for an event that failed every retry, and deletes delivery records older than 30 days. The review app logs `errorCode: "github_rate_limit_low"` when a user's GitHub API budget falls below 15%. Alert on both.

### Database backups on Cloudflare

Every day at 03:00 UTC the consumer Worker saves the whole D1 database to the R2 bucket `designhub-backups` as `d1/designhub-YYYY-MM-DD.sql.gz`, and keeps the last 30. R2 must be turned on for your Cloudflare account; at this size it stays inside the free tier. A failed backup logs `errorCode: "backup_failed"`, so alert on it. To run without R2, remove `r2_buckets` from `apps/webhooks/wrangler.jsonc`.

D1's own Time Travel can also roll the database back to any minute in the last 30 days on the Workers Paid plan, or 7 days on Free (`npx wrangler d1 time-travel restore designhub --timestamp <time>`). Use the R2 copies when the database itself is gone, or to load a day into a new database:

```sh
npx wrangler r2 object get designhub-backups/d1/designhub-2026-12-12.sql.gz --remote --file backup.sql.gz
gunzip backup.sql.gz
npx wrangler d1 create designhub-restored
npx wrangler d1 execute designhub-restored --remote --file backup.sql
```

Then point the `database_id` in both `wrangler.jsonc` files at the new database and deploy.

## How it keeps repositories safe

- Your GitHub token stays in an encrypted (AES-GCM), HttpOnly cookie. Page scripts never see it.
- The browser reads GitHub through a read-only proxy, and writes only through the review submit endpoint.
- Pages are served with a `script-src 'self'` content security policy.
- The **DesignHub review** check can only be posted by your app, so an agent with git access can't approve its own changes.

## Running it

| Tool | How |
| --- | --- |
| Health | `GET /api/health` returns the deployed version and commit, whether KV and D1 respond and whether the webhook queue is bound, with status 503 if one fails. Point an uptime monitor at it. The Docker image also uses it as its health check. |
| Logs | Every `/api/` request writes one JSON line with `requestId`, `route`, `httpStatus`, `durationMs` and `errorCode`. Browser crashes arrive with `errorCode: "client_error"`. Cookies, tokens, query strings and bodies are never logged. |
| Kill switches | On Cloudflare, keys in the `FLAGS` KV namespace, picked up within a minute. With Docker or Vercel, environment variables of the same names, applied on restart or redeploy. Delete a key or variable to turn it off. |

| Key | Effect |
| --- | --- |
| `GLOBAL_READ_ONLY=1` | Pauses every write to GitHub. Reading and browsing keep working |
| `MAINTENANCE_BANNER=<text>` | Shows the text at the top of every page |
| `DISABLE_NEW_SIGNUPS=1` | Pauses sign-in for anyone not already signed in |
| `DISABLE_WEBHOOK_INGEST=1` | Drops incoming webhooks |

## Staging

On Cloudflare, every branch other than `main` deploys to the Pages preview environment, which has its own bindings in `wrangler.jsonc`. For a stable staging site, deploy a `staging` branch, give it a custom domain behind Cloudflare Access, create a second GitHub App through that domain's `/setup`, and add its values to the preview environment. With Docker, run a second container with its own `DESIGNHUB_URL`, GitHub App and `.env`.
