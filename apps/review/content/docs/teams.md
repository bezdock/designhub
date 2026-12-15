---
title: Work as a team
nav: Teams
description: Review, comment and approve as a team through GitHub. Repo access decides who reviews, and each decision is a commit under the reviewer's name.
---

DesignHub has no accounts of its own. Your team is whoever has access to the repo on GitHub, and every design decision is a commit in that repo.

## Who can do what

| GitHub access | In the review app |
| --- | --- |
| Read | See every design, screen, prototype and comment |
| Write | Approve, reject, comment and resolve comments on pull requests |

Each person signs in with their own GitHub account. Approvals, rejections and comments are committed under their login, and the **DesignHub review** check records who reviewed what.

## Comments

Open a screen in the review app, write a comment on the screen or on one node (`ledger#balance`), and submit it with your review. It becomes a file in `design/comments/` with your login. Agents read open comments, change the design, and mark them addressed with the commit that fixed them. Anyone with write access can then resolve them.

## Required reviewers

- Add `design/` to `CODEOWNERS` so the right people are asked to review design pull requests.
- In branch protection, require the **DesignHub review** check and at least one approving review. A pull request then cannot merge until its design changes are reviewed in DesignHub and the PR is approved on GitHub.
- To require several designers, set the number of required approvals in branch protection. DesignHub keeps one check per pull request.

## Several products

Keep the shared brand in its own repo and let each product [inherit it](/docs/brand). Product teams review their own overrides; the brand team reviews the brand.
