# pana-system-design

Documentation and a live showcase of the **Pana Design System**, the UI kit for building Pana tricks.

- **[Build a trick, start to finish](docs/build-a-trick.md)**: the one path from an empty folder to a trick on your Pana, UI and backend. `npm run new-trick` scaffolds it, `npm run trick:add` adds each event, query and design component in every file that names it, and `npm run trick:check` fails when they drift.
- **[docs/](docs/README.md)**: one page per component (56), with light and dark screenshots, files and dependencies, the full spec and the markup of every example. Also [tokens](docs/tokens.md), the 3 [templates](docs/README.md#templates), a **[getting-started guide for building a trick](docs/getting-started.md)**, a **[guide to trick GUIs](docs/frontend.md)** (SDK, refresh, navigation, iframe limits, security), a **[guide to trick backends](docs/backend.md)** (handlers, manifest, languages including Rust) and a **[guide to testing a trick](docs/testing.md)** (validation, handlers, logs, dev loop, Backstage test builds, unit, integration and end-to-end tests), with a tested example in [`examples/`](examples/com.example.notes).
- **[A Svelte 5 + Vite + TypeScript trick template](docs/svelte.md)**: `npm run new-trick -- com.you.mytrick "My trick"` scaffolds a complete trick from [`templates/svelte-trick/`](templates/svelte-trick/); `npm run trick:build` compiles its `ui/` into plain JS in `gui/`, the folder Pana serves. Built example: [`examples/com.example.svelte-notes/`](examples/com.example.svelte-notes/).
- **[com.juanelojga.design-showcase/](com.juanelojga.design-showcase/)**: a GUI-only trick that renders every component live next to its markup, with a Copy button, its spec, all tokens and the templates. Light and dark, phone and desktop.

The source is pinned as a git submodule: [`vendor/pana-design-system`](https://github.com/ultr4nerd/pana-design-system) at **v0.1.0**. Everything else is generated from it.

## Setup

```bash
git clone --recurse-submodules git@github.com:juanelojga/pana-system-design.git
cd pana-system-design
npm install
npx playwright install chromium
```

## Branches

- `release/next` is the development branch and the default branch: open every pull request against it.
- `main` is production. It changes only through a release pull request from `release/next` to `main`, when a round of development is done.

## Regenerate

```bash
npm run all
```

This runs three steps:

| Script | What it does |
| --- | --- |
| `npm run shots` | Renders every gallery page in light and dark with Playwright. Writes `docs/screenshots/` and `data/catalog.json` (each example's markup, plus every token's computed value). Pass ids to redo only some screenshots: `npm run shots -- button dialog`. |
| `npm run docs` | Writes `docs/components/`, `docs/templates/`, `docs/tokens.md` and `docs/README.md`. `docs/getting-started.md` is written by hand. |
| `npm run trick` | Copies the design system into the trick's `gui/design/`, because Backstage does not follow submodules, and writes `gui/catalog.json`. |

## Update to a new design system version

```bash
git -C vendor/pana-design-system fetch --tags
git -C vendor/pana-design-system checkout vX.Y.Z
npm run all
```

Commit the result in a PR against `release/next`. The merge bumps `version` in `com.juanelojga.design-showcase/manifest.json` for you.

## Preview the trick locally

```bash
python3 -m http.server 8765 --directory com.juanelojga.design-showcase/gui
```

Open http://localhost:8765/?theme=dark.
