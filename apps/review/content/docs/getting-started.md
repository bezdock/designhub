---
title: Getting started
description: Install the DesignHub plugin in Claude Code, let it propose a design system for your project, and approve it in the review app.
---

This takes about ten minutes for an existing React project. You need Claude Code, a GitHub repository and permission to change its branch protection.

## 1. Install the plugin

In Claude Code, run:

```sh
/plugin marketplace add bezdock/designhub
/plugin install designhub@designhub
```

The plugin bundles the MCP server, the hooks and the skills. There is nothing to install with npm.

To set this up for the whole team instead, run `npx @bezdock/designhub init` in the repo and commit what it writes. It adds the plugin to the project's Claude Code settings, so everyone who opens the repo is offered it, and writes the CI check from step 6.

Using Cursor, Codex CLI or Gemini CLI instead? See [other agents](/docs/agents#other-agents).

## 2. Let Claude propose a design system

Ask Claude for any UI work in a project that has no `design/` folder yet. The `designhub-bootstrap` skill takes over first. It asks a few questions about your brand, reads the colors, type and spacing already in your CSS, and proposes:

- tokens for color, type, spacing, radius and motion, with light and dark themes
- contracts for the components it finds
- your icons, cleaned up to the [icon rules](/docs/design-folder#icons)

Everything it writes starts as `in_review`. Nothing is approved until you approve it.

## 3. Open a pull request

Agents commit `design/` changes on a branch and open a PR like any other change. The PR includes the generated files (`design/generated/tokens.css`, the Tailwind theme, `tokens.ts` and `DESIGN.md`), so your app can use the tokens straight away.

Add this line to `.gitattributes` to fold the generated files in GitHub's diff view:

```text
design/generated/** linguist-generated
```

## 4. Review it

Open the [review app](/app?signin) and sign in with GitHub. The first time, press **Add a repo**: GitHub opens in a new tab, where you choose the repositories DesignHub can read. Save there and come back, and the repository is in the list with every item waiting for review, even while `design/` is only on the pull request. To add another one later, open the menu under the repository's name. [Reviewing changes](/docs/reviewing) covers the app in detail. Queue Approve or Reject on each one, then press **Submit review**. DesignHub writes one commit on the PR branch with your decisions and posts the **DesignHub review** check.

Merge the PR on GitHub as usual.

## 5. Require the review

In your repository's Settings, under Branches, make **DesignHub review** a required check on your default branch. Only the DesignHub GitHub App can post that check, so an agent can't approve its own work, even if it has your git credentials.

## 6. Add the CI check

Create `.github/workflows/design.yml`:

```yaml
on: pull_request
permissions:
  contents: read
  pull-requests: write
jobs:
  design:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: bezdock/designhub/check@v1
```

On every PR it validates `design/`, checks the UI files the PR changes, and keeps one comment on the PR listing what's waiting for review. See [CI check](/docs/ci) for the options.

## What happens next

From now on, Claude reads your design system before it writes UI. When it needs a color that doesn't exist, it proposes one instead of hardcoding it, and that proposal shows up in your review inbox. [What agents can and can't do](/docs/agents) lists the rules it works under.
