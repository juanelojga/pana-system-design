---
name: build-trick
description: Build a complete Pana trick (Svelte GUI + Python backend) from a description, end to end, in this repo, through the standard flow (grill-with-docs → spec → tickets → implement → PR → retro). Use when Juan asks to "make a trick", "build a trick that…", "new trick", "change <trick>", "add a query/event to <trick>", or "crea un trick".
---

# Build a trick

This is the entry point for all trick work: a new trick, a change to one, or a bug fix that changes behaviour. It routes through the flow below. The technical steps live in [REFERENCE.md](REFERENCE.md); the human guide is [docs/build-a-trick.md](../../../docs/build-a-trick.md). Keep the task list current.

## 1. Grill with `grill-with-docs`, always first

Call the Skill tool with "grill-with-docs", and never skip this step: the interview is how the design gets agreed, and it leaves `GLOSSARY.md` and ADRs behind.

For an existing trick, read its `manifest.json` and `SKILL.md` first. The design tree's trunk is this checklist; resolve every item before the frontier is empty, proposing defaults so Juan only has to confirm:

- **Id and name**: `com.juanelojga.<thing>` and a short display name.
- **Data**: the tables and their columns.
- **Events**: what changes data, with the fields and their types (`string`, `integer`, `number`, `boolean`).
- **Queries**: what reads data, with their params. Always keep `overview`, a cheap row count used as a smoke test.
- **Chat**: what the person will say to Pana for each event and query. This becomes `SKILL.md`.
- **Screen**: what it shows, which handlers it calls, and which design components fit. Read `docs/README.md` and the matching `docs/components/<id>.md` pages, or the `vendor/pana-design-system/design/DESIGN.md` picker.

Platform facts are looked up (`docs/`, then `ask-pana`), never asked of Juan and never guessed.

## 2. Size it

Propose one, and let Juan decide:

- **One session**: up to about three handlers and one screen, or a small change. Call the Skill tool with "implement" right here, in the same context.
- **Multi-session**: anything bigger. In this same context window, without compacting:
  1. `/to-spec`: the trick-shaped spec, published as a GitHub issue.
  2. `/to-tickets`: scaffold, one ticket per handler, preview; published as sub-issues with blocking edges.
  3. Then, per ticket, in a fresh context (`/clear` between tickets): `/implement #<ticket>`, frontier first.

Either way, `implement` drives `tdd`, runs the `trick:*` checks, commits on a feature branch and closes out with `trick-review`.

## 3. Ship

1. Open the PR against `release/next`; the `pr` skill shapes the body. Push and open it only when Juan asks.
2. Tell Juan about the channels (REFERENCE.md §Ship): the branch installs on Preview as `<id>.beta`, a merge reaches Development.
3. Once it is installed, offer to ask Pana to use the trick from chat with the `ask-pana` skill (with Juan's OK). It is the only test of `SKILL.md`.

## 4. Retro

Offer `/retro` in this session, before clearing, especially when the build went sideways. Its findings land as `trick:check` rules, `CLAUDE.md` rules, docs or glossary terms.

## Context hygiene

Keep the grill, the spec and the tickets in one unbroken context window, so they build on the same thinking. Each `implement` of a ticket starts fresh, from the ticket and its spec. If the window gets long before `to-tickets`, `/compact` at a phase boundary rather than pushing on.

## Rules

- Never hand-edit handler names across files: use `trick:add` or `trick:remove`, then `trick:check`.
- Never skip `--strict`: a leftover `TODO(trick:add)` means something unfinished would ship.
- When a platform fact is missing (the SDK, Backstage, validator limits), use the `ask-pana` skill. Never invent one.
