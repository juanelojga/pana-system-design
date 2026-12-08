"""Unit tests: call handler functions in-process, against a temp data folder."""

import importlib.util
import io
import json
import os
import subprocess
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("app", ROOT / "backend" / "app.py")
app = importlib.util.module_from_spec(spec)
spec.loader.exec_module(app)


class AppTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        env = mock.patch.dict(os.environ, {"TRICK_APP_SUPPORT": tmp.name})
        env.start()
        self.addCleanup(env.stop)
        # The real schema, from the real install.sh.
        subprocess.run(["bash", "install.sh"], cwd=ROOT, check=True)

    def run_handler(self, name, **env):
        """Run main() as the server would and return the parsed stdout."""
        out = io.StringIO()
        with (
            mock.patch.dict(os.environ, env),
            mock.patch.object(app.sys, "argv", ["app.py", name]),
            redirect_stdout(out),
        ):
            app.main()
        return json.loads(out.getvalue())  # fails unless stdout is one JSON document

    def test_add_then_list(self):
        self.assertEqual(self.run_handler("note_added", TRICK_PAYLOAD_TEXT='"Milk"'), {"ok": True})
        r = self.run_handler("list_notes")
        self.assertEqual([n["text"] for n in r["items"]], ["Milk"])

    def test_payload_is_decoded(self):
        self.run_handler("note_added", TRICK_PAYLOAD_TEXT=json.dumps('say "hi"'))
        self.assertEqual(self.run_handler("list_notes")["items"][0]["text"], 'say "hi"')

    def test_blank_note_is_a_business_error(self):
        r = self.run_handler("note_added", TRICK_PAYLOAD_TEXT='"   "')
        self.assertEqual(r, {"ok": False, "error": "A note needs some text."})

    def test_crash_becomes_ok_false(self):
        with mock.patch.object(app, "db", side_effect=RuntimeError("disk full")):
            r = self.run_handler("list_notes")
        self.assertFalse(r["ok"])

    def test_unknown_handler(self):
        self.assertFalse(self.run_handler("nope")["ok"])


if __name__ == "__main__":
    unittest.main()
