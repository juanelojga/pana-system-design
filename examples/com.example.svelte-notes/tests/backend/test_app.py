"""Runs the handlers the way Pana does: a subprocess with TRICK_* variables."""

import json
import os
import subprocess
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RUN = os.path.join(ROOT, "scripts", "run.sh")


class Handlers(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.tmp.cleanup()

    def run_handler(self, kind, name, **values):
        env = {**os.environ, "TRICK_APP_SUPPORT": self.tmp.name, f"TRICK_{kind}": name}
        for key, value in values.items():
            prefix = "TRICK_PAYLOAD_" if kind == "EVENT" else "TRICK_PARAM_"
            env[prefix + key.upper()] = json.dumps(value) if kind == "EVENT" else str(value)
        out = subprocess.run(["bash", RUN], env=env, capture_output=True, text=True, check=True)
        return json.loads(out.stdout)

    def test_add_list_remove(self):
        self.assertEqual(self.run_handler("QUERY", "list_notes"), {"ok": True, "items": []})
        added = self.run_handler("EVENT", "note_added", text="  Call the plumber ")
        self.assertTrue(added["ok"])
        items = self.run_handler("QUERY", "list_notes")["items"]
        self.assertEqual(items, [{"id": added["id"], "text": "Call the plumber"}])
        self.assertEqual(self.run_handler("EVENT", "note_removed", id=added["id"]), {"ok": True})
        self.assertEqual(self.run_handler("QUERY", "list_notes")["items"], [])

    def test_errors_are_ok_false(self):
        self.assertFalse(self.run_handler("EVENT", "note_added", text="   ")["ok"])
        self.assertFalse(self.run_handler("EVENT", "note_removed", id=999)["ok"])
        self.assertFalse(self.run_handler("QUERY", "nope")["ok"])


if __name__ == "__main__":
    unittest.main()
