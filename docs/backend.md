# Building a trick backend

The [getting-started guide](getting-started.md) covers a trick's GUI. This page covers its **backend**: the handlers that store data and do work, which both the GUI and the agent (Pana) call.

**Sources.** The trick platform docs (`tricks.md`, the Trick Builder guide) are private. Everything below comes from Pana's own reading of those docs, of the server code that runs handlers and of the trick validator (asked on staging, Dec 5 2026). Each claim carries a tag:

| Tag | Meaning |
| --- | --- |
| **DOC** | Written in the Trick Builder guide |
| **CODE** | Read in the server code that runs tricks or in the validator |
| **INF** | Inferred from code or from real installed tricks; not confirmed |

Nothing on this page has been run end to end yet. [Open questions](#open-questions) lists what to test first.

## How it fits together

```
 GUI (iframe)                          Pana (agent, from chat)
 trick.query('list_notes', {...})      reads SKILL.md, calls the same endpoints
 trick.sendEvent('note_added', {...})
        │                                     │
        ▼                                     ▼
 GET  /tricks/<id>/_api/queries/<name>?k=v    POST /tricks/<id>/_api/events/<name>  (JSON body)
        │
        ▼
 Pana server: validates params/payload against manifest.json,
 sets TRICK_* env vars, runs `bash <handler>` in the trick folder (30 s max)
        │
        ▼
 handler prints JSON on stdout, exits 0  ──►  returned verbatim as HTTP 200
```

- A **query** reads. Params come from the URL. [CODE]
- An **event** changes something. Its payload is a JSON body, checked against the event's schema. After a successful event, open GUIs are told to query again. [CODE]
- The GUI and chat use the same path, so they never disagree. The starter GUI makes every change through an event for this reason.

## 1. Manifest fields

`id` (equal to the folder name), `name` and `version` are required [CODE]. A backend adds:

| Field | Shape | Notes |
| --- | --- | --- |
| `events.<name>` | `{ "schema": { "<field>": "<type>" }, "handler": "<relative path>" }` | Every schema key is required; extra keys are ignored. [CODE] |
| `queries.<name>` | `{ "params": { ... }, "handler": "<relative path>", "returns": "object" \| "array" }` | `returns` is descriptive only, not enforced. [CODE] |
| `app_support_dir` | string | Name of the data folder. Defaults to the trick id. [CODE] |
| `links` | `{ "<param>": "what it is, from <query>" }` | Deep-link params the GUI reads. The validator fails if the GUI reads one not declared here. [DOC + CODE] |

**Types:** `string`, `integer`, `number`, `boolean`. A boolean is not an integer. Unknown types are skipped without an error, so a typo silently turns validation off for that field. [CODE]

**Query params are always strings** because they come from the URL, so a param declared `integer` fails. Declare query params as `string` (or use `{}`) and convert in the handler. [INF from CODE]

```json
{
  "id": "com.example.notes",
  "name": "Notes",
  "version": "0.1.0",
  "icon": "hugeicons:note",
  "app_support_dir": "com.example.notes",
  "events": {
    "note_added":   { "schema": { "text": "string" }, "handler": "scripts/on_note_added.sh" },
    "note_removed": { "schema": { "id": "integer" },  "handler": "scripts/on_note_removed.sh" }
  },
  "queries": {
    "list_notes": { "params": {}, "handler": "scripts/query_list_notes.sh", "returns": "array" },
    "get_note":   { "params": { "id": "string" }, "handler": "scripts/query_get_note.sh", "returns": "object" }
  }
}
```

## 2. Handlers: the contract

| | |
| --- | --- |
| **Invocation** | `bash <handler>`. Always bash. [CODE] |
| **Working directory** | The trick folder. [CODE] |
| **Input** | No stdin, no arguments. Everything arrives as environment variables. [CODE] |
| **Event payload** | `TRICK_PAYLOAD_<KEY>` (key uppercased), **JSON-encoded**: a string keeps its quotes (`"hello"`), so parse it. [CODE] |
| **Query params** | `TRICK_PARAM_<KEY>`, raw strings. [CODE] |
| **Other env** | `TRICK_ID`, `TRICK_EVENT` or `TRICK_QUERY`, `TRICK_APP_SUPPORT` (data folder), `TRICK_CALLER_ROLE` (`owner` or `guest`). The full server environment is inherited too. [CODE] |
| **Guests of a shared trick** | Also `TRICK_CALLER_ID`, `TRICK_CALLER_EMAIL`, `TRICK_CALLER_PERMISSION`, set by the server from a signed token, so the guest cannot fake them. Agent and GUI calls look the same. [CODE] |
| **Output** | Valid JSON on stdout and exit 0, returned verbatim with HTTP 200. Non-zero exit or invalid JSON gives HTTP 500 with a generic error; stderr goes to the server log only. [CODE] |
| **Timeout** | 30 s, then the handler is killed and the caller gets 504. [CODE] |
| **Size** | About 2 MiB for the whole environment; larger payloads get "payload too large". [CODE] |
| **Permissions** | Every handler, `install.sh` and `uninstall.sh` must exist and be executable. [CODE] |

Return `{"ok": true, ...}` / `{"ok": false, "error": "..."}`: the starter GUI checks `r.ok` and shows `r.error`.

## 3. Languages: what you can use

Because the server runs `bash <handler>`, **the handler file itself must be a bash script**. A Python file, a Node file or a compiled binary set directly as `handler` fails. Any language works behind a one-line bash wrapper that `exec`s it. [CODE + INF]

```bash
#!/bin/bash
DIR="$(cd "$(dirname "$0")" && pwd)"
exec "$DIR/../bin/notes" "$TRICK_EVENT$TRICK_QUERY"   # or: exec python3 "$DIR/app.py"
```

| Language | Works? | How | What to check |
| --- | --- | --- | --- |
| **Bash** | Yes [CODE] | The handler is the script. | Parsing JSON in bash needs `jq` or `python3`; fine for glue, awkward for logic. |
| **Python 3** | Yes, the common choice [INF: real tricks such as meeting-todos and claude-login do this] | Wrapper `exec python3 app.py`, or a heredoc as in the example below. `sqlite3` and `json` are in the standard library. | Only the standard library is safe to assume. Third-party packages would need a venv made in `install.sh`. |
| **Node.js** | Probably [INF] | Wrapper `exec node app.mjs`. | Not confirmed that `node` is on the Pana host. Check before relying on it. |
| **Rust** | Yes, as a binary behind the wrapper [INF] | Either build in `install.sh` (`cargo build --release`) or commit a prebuilt binary. | No real trick does this yet. Building needs `cargo` on the host (unconfirmed). A prebuilt binary must match the host's CPU and libc: a static `x86_64-unknown-linux-musl` (or `aarch64-…-musl`) build is the safest bet, once the arch is known. |
| **Go, C, Zig, other compiled** | Same as Rust [INF] | Static binary behind the wrapper. | Same arch and toolchain questions. |
| **WASM** | Only through a CLI runtime [INF] | Wrapper `exec wasmtime run app.wasm`. | Needs `wasmtime`/`wasmer` installed on the host; there is no built-in WASM runtime. |

**Recommendation:** Python with SQLite for most tricks: it is what working tricks use and needs nothing installed. Use Rust when you want its performance or type safety and accept shipping a static binary per architecture. Keep handlers fast either way: each call starts a new process and must finish within 30 s.

### Rust sketch

One binary serves every event and query; the wrapper passes the name.

```rust
// src/main.rs  (deps: serde_json, rusqlite with the "bundled" feature)
use std::env;
use serde_json::{json, Value};

fn main() {
    let name = env::args().nth(1).unwrap_or_default();
    let dir = env::var("TRICK_APP_SUPPORT").expect("TRICK_APP_SUPPORT");
    let db = rusqlite::Connection::open(format!("{dir}/n.db")).unwrap();

    let out = match name.as_str() {
        "note_added" => {
            // Event payload values are JSON-encoded, so parse them.
            let text: String = serde_json::from_str(&env::var("TRICK_PAYLOAD_TEXT").unwrap()).unwrap();
            db.execute("INSERT INTO n(text) VALUES (?1)", [&text]).unwrap();
            json!({ "ok": true })
        }
        "list_notes" => {
            let mut stmt = db.prepare("SELECT id, text FROM n").unwrap();
            let notes: Vec<Value> = stmt
                .query_map([], |r| Ok(json!({ "id": r.get::<_, i64>(0)?, "text": r.get::<_, String>(1)? })))
                .unwrap().filter_map(Result::ok).collect();
            json!({ "ok": true, "items": notes })
        }
        other => json!({ "ok": false, "error": format!("unknown {other}") }),
    };
    println!("{out}");
}
```

```bash
#!/bin/bash
# scripts/run.sh: set as the handler of every event and query
DIR="$(cd "$(dirname "$0")" && pwd)"
exec "$DIR/../bin/notes" "${TRICK_EVENT:-$TRICK_QUERY}"
```

Build the static binary on your laptop (`cargo build --release --target x86_64-unknown-linux-musl`), commit it as `bin/notes` with the executable bit, and let `install.sh` create the table. Real errors should still print `{"ok": false, ...}` and exit 0 rather than panic, so the GUI can show a retry.

## 4. Data, install and uninstall

- State lives in `$TRICK_APP_SUPPORT`; SQLite is the norm. [DOC + CODE]
- Use the platform's media helpers rather than writing to media storage directly. [DOC]
- `install.sh` must be **idempotent**: create the data folder, the schema, set script permissions. Backstage reruns it on every update, and updates keep the data. [DOC + CODE]
- `uninstall.sh` removes the data folder. [CODE: builder scaffold]
- A compile step in `install.sh` is possible but no real trick does one. [INF]

## 5. How the GUI and the agent call it

- `trick.query('get_note', { id: '3' })` → `GET /tricks/<id>/_api/queries/get_note?id=3` [CODE routes; SDK mapping INF]
- `trick.sendEvent('note_added', { text })` → `POST /tricks/<id>/_api/events/note_added` with a JSON body [CODE routes; SDK mapping INF]
- **The agent** calls the same endpoints from chat, guided by `SKILL.md`. Document every event and query there (name, fields, what it does, when to use it): that is how Pana knows the trick exists and how to use it. [DOC]
- **Waking the agent:** a handler can POST `{"msg": "..."}` (max 500 characters, 1 s debounce) to `/_api/notify`. [CODE]
- **Shared tricks:** guests' calls (GUI or their Pana) run in the host's folder, against the host's data, with the `TRICK_CALLER_*` values above. Enforce per-guest limits yourself from `TRICK_CALLER_EMAIL` or `TRICK_CALLER_ID`. A revoked share fails with 410 on the next call. [CODE]

## 6. Secrets, scheduling, network, sandbox

| Topic | What is true |
| --- | --- |
| **Secrets** | No manifest field. Pasted in a password field of the GUI (rule in `docs/design.md`), verified on save, stored in a `0700` data folder with files at mode `600`, never returned or logged (claude-login does this). In chat only through Pana's `save-secret` masking. Reading Claude credentials or calling OAuth token endpoints is rejected by the validator. [DOC + CODE + INF] |
| **Scheduled work** | No manifest field. Product rule: scheduled work runs as a routine in Pana's Routines so the user can pause it; routines call your queries and events with the user offline. Backstage itself adds a tagged crontab line in its `install.sh`. [DOC + INF] |
| **Network** | Not restricted. [INF] |
| **Sandbox** | None. Handlers run as the instance user with the full environment. The only limits are the timeout, the payload size, no shell exposure to callers, and the validator. Treat handler code as fully trusted, and treat payloads and params as untrusted input (always use parameterized SQL). [CODE + DOC] |

## 7. Minimal example: `com.example.notes` (Python)

```
com.example.notes/
  manifest.json          (the one in section 1, without note_removed/get_note)
  SKILL.md
  install.sh
  uninstall.sh
  scripts/
    on_note_added.sh
    query_list_notes.sh
  gui/ ...
```

`install.sh`

```bash
#!/bin/bash
set -e
D="${TRICK_APP_SUPPORT:-$HOME/app_support/com.example.notes}"
mkdir -p "$D"
chmod +x scripts/*.sh
python3 -c "import sqlite3,sys; sqlite3.connect(sys.argv[1]).execute('CREATE TABLE IF NOT EXISTS n(id INTEGER PRIMARY KEY, text TEXT)')" "$D/n.db"
```

`uninstall.sh`

```bash
#!/bin/bash
rm -rf "${TRICK_APP_SUPPORT:-$HOME/app_support/com.example.notes}"
```

`scripts/on_note_added.sh`

```bash
#!/bin/bash
exec python3 - <<'PY'
import os, json, sqlite3
text = json.loads(os.environ["TRICK_PAYLOAD_TEXT"])   # JSON-encoded
db = sqlite3.connect(os.environ["TRICK_APP_SUPPORT"] + "/n.db")
db.execute("INSERT INTO n(text) VALUES (?)", (text,)); db.commit()
print(json.dumps({"ok": True}))
PY
```

`scripts/query_list_notes.sh`

```bash
#!/bin/bash
exec python3 - <<'PY'
import os, json, sqlite3
db = sqlite3.connect(os.environ["TRICK_APP_SUPPORT"] + "/n.db")
print(json.dumps({"ok": True, "items": [{"id": i, "text": t} for i, t in db.execute("SELECT id, text FROM n")]}))
PY
```

`SKILL.md`

```markdown
---
name: notes
description: Stores short notes the user asks Pana to keep.
---

# Notes

- Event `note_added` `{ text: string }`: save a note. Use when the user says "note that…" or "remember…".
- Query `list_notes`: every note as `{ id, text }`. Use before answering "what are my notes?".
```

GUI: `trick.sendEvent('note_added', { text })` and `trick.query('list_notes')`.

Test a handler locally without Pana by setting the env vars yourself:

```bash
TRICK_APP_SUPPORT=/tmp/notes TRICK_PAYLOAD_TEXT='"hello"' bash scripts/on_note_added.sh
```

## Open questions

Confirm these on a real Pana before building on them:

1. Does `install.sh` get `TRICK_APP_SUPPORT`, or must it build the path itself (Pana's example used `$HOME/app_support/<id>`)? The example above handles both.
2. Host CPU architecture and libc, and whether `cargo`, `node`, `jq` or a WASM runtime are installed. This decides how to ship Rust or Go.
3. The GUI SDK internals (`trick.v3.js`): confirm the query/event URL mapping and the shape of the returned object.
4. OS-level network and sandbox limits were not tested.
5. Whether a guest's event also wakes the host's Pana (token cost on the host).
