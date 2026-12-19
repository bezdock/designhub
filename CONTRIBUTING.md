# Contributing to DesignHub

Thanks for helping. DesignHub is Apache-2.0; by opening a pull request you agree that your contribution is licensed under the same terms (no separate CLA).

## Set up

```sh
pnpm install
pnpm test        # build + unit tests
pnpm e2e         # review app end-to-end tests (Playwright)
```

Node 22 and pnpm 10 are required. `pnpm --filter @designhub/review dev` runs the review app locally; `/app?demo` works without any GitHub setup. To run the review app with real sign-in, or the plugin and CLI from your clone, see [Run it locally](README.md#run-it-locally).

## Pull requests

- Keep each pull request to one change, with tests for new behaviour.
- CI must pass, including the check that generated files are committed (`git diff --exit-code` after `pnpm test`).
- Security issues go through [private vulnerability reporting](https://github.com/bezdock/designhub/security/advisories/new), never a public issue or pull request.

## Writing

Docs, site copy, comments and commit messages follow the same rules. `pnpm lint` checks the mechanical ones, and CI runs it on every pull request.

- No em dashes. Use a comma, colon, period or parentheses.
- Say what it does, with a number where there is one. No hype words (seamless, powerful, leverage, effortless, supercharge, and the rest of the list in `scripts/slop-check.mjs`). <!-- slop-ok -->
- No emoji in docs, no exclamation marks in body copy.
- The landing page shows only real DesignHub UI and real CLI output, never invented decorative UI.

## Code

- A comment says why, or what a reader cannot see from the code. Don't restate the line below it.
- No dead code, unused exports, unused dependencies or duplicated helpers. `knip` (part of `pnpm lint`) fails on the first three.
- Validate at the boundary (requests, files, user input) and trust typed values inside. No defensive checks for states the types rule out.
- Add an abstraction when the second caller needs it, not before.
