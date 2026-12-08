"""Integration tests: install.sh, then the handlers the way Pana runs them
(bash scripts/run.sh, TRICK_* variables, 30 s, one JSON document on stdout)."""

import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
RUN = ROOT / "scripts" / "run.sh"


class Handlers(unittest.TestCase):
    def setUp(self) -> None:
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.env = {**os.environ, "TRICK_APP_SUPPORT": tmp.name}
        for _ in range(2):  # install.sh must be safe to run again
            subprocess.run(["bash", ROOT / "install.sh"], env=self.env, check=True, timeout=30)

    def run_handler(self, kind: str, name: str, **values: object) -> dict[str, Any]:
        env = {**self.env, f"TRICK_{kind}": name}
        for key, value in values.items():
            if kind == "EVENT":
                env[f"TRICK_PAYLOAD_{key.upper()}"] = json.dumps(value)
            else:
                env[f"TRICK_PARAM_{key.upper()}"] = str(value)
        out = subprocess.run(
            ["bash", RUN],
            env=env,
            capture_output=True,
            text=True,
            check=True,
            timeout=30,
        )
        reply: dict[str, Any] = json.loads(out.stdout)  # the server's "invalid JSON" check
        return reply

    def test_add_list_remove(self) -> None:
        self.assertEqual(self.run_handler("QUERY", "list_notes"), {"ok": True, "items": []})
        added = self.run_handler("EVENT", "note_added", text="  Call the plumber ")
        self.assertTrue(added["ok"])
        items = self.run_handler("QUERY", "list_notes")["items"]
        self.assertEqual(items, [{"id": added["id"], "text": "Call the plumber"}])
        self.assertEqual(self.run_handler("EVENT", "note_removed", id=added["id"]), {"ok": True})
        self.assertEqual(self.run_handler("QUERY", "list_notes")["items"], [])

    def test_errors_are_ok_false(self) -> None:
        self.assertFalse(self.run_handler("EVENT", "note_added", text="   ")["ok"])
        self.assertFalse(self.run_handler("EVENT", "note_removed", id=999)["ok"])
        self.assertFalse(self.run_handler("QUERY", "nope")["ok"])


if __name__ == "__main__":
    unittest.main()
