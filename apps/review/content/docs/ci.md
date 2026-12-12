---
title: CI check
description: Set up the DesignHub GitHub Action that validates design/, checks the UI code each pull request changes, and keeps one summary comment on the PR.
---

The CI check is the backstop for everything the plugin enforces. It runs on every pull request and fails when:

- a file in `design/` doesn't validate: bad tokens, broken aliases, contrast below the minimum, a contract or icon that breaks the rules
- `manifest.json` or `design/generated/` is out of date
- an item was set to `approved` or `deprecated` anywhere other than the review app, or an approved item changed without a review
- the UI files the PR changes use raw values, unknown tokens, or draft or deprecated items without an [ignore with a reason](/docs/agents#allowing-an-exception)

## Setup

```yaml
# .github/workflows/design.yml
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

`fetch-depth: 0` gives the check the history it needs to compare against the PR's base. `pull-requests: write` is only for the comment.

## Inputs

| Input | Default | What it does |
| --- | --- | --- |
| `root` | `.` | The folder that holds `design/` |
| `base` | The PR's base commit | The ref to compare against for changed files and approvals |
| `comment` | `true` | Keep one DesignHub comment on the PR. Set `false` to skip it |
| `review-url` | `https://designhub.bezdock.com` | Where your review app runs, for the comment's link. Change it if you [self-host](/docs/self-hosting) |

In a monorepo with a `designhub.json`, one run checks every system it lists.

## The PR comment

The check keeps a single comment on the PR and edits it on each push. It shows:

- what's waiting for review, with a link to open the PR in the review app
- blocking problems, also shown as annotations on the changed lines
- warnings, such as contrast pairs close to their minimum
- every new `designhub-ignore` the PR adds
- for each pending item, how many UI files use it

## The review check

**DesignHub review** is a separate check that only the DesignHub GitHub App can post, when someone submits a review in the review app. Make it required in your branch protection so design changes can't merge unreviewed. The CI check above can be required too; it doesn't need the app.
