"""Handlers for com.example.svelte-notes. See docs/backend.md for the contract.

Input arrives in environment variables (TRICK_PAYLOAD_<KEY> is JSON-encoded,
TRICK_PARAM_<KEY> is a string); the result is one JSON object on stdout.
Try it: TRICK_APP_SUPPORT=/tmp/t TRICK_PAYLOAD_TEXT='"hi"' python3 backend/app.py note_added
"""

import json
import os
import sqlite3
import sys

HANDLERS = {}


def handler(name):
    def register(fn):
        HANDLERS[name] = fn
        return fn

    return register


def payload(key):
    return json.loads(os.environ[f"TRICK_PAYLOAD_{key.upper()}"])


def param(key, default=None):
    return os.environ.get(f"TRICK_PARAM_{key.upper()}", default)


def db():
    folder = os.environ["TRICK_APP_SUPPORT"]
    os.makedirs(folder, exist_ok=True)
    conn = sqlite3.connect(os.path.join(folder, "data.db"))
    conn.row_factory = sqlite3.Row
    conn.execute("CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY, text TEXT NOT NULL)")
    return conn


@handler("note_added")
def note_added():
    text = str(payload("text")).strip()
    if not text:
        return {"ok": False, "error": "A note needs some text."}
    with db() as conn:
        cur = conn.execute("INSERT INTO notes(text) VALUES (?)", (text,))
    return {"ok": True, "id": cur.lastrowid}


@handler("note_removed")
def note_removed():
    note_id = int(payload("id"))
    with db() as conn:
        cur = conn.execute("DELETE FROM notes WHERE id = ?", (note_id,))
    if cur.rowcount == 0:
        return {"ok": False, "error": "That note no longer exists."}
    return {"ok": True}


@handler("list_notes")
def list_notes():
    rows = db().execute("SELECT id, text FROM notes ORDER BY id").fetchall()
    return {"ok": True, "items": [dict(r) for r in rows]}


def main():
    name = sys.argv[1] if len(sys.argv) > 1 else ""
    fn = HANDLERS.get(name)
    try:
        out = fn() if fn else {"ok": False, "error": f"unknown handler {name!r}"}
    except Exception as e:  # log the detail, show the person something calm
        print(f"{name}: {e!r}", file=sys.stderr)
        out = {"ok": False, "error": "Something went wrong. Try again."}
    print(json.dumps(out))


if __name__ == "__main__":
    main()
