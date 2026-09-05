#!/usr/bin/env python3
"""Dependency-free, read-only public API. Only approved catalog data is served."""
from __future__ import annotations

import hashlib
import json
import os
import re
import stat
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, urlparse

REPO_ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = Path(os.environ.get("DUSIT_PUBLIC_DATA_DIR", str(REPO_ROOT / "data")))
PUBLICATIONS_ROOT = Path(os.environ.get("DUSIT_PUBLICATIONS_ROOT", str(REPO_ROOT / "runtime-publications")))
CATALOG_PATH = (PUBLICATIONS_ROOT / "public/catalog.json" if "DUSIT_PUBLICATIONS_ROOT" in os.environ
                else DATA_DIR / "publications.json")
MAX_CATALOG_BYTES = 16 * 1024 * 1024
MAX_MEDIA_BYTES = 10 * 1024 * 1024
MEDIA_ROUTE = re.compile(r"/api/public/media/([a-f0-9]{32})/([0-9]{1,24})")
STORAGE = re.compile(r"[a-f0-9]{64}\.(?:pdf|png|jpg)")
MIME = {"pdf": "application/pdf", "png": "image/png", "jpg": "image/jpeg"}


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def validate_catalog(value):
    if not isinstance(value, dict) or value.get("schema_version") != 1:
        raise ValueError("unsupported catalog schema")
    for name, maximum in (("news", 200), ("changelog", 500)):
        if not isinstance(value.get(name), list) or len(value[name]) > maximum:
            raise ValueError("invalid feed size")
    seen = set()
    for article in value["news"]:
        if not re.fullmatch(r"[a-f0-9]{32}", article["id"]) or article["id"] in seen or not article["title"].strip():
            raise ValueError("invalid publication identity")
        seen.add(article["id"])
        if not 1 <= len(article["blocks"]) <= 32 or len(article["media"]) > 20:
            raise ValueError("invalid publication size")
        for item in article["media"]:
            if not re.fullmatch(r"[0-9]{1,24}", item["id"]) or not STORAGE.fullmatch(item["storage"]):
                raise ValueError("invalid media identity")
            if item["sha256"] != item["storage"].split(".")[0] or item["mime"] != MIME[item["storage"].split(".")[-1]]:
                raise ValueError("invalid media type or digest")
            if not isinstance(item["size"], int) or not 0 < item["size"] <= MAX_MEDIA_BYTES:
                raise ValueError("invalid media size")
            if item["url"] != f"/api/public/media/{article['id']}/{item['id']}":
                raise ValueError("invalid media URL")
    return value


def read_catalog():
    with CATALOG_PATH.open("rb") as handle:
        raw = handle.read(MAX_CATALOG_BYTES + 1)
    if len(raw) > MAX_CATALOG_BYTES:
        raise ValueError("catalog too large")
    return validate_catalog(json.loads(raw))


def normalize_route(raw_path):
    return urlparse(raw_path).path.rstrip("/") or "/"


class ReadOnlyHandler(BaseHTTPRequestHandler):
    server_version = "DusitReadOnlyBackend/0.2"

    def do_GET(self):
        route = normalize_route(self.path)
        if route == "/api/health":
            self.send_json({"status": "ok", "mode": "read-only", "updated_at": utc_now()})
        elif route == "/api/public/status":
            try:
                self.send_json(json.loads((DATA_DIR / "status.json").read_text()))
            except (OSError, ValueError):
                self.send_json({"error": "service_unavailable"}, 503)
        elif route in {"/api/public/catalog", "/api/public/news", "/api/public/changelog"} or MEDIA_ROUTE.fullmatch(route):
            try:
                catalog = read_catalog()
            except (OSError, ValueError, KeyError, TypeError, AttributeError):
                self.send_json({"error": "publications_unavailable"}, 503)
                return
            media = MEDIA_ROUTE.fullmatch(route)
            if media:
                self.send_media(catalog, *media.groups())
            else:
                self.send_json(catalog if route.endswith("/catalog") else catalog[route.rsplit("/", 1)[1]])
        else:
            self.send_json({"error": "not_found"}, 404)

    def do_HEAD(self):
        self.do_GET()

    def do_POST(self):
        self.send_json({"error": "method_not_allowed"}, 405)

    do_PUT = do_PATCH = do_DELETE = do_OPTIONS = do_POST

    def send_media(self, catalog, publication_id, asset_id):
        article = next((a for a in catalog["news"] if a["id"] == publication_id), None)
        item = next((m for m in article["media"] if m["id"] == asset_id), None) if article else None
        if item is None:
            self.send_json({"error": "not_found"}, 404)
            return
        try:
            # Catalog membership is checked for every GET/HEAD. No static media
            # alias exists; withdrawal also revokes old asset links.
            media_root = PUBLICATIONS_ROOT / "media"
            if media_root.is_symlink():
                raise ValueError("invalid media directory")
            fd = os.open(media_root / item["storage"], os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            with os.fdopen(fd, "rb") as handle:
                info = os.fstat(handle.fileno())
                if not stat.S_ISREG(info.st_mode) or info.st_size != item["size"] or info.st_size > MAX_MEDIA_BYTES:
                    raise ValueError("invalid media size")
                body = handle.read(MAX_MEDIA_BYTES + 1)
            if hashlib.sha256(body).hexdigest() != item["sha256"]:
                raise ValueError("invalid media digest")
        except (OSError, ValueError):
            self.send_json({"error": "media_unavailable"}, 503)
            return
        self.send_response(200)
        self.send_header("Content-Type", item["mime"])
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        disposition = "attachment" if item["mime"] == "application/pdf" else "inline"
        self.send_header("Content-Disposition", f"{disposition}; filename*=UTF-8''{quote(item['filename'], safe='')}")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Content-Length", str(len(body)))
        if status == 405:
            self.send_header("Allow", "GET, HEAD")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def log_message(self, format_string, *args):
        print(f"{self.address_string()} - {format_string % args}")


def make_server(host, port):
    return ThreadingHTTPServer((host, port), ReadOnlyHandler)


def main():
    host = os.environ.get("DUSIT_BACKEND_HOST", "127.0.0.1")
    port = int(os.environ.get("DUSIT_BACKEND_PORT", "8081"))
    server = make_server(host, port)
    print(f"Dusit read-only backend listening on {host}:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
