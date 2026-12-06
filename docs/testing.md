# Testing a trick while you build it

[Building a trick backend](backend.md) and [Building a trick GUI](frontend.md) cover what a trick is made of. This page covers how to **check it works** at each step: validation, handlers, the GUI, the install and update loop, and the mistakes that break tricks most often.

**Sources.** Pana's reading of the trick validator, the installer, the trick gateway, Backstage's `SKILL.md`, the platform's test suites and real installed tricks (asked on staging, Dec 5 2026). Each claim carries a tag:

| Tag | Meaning |
| --- | --- |
| **CODE** | Read in source on the Pana host (file and function named where useful) |
| **DOC** | Written in a trick's `SKILL.md` (Trick Builder, Backstage) or the design system docs |
| **INF** | Inferred from the code; not confirmed by running it |
| **NONE** | Looked for and not found |

**Where commands run.** `localhost:8443`, `~/tricks`, `journalctl` and the like are on **your Pana's host**, not your laptop. Ask Pana to run them in chat, or use the commands as a recipe for what to ask for. The handler commands in [§3](#3-test-handlers-by-hand) also work on your own machine.

## Contents

1. [The test ladder](#1-the-test-ladder)
2. [Validation](#2-validation)
3. [Test handlers by hand](#3-test-handlers-by-hand)
4. [Test handlers through the server](#4-test-handlers-through-the-server)
5. [Logs](#5-logs)
6. [Test the GUI](#6-test-the-gui)
7. [The dev loop: edit, reinstall, update](#7-the-dev-loop-edit-reinstall-update)
8. [Test builds with Backstage](#8-test-builds-with-backstage)
9. [Harnesses and fixtures](#9-harnesses-and-fixtures)
10. [Common mistakes](#10-common-mistakes)
11. [Pre-install checklist](#11-pre-install-checklist)
12. [Open questions](#open-questions)

## 1. The test ladder

Work up from the cheapest check. Each rung catches what the one below cannot.

| Rung | Where | Catches |
| --- | --- | --- |
| 1. Run a handler with env vars set by hand | Your machine or the host | Logic errors, bad JSON on stdout, payload decoding |
| 2. GUI against a mock SDK | Your machine (`python3 -m http.server`) | Layout, states, themes, widths |
| 3. `validate_trick` | Host | Missing manifest fields, non-executable scripts, undeclared deep-link params, credential access |
| 4. Call the real endpoints with `curl` | Host | Schema validation, the JSON check, timeouts, HTTP status codes |
| 5. The real GUI at `localhost:8443/tricks/<id>/` | Host (Pana's browser) | SDK loading, token, refresh on events |
| 6. A side-by-side `.beta` install from Backstage | Your Pana | `install.sh`, updates, real data kept apart |
| 7. Ask Pana to use it from chat | Your Pana | Whether `SKILL.md` explains events and queries well enough for the agent |

## 2. Validation

There are **two** validators. They check different things, so pass both.

### `validate_trick` (Trick Builder)

`com.turbo.trick-builder/scripts/query_validate_trick.sh`. Every failed check is an **error**; there are no warnings. It always exits 0 and prints `{"ok": bool, "errors": [...]}`. [CODE]

1. It looks for the trick in `$MANO_USER_DIR/tricks` (default `~/tricks`), then `/opt/mano/tricks`; otherwise "trick not found".
2. `manifest.json` parses as JSON. If it does not, the manifest checks below are skipped.
3. `id`, `name` and `version` are present.
4. Every `events.*.handler` and `queries.*.handler` exists and is **executable**.
5. Deep links (`check_links.py`): in `gui/**/*.html` and `*.js` (except `design/`), every `trickParams.x`, `trickParams['x']` and `URLSearchParams(location.search).get('x')` must be declared under `links`. `theme` and `token` are exempt. Other ways of reading params are not seen, so it can miss an error but never raises a false one.
6. `SKILL.md` exists.
7. `install.sh` and `uninstall.sh` exist and are executable.
8. Credential guard: no non-`.md` file mentions `.credentials.json` or a Claude/Anthropic OAuth token endpoint.

**Not checked** [CODE]: schema types, that handlers print valid JSON, that the GUI loads, the icon, that `install.sh` runs, and that the manifest `id` matches the folder name.

Run it:

```bash
curl -s 'localhost:8443/tricks/com.turbo.trick-builder/_api/queries/validate_trick?id=com.you.mytrick'
```

### The installer

`/opt/mano/system/trick_installer.py` (`install_trick`). Every failure is a hard error with an HTTP-style code. [CODE]

| Check | Code |
| --- | --- |
| Trick id is letters, digits, dots and hyphens | 400 |
| `manifest.json` exists | 404 |
| Not already installed | 409 |
| No credential access and no terminal or shell launching (same rules as the agent's safety hook) | refused |
| Manifest parses, required fields present, **`id` equals the folder name** | 400 |
| `install.sh` exists, runs with `bash` within **30 s** and exits 0 | 500 `install.sh failed: <stderr>`; the copied folder is removed |

`uninstall.sh` failures and timeouts are only logged; the folder is removed anyway. [CODE]

Shared tricks go through `install-trick`: the package is staged and reviewed by the control plane, a flagged review needs approval, then `install.sh` runs. The review criteria were not found. [CODE header; criteria NONE]

## 3. Test handlers by hand

A handler is `bash <script>` with everything in environment variables (see [the contract](backend.md#2-handlers-the-contract)). Set them yourself and you can run it anywhere, with no Pana:

```bash
cd ~/tricks/com.you.mytrick
export TRICK_ID=com.you.mytrick TRICK_APP_SUPPORT=$(mktemp -d)

# An event: payload values are JSON-encoded, so a string keeps its quotes.
TRICK_EVENT=item_added TRICK_PAYLOAD_TITLE='"Milk"' TRICK_PAYLOAD_QTY='2' \
  timeout 30 bash scripts/on_item_added.sh | python3 -m json.tool; echo "exit=${PIPESTATUS[0]}"

# A query: params are raw strings, no quotes.
TRICK_QUERY=list_items TRICK_PARAM_LIMIT=10 \
  timeout 30 bash scripts/query_list_items.sh | python3 -m json.tool
```

- `python3 -m json.tool` fails exactly when the server would answer "handler returned invalid JSON". [INF]
- `timeout 30` reproduces the server's limit. [INF]
- A throwaway `TRICK_APP_SUPPORT` keeps tests away from real data. Run `install.sh` against it first if it creates the schema.
- This skips the schema check of [§4](#4-test-handlers-through-the-server).

Decode a string payload instead of using it raw:

```bash
title=$(python3 -c 'import json,os; print(json.loads(os.environ["TRICK_PAYLOAD_TITLE"]))')
# or: title=$(jq -r . <<<"$TRICK_PAYLOAD_TITLE")
```

## 4. Test handlers through the server

The gateway (`/opt/mano/system/trick_gateway.py`) adds checks a hand run skips. Loopback calls on the host need no token. [CODE + DOC]

```bash
curl -s -w ' %{http_code}\n' -X POST localhost:8443/tricks/com.you.mytrick/_api/events/item_added \
  -H 'Content-Type: application/json' -d '{"title":"Milk","qty":2}'

curl -s -w ' %{http_code}\n' 'localhost:8443/tricks/com.you.mytrick/_api/queries/list_items?limit=10'
```

**What the server checks** [CODE]

- An event body must be valid JSON, else 400.
- Event fields and query params are checked against the manifest `schema` (`trick_registry.validate_schema`): every key in the schema is **required**; types are `string`, `integer`, `number`, `boolean` (a boolean is not accepted as an integer); unknown types are skipped; extra keys are ignored.
- **Query params arrive as strings, so a query param declared `integer` fails validation. Declare query params as `string` and convert in the handler.** [INF from `validate_schema` + the raw query dict]

**What each status means** [CODE]

| Status | Cause |
| --- | --- |
| 200 | Exit 0 and one JSON document on stdout. `{"ok": false}` with exit 0 is still a 200. |
| 400 | Body not JSON, or the schema check failed |
| 413 | Payload plus environment over about 2 MiB |
| 500 `handler failed` | Non-zero exit (stderr goes to the log, never to the caller) |
| 500 `handler returned invalid JSON` | Anything else on stdout (the first 200 bytes are logged) |
| 504 `handler timeout` | Over 30 s; the handler is killed |

After a 200 **event**, the server broadcasts `trick_event` over SSE and open GUIs re-query. [CODE]

**These calls are real.** They write data, notify the agent and count as usage in analytics. Test against a `.beta` install ([§8](#8-test-builds-with-backstage)) when the data matters. [CODE]

## 5. Logs

| What | Where |
| --- | --- |
| Handler stderr, failures, invalid JSON | The server's journal: `journalctl -u mano-server --no-pager \| grep 'Handler com.you.mytrick'` (system unit; `--user` has nothing) [CODE + checked by Pana] |
| Every call's status | `~/logs/trick_audit.jsonl`: `ts`, `trick_id`, `kind`, `name`, `status`, `caller` [CODE] |

Send debug output to stderr (`echo "debug" >&2`, `print(..., file=sys.stderr)`): it lands in the journal and keeps stdout clean.

## 6. Test the GUI

**Locally, with a mock SDK.** Serve `gui/` with any static server and swap the SDK for a mock when the page is not in an iframe. The pattern is in [Building a trick GUI §16](frontend.md#16-local-development-with-a-mock-sdk). The platform ships no mock SDK of its own. [NONE]

**On the host, for real.** `http://localhost:8443/tricks/<id>/` serves the entrypoint (default `gui/index.html`); a headless trick returns 404, and an entrypoint outside `gui/` returns 400. [CODE]

- Opening `index.html` from disk (`file://`) does not work: on serve, the server rewrites `{{CP_BASE_URL}}` to the fingerprinted SDK URL and injects a context responder. Always go through `:8443`. [CODE `_rewrite_sdk_url`, `_inject_context_responder`]
- Every GUI file is sent with `Cache-Control: no-cache`, so a plain reload picks up edits. No cache-busting needed. [CODE `_GUI_CACHE_HEADERS`]
- Pana's browser (`agent-browser`) can open that URL, screenshot it, read the console and evaluate JS. Ask Pana to do it. [DOC]
- In the app, the trick runs in a **cross-origin iframe**: use your browser's devtools on that frame. The app itself can only see the context responder's snapshot, not the DOM. [CODE]

**What to check**, every time the screens change [DOC]:

- `?theme=light` and `?theme=dark`, and a live switch.
- 375px, and narrow, medium and wide desktop.
- Loading, empty and error states (force them with the mock).
- The host's Back button after every `pushState`.
- Fire an event from `curl` or chat and watch the open GUI refresh.

## 7. The dev loop: edit, reinstall, update

**Editing a trick in place on the host** (`~/tricks/<id>`):

| You changed | Do this |
| --- | --- |
| GUI files | Reload. No cache. [CODE] |
| A handler script | Nothing; each call runs the file. [CODE] |
| `manifest.json` (new events, queries, schema) | Nothing; it is re-read per request. [INF: registry caching not re-checked] |
| The data setup in `install.sh` | Rerun `bash install.sh`. It must be idempotent. [DOC] |
| Anything | Run `validate_trick`, then `bash /opt/mano/system/scripts/refresh-tricks.sh` to refresh the grid. A directory watcher also catches changes within seconds. [CODE] |

Only tricks with a `gui/` get a tile. [DOC]

**Versions.** `version` is required by both validators; nothing bumps it for you. Backstage records `from_version` and `to_version` from it, so bump it on every change you ship. [CODE + INF]

**The SDK.** `/sdk/trick.v3.js` is a short-lived (5 minute) redirect to a content-fingerprinted URL. Keep the `{{CP_BASE_URL}}/sdk/trick.v3.js` import exactly as written; never hard-code a control-plane URL or version, and never copy the SDK into the trick. [CODE]

## 8. Test builds with Backstage

Backstage is the closest thing to a staging environment. [DOC: `com.pana.backstage/SKILL.md`]

| Feature | What it does |
| --- | --- |
| **Channels** | Production = `main`, Development = `release/next`, Test/Preview = any other branch, PR heads included |
| **Channel switch** | Backs up the trick and its data first, keeps `state/`, reruns `install.sh`, refreshes |
| **Side by side** | Installs `<id>.beta` with **its own empty data folder**, next to the live trick. A test build never touches live data. |
| **Pin a version** | Installs one commit |
| **Push changes** | Creates a feature branch and a PR into the dev branch; never pushes to `main` |
| **Revert** | Restores from `backups/<id>/*.tar.gz` |

**A test flow for a change:**

1. Push the change to a feature branch.
2. In Backstage, install that branch side by side as `<id>.beta`.
3. Run [§4](#4-test-handlers-through-the-server) and [§6](#6-test-the-gui) against `<id>.beta`, and ask Pana to use it from chat.
4. Merge into `release/next`, then `main`.

**Health checks.** Backstage's own self-update calls `GET /_api/queries/overview` up to 6 times and rolls back on failure (`OT_FORCE_DEAD=1` forces a failure, for testing that path). [DOC] Giving your trick a cheap read-only query that touches its data is a good habit for the same reason. [INF]

## 9. Harnesses and fixtures

- **No `trick test` command and no fixtures for trick authors.** The tools are `validate_trick`, `refresh-tricks.sh`, `install-trick` / `export-trick` and `send_trick.sh`. [NONE]
- `/opt/mano/system/tests/` holds the **platform's** pytest suites (`test_trick_events.py`, `test_trick_payload_size.py`, `test_tricks_refresh.py`, `test_trick_card.py`, …). They test the server with mocked requests: a useful reference for the contract, not a harness for your trick. [CODE]
- Ship your own: a `tests/` folder with a script that runs each handler as in [§3](#3-test-handlers-by-hand) against a temp data folder and checks the JSON. Put it outside `gui/` and mention no credential paths in it, so the validator stays happy. [INF]

## 10. Common mistakes

| Mistake | What happens | Do instead |
| --- | --- | --- |
| Using `$TRICK_PAYLOAD_X` raw | The string has quotes: `"Milk"` | Decode with `json.loads` or `jq -r` [CODE] |
| A stray `echo` on stdout | 500 invalid JSON | One JSON document on stdout; debug to stderr [CODE] |
| `exit 1` for a business error | Caller sees a generic "handler failed" | Exit 0 with `{"ok": false, "error": "..."}` [CODE] |
| Building SQL from payloads | Injection | Parameterized queries; payloads and params are untrusted [DOC + INF] |
| Slow work in a handler | 504 after 30 s | Background it and post to `/_api/notify` when done [CODE] |
| Forgetting `chmod +x` | `validate_trick` fails (runtime ignores the bit) | `chmod +x` handlers, `install.sh`, `uninstall.sh` [CODE] |
| Integer query param in the schema | 400 on every call | Declare `string`, convert in the handler [INF] |
| Reading a URL param not in `links` | `validate_trick` fails | Declare it [CODE] |
| Manifest `id` ≠ folder name | Passes validation, fails install | Keep them equal [CODE] |
| Mentioning credential files or OAuth token URLs, or launching a shell | Refused by validator and installer | Don't; use the platform's secret handling [CODE + DOC] |
| Big data in an event body | 413 over about 2 MiB | Pass a file path or media id [CODE] |
| Previewing from `file://` | SDK does not load | Go through `:8443`, or use the mock [CODE] |
| Testing on live data | Real writes, notifications, usage counted | Throwaway `TRICK_APP_SUPPORT`, or a `.beta` install [CODE] |

## 11. Pre-install checklist

- [ ] Every handler runs by hand against a temp data folder and prints valid JSON in under 30 s.
- [ ] Every handler returns `{"ok": false, "error": ...}` with exit 0 on bad input.
- [ ] `install.sh` runs twice in a row without error (idempotent) and in under 30 s.
- [ ] `uninstall.sh` removes the data folder.
- [ ] `validate_trick` returns `{"ok": true}`.
- [ ] Manifest `id` equals the folder name; `version` is bumped.
- [ ] Query params in the schema are `string`.
- [ ] The GUI works at `:8443` in both themes, at phone and desktop widths, with Back.
- [ ] The GUI refreshes after an event fired from outside it.
- [ ] `SKILL.md` documents every event and query, and Pana uses them correctly from chat.
- [ ] Tested as `<id>.beta` before merging to `main`.

## Open questions

Confirm these on a real Pana before relying on them:

1. Whether the registry caches manifests: if it does, manifest edits need a refresh to take effect.
2. That an `integer` query param really fails validation (inferred from the code, not run).
3. The criteria of the control-plane review for shared tricks.
4. Whether any installed trick ships its own test suite worth copying.
5. The SDK source was not on disk on the host, so its behaviour was not re-read for this page; [Building a trick GUI](frontend.md#3-the-sdk) has what was read on Dec 5.
