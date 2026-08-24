#!/usr/bin/env python3
"""Read-only public backend for the Dusitchintana website.

The service is intentionally small and dependency-free. Production Nginx
exposes only the approved public routes and keeps the process bound to localhost.
"""

from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

REPO_ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = Path(
    os.environ.get("DUSIT_PUBLIC_DATA_DIR", str(REPO_ROOT / "data"))
).resolve()

PUBLIC_JSON_ROUTES = {
    "/api/public/status": DATA_DIR / "status.json",
    "/api/public/news": DATA_DIR / "news.json",
}


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def load_json_file(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


class ReadOnlyHandler(BaseHTTPRequestHandler):
    server_version = "DusitReadOnlyBackend/0.1"

    def do_GET(self) -> None:  # noqa: N802 - stdlib handler API
        route = normalize_route(self.path)

        if route == "/api/health":
            self.send_json(
                {
                    "status": "ok",
                    "mode": "read-only",
                    "updated_at": utc_now(),
                }
            )
            return

        if route in PUBLIC_JSON_ROUTES:
            self.send_public_json(PUBLIC_JSON_ROUTES[route])
            return

        self.send_json({"error": "not_found"}, HTTPStatus.NOT_FOUND)

    def do_HEAD(self) -> None:  # noqa: N802 - stdlib handler API
        route = normalize_route(self.path)

        if route == "/api/health" or route in PUBLIC_JSON_ROUTES:
            self.send_response(HTTPStatus.OK)
            self.send_default_headers()
            self.end_headers()
            return

        self.send_response(HTTPStatus.NOT_FOUND)
        self.send_default_headers()
        self.end_headers()

    def send_public_json(self, path: Path) -> None:
        try:
            payload = load_json_file(path)
        except FileNotFoundError:
            self.send_json({"error": "service_unavailable"}, HTTPStatus.SERVICE_UNAVAILABLE)
            return
        except json.JSONDecodeError:
            self.send_json({"error": "invalid_backend_data"}, HTTPStatus.INTERNAL_SERVER_ERROR)
            return

        self.send_json(payload)

    def send_json(self, payload: Any, status: HTTPStatus = HTTPStatus.OK) -> None:
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")

        self.send_response(status)
        self.send_default_headers()
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_default_headers(self) -> None:
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")

    def log_message(self, format_string: str, *args: Any) -> None:
        # Keep default access logs compact and free of request bodies.
        print(f"{self.address_string()} - {format_string % args}")


def normalize_route(raw_path: str) -> str:
    parsed = urlparse(raw_path)
    path = parsed.path.rstrip("/")
    return path or "/"


def make_server(host: str, port: int) -> ThreadingHTTPServer:
    return ThreadingHTTPServer((host, port), ReadOnlyHandler)


def main() -> None:
    host = os.environ.get("DUSIT_BACKEND_HOST", "127.0.0.1")
    port = int(os.environ.get("DUSIT_BACKEND_PORT", "8081"))

    server = make_server(host, port)
    print(f"Dusit read-only backend listening on http://{host}:{port}")
    print("Available endpoints: /api/health, /api/public/status, /api/public/news")

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("Shutting down")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
