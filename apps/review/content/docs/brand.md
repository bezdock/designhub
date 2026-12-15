---
title: Share one brand across projects
nav: Shared brand
description: Keep a brand in its own repo and have every product inherit it, with local overrides, through a pinned copy and normal pull requests. No server.
---

A brand is a normal DesignHub repo: its `design/` folder holds the brand's tokens, components, icons and `brand.md`, reviewed like any other. Each product repo inherits it and can override any part.

```sh
designhub brand add acme/brand
```

This copies what the brand's reviewers approved into `design/brand/` and records the commit in `design/brand.lock.json`. Commit both on a branch and open a pull request. The PR comment says which brand and how many tokens it brings in.

## Overrides

Inherited files are read-only. To differ from the brand in one product, define a token or component of the same name in your own `design/`. Your definition wins everywhere: generated CSS, screens, renders and checks. It goes through review in this repo like any other change.

```sh
designhub brand status
```

`status` prints the pinned commit, whether the brand has moved on, and every local override.

## Updating

```sh
designhub brand pull
```

`pull` copies the newest approved files of the pinned ref. The PR comment shows what changed, for example "Brand acme/brand updated 3f1c2aa to 9b20e41: 4 tokens changed", and the screens and contrast checks run against the new values before anyone merges.

## Rules

- Change the brand in its own repo. A hand edit to `design/brand/` fails `designhub check`, because the copy no longer matches the lock.
- Only approved items are inherited. Tokens still in review in the brand repo stay there.
- Assets come along: a screen can use `src=brand/assets/logo.svg`.
- Private brand repos need `GITHUB_TOKEN`, `GH_TOKEN` or a signed-in `gh` CLI. `--from <dir>` reads a local checkout instead, for monorepos or offline work.
