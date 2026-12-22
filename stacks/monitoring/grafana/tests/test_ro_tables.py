"""ro-tables.py: which tables a query reads, and what grafana-ro.sh grants."""
import importlib.util
import pathlib
import sys
import unittest

HERE = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))
spec = importlib.util.spec_from_file_location("ro_tables", HERE / "ro-tables.py")
ro = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ro)


class RoTables(unittest.TestCase):
    def test_tables(self):
        for sql, want in {
            "SELECT 1 FROM posts p, `members` m JOIN emails e ON e.id = m.id": {"posts", "members", "emails"},
            "WITH v AS (SELECT 1) SELECT * FROM v JOIN posts": {"posts"},
            "SELECT * FROM information_schema.tables": set(),
            # another database's: the whole name, so a table of Ghost's can't pass for a view, nor the other way
            "SELECT * FROM grafana_views.staff_sessions s": {"grafana_views.staff_sessions"},
            "SELECT * FROM `ghost`.`sessions`": {"ghost.sessions"},
        }.items():
            with self.subTest(sql):
                self.assertEqual(ro.tables(sql), want)

    def test_granted(self):
        granted = ro.granted()
        self.assertIn("posts", granted)
        self.assertIn("grafana_views.staff_sessions", granted)
        self.assertIn("grafana_views.magic_links", granted)
        for secret in ("users", "sessions", "api_keys", "settings", "tokens"):
            self.assertNotIn(secret, granted)


if __name__ == "__main__":
    unittest.main()
