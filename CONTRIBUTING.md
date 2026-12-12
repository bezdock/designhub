# Contributing to DesignHub

Thanks for helping. DesignHub is Apache-2.0; by opening a pull request you agree that your contribution is licensed under the same terms (no separate CLA).

## Set up

```sh
pnpm install
pnpm test        # build + unit tests
pnpm e2e         # review app end-to-end tests (Playwright)
```

Node 22 and pnpm 10 are required. `pnpm --filter @designhub/review dev` runs the review app locally; `/app?demo` works without any GitHub setup.

## Pull requests

- Keep each pull request to one change, with tests for new behaviour.
- CI must pass, including the check that generated files are committed (`git diff --exit-code` after `pnpm test`).
- Security issues go through [private vulnerability reporting](https://github.com/bezdock/designhub/security/advisories/new), never a public issue or pull request.
