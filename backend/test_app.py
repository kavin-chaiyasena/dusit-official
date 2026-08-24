#!/usr/bin/env python3
"""Minimal smoke tests for the read-only backend prototype."""

from __future__ import annotations

import json
import sys
import threading
import urllib.error
import urllib.request
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import make_server  # noqa: E402


class BackendSmokeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.server = make_server("127.0.0.1", 0)
        cls.host, cls.port = cls.server.server_address
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls) -> None:
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=5)

    def fetch_json(self, path: str):
        with urllib.request.urlopen(f"http://{self.host}:{self.port}{path}", timeout=5) as response:
            self.assertEqual(response.status, 200)
            self.assertEqual(response.headers.get_content_type(), "application/json")
            return json.loads(response.read().decode("utf-8"))

    def test_health(self) -> None:
        payload = self.fetch_json("/api/health")
        self.assertEqual(payload["status"], "ok")
        self.assertEqual(payload["mode"], "read-only")
        self.assertIn("updated_at", payload)

    def test_public_status(self) -> None:
        payload = self.fetch_json("/api/public/status")
        self.assertIn("summary", payload)
        self.assertEqual(payload["mode"], "manual_snapshot")
        self.assertGreaterEqual(payload["stale_after_seconds"], 60)
        self.assertIn("services", payload)
        self.assertIsInstance(payload["services"], list)

    def test_public_news(self) -> None:
        payload = self.fetch_json("/api/public/news")
        self.assertIsInstance(payload, list)

    def test_unknown_route(self) -> None:
        with self.assertRaises(urllib.error.HTTPError) as ctx:
            urllib.request.urlopen(f"http://{self.host}:{self.port}/api/nope", timeout=5)
        self.assertEqual(ctx.exception.code, 404)


if __name__ == "__main__":
    unittest.main()
