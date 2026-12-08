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
    conn = sqlite3.connect(os.path.join(os.environ["TRICK_APP_SUPPORT"], "data.db"))
    conn.row_factory = sqlite3.Row
    return conn


@handler("note_added")
def note_added():
    text = payload("text").strip()
    if not text:
        return {"ok": False, "error": "A note needs some text."}
    with db() as conn:
        conn.execute("INSERT INTO notes(text) VALUES (?)", (text,))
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
    except Exception as e:
        print(f"{name}: {e!r}", file=sys.stderr)
        out = {"ok": False, "error": "Something went wrong. Try again."}
    print(json.dumps(out))


if __name__ == "__main__":
    main()
