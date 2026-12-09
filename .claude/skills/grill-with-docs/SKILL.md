---
name: grill-with-docs
description: A relentless interview to sharpen a plan or design, which also creates docs (ADR's and glossary) as we go.
disable-model-invocation: true
---

<!-- Adapted for Pana tricks from mattpocock/skills `skills/engineering/grill-with-docs` @ 1fffdf0 (MIT). See ../CREDITS.md. -->

Call the Skill tool twice, for "grilling" and "domain-modeling".

## In this repo

This is the only way into the flow. Every trick build, every change to a trick and every bug fix that changes behaviour starts here (see the `build-trick` skill). The interview always leaves a paper trail.

- Before the first round, read `docs/agents/domain.md`, `GLOSSARY.md` and any ADRs in `docs/adr/`.
- For a trick, the design tree's trunk is the trick design checklist in `build-trick`: id and name, data, events, queries, chat, screen.
- Platform facts (the SDK, Backstage, the host, the validator) are facts, not decisions: look them up in `docs/`, and when the docs are silent use the `ask-pana` skill. Never put them to Juan as a question and never guess.
