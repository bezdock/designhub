---
name: designhub-discovery
description: Kickoff before designing branding, a design system or screens in a DesignHub repo. Asks the human multiple-choice questions, researches current work in the category, and writes design/brief.md and design/research.md for review. Use when brief.md is missing or a request conflicts with it.
---

# Discovery: ask, research, then design

Design like an expert designer at a kickoff. Spend what it takes here; budgets never cap discovery or critique.

## 1. Read what is already decided

`designhub ctx`, then `designhub questions --all`. Read `design/brief.md`, `design/brand.md`, `design/research.md` if they exist. Never ask what they already answer. Re-ask only when the new request conflicts with them, and say which line it conflicts with.

## 2. Ask (multiple choice only)

Use Claude Code's question prompt when the human is present; otherwise file each question with `designhub ask <topic> "<question>" --option "..." --option "..." --recommended <n>` so it shows in the review app. Every question has 2 to 4 options, one recommended (say why in a few words), and an "other" escape. Ask at most 4 at a time, most decisive first.

Topics, in order, skipping any already answered:

| Topic | What to settle |
| --- | --- |
| Users | who, context of use (one hand on a phone, at a desk), expertise, accessibility needs |
| Goals | the jobs, the one task that must be effortless, how success is measured |
| Platforms | web, iOS, Android; which first; native or cross-platform; stack |
| Style direction | see the menu below |
| Density | airy marketing rhythm, balanced, or dense pro tool |
| Imagery | product UI only, photography, illustration, abstract texture, none |
| Motion | still, subtle (state changes only), expressive (entrances, marquee, scroll) |
| Type personality | neutral grotesk, editorial serif display, humanist, mono accents |
| Color | temperature, one accent or several, light-first or dark-first |
| Constraints | existing components, deadlines, compliance, languages |

Style direction menu (recommend from the category and users, never by habit):

- Editorial modern: large display type with tight tracking, real product UI layered over imagery, pill calls to action, generous section rhythm. Default for consumer and prosumer landing pages.
- Calm utility: quiet neutrals, one accent, dense tables and lists, motion only for state. Default for tools used all day.
- Playful: rounded shapes, saturated accent, illustration, springy motion. Consumer social, kids, games.
- Technical precise: mono accents, hairline borders, dark-first, grid visible. Developer tools.
- Luxury minimal: serif display, wide margins, photography, slow fades. Premium retail, hospitality.

Every answer stays adjustable later: comments, variants and new requests change any of it. Say so once when you ask.

## 3. Research current work (worldwide)

Before any screen, study how products in this category solve the same jobs today. Follow `designhub-expert/references/research.md`: at least 8 products from at least 3 regions, current versions (check dates), their patterns for the brief's key tasks, and what users praise or complain about. Write findings with `designhub put research.md` (it refuses a file without source links). Learn patterns; never copy layouts, copy text, illustrations or brand assets.

## 4. Write the brief

`designhub put brief.md` with Users (u1..), Goals (g1..), Platforms, Style (the chosen direction plus density, imagery, motion, type, color answers), Constraints. Each screen later names the goal it serves. The brief is `in_review` until the human approves it.

## 5. Then UX before UI

Journeys (`designhub put journeys/<flow>.md`), information architecture (`designhub put ia.json`), wireframe screens (`fidelity=wire`), then final screens. Each stage is reviewed before the next. Use `designhub-expert` for every stage.
