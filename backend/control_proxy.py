"""Minimal protected proxy to bot Control API (localhost)."""

from __future__ import annotations

import http.client
import json
import os
from http.server import BaseHTTPRequestHandler
from urllib.parse import urlparse

CONTROL_HOST = os.environ.get("CONTROL_API_HOST", "127.0.0.1")
CONTROL_PORT = int(os.environ.get("CONTROL_API_PORT", "8090"))
CONTROL_TOKEN = os.environ.get("CONTROL_API_TOKEN", "")


class ControlProxyHandler(BaseHTTPRequestHandler):
    server_version = "DusitControlProxy/1.0"

    def log_message(self, format: str, *args) -> None:  # pragma: no cover
        return

    def _send_json(self, status: int, payload: dict) -> None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _forward(self, method: str, path: str, body: bytes | None = None) -> None:
        # Require session/auth context? For now, minimal - will be gated by caller route
        headers = {"Authorization": f"Bearer {CONTROL_TOKEN}"} if CONTROL_TOKEN else {}
        if body:
            headers["Content-Type"] = "application/json"
        conn = http.client.HTTPConnection(CONTROL_HOST, CONTROL_PORT, timeout=15)
        try:
            conn.request(method, path, body=body, headers=headers)
            resp = conn.getresponse()
            data = resp.read()
            # pass through
            self.send_response(resp.status)
            for k, v in resp.getheaders():
                # skip hop-by-hop-ish
                if k.lower() in ("connection", "transfer-encoding"):
                    continue
                self.send_header(k, v)
            self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin", ""))
            self.end_headers()
            self.wfile.write(data)
        except Exception as exc:
            self._send_json(502, {"error": "proxy_failed", "detail": str(exc)[:200]})
        finally:
            conn.close()

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path.startswith("/api/control/"):
            self._forward("GET", parsed.path.replace("/api/control", "/control", 1))
            return
        self._send_json(404, {"error": "not_found"})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        length = int(self.headers.get("Content-Length", "0") or "0")
        body = self.rfile.read(length) if length > 0 else None
        if parsed.path.startswith("/api/control/"):
            self._forward("POST", parsed.path.replace("/api/control", "/control", 1), body=body)
            return
        self._send_json(404, {"error": "not_found"})

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin", ""))
        self.send_header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Authorization,Content-Type,X-CSRF-Token")
        self.end_headers()
