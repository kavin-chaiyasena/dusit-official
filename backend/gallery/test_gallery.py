"""WSGI integration tests with mocked Discord; no real tokens or network required."""
import io
import json
import secrets
import tempfile
import time
import unittest
import sqlite3
import importlib.util
import http.client
import os
import socket
import subprocess
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from unittest.mock import patch

from PIL import Image
from backend.gallery.app import Gallery, Problem, COOKIE, OAUTH_COOKIE, compress, MAX_UPLOAD
from backend.gallery.backup import backup

ORIGIN = "https://gallery.example"
ROLE = "1348676163811410001"
USER = "123456789012345678"


def png(size=(300, 150), exif=None):
    output = io.BytesIO()
    Image.new("RGB", size, (30, 100, 160)).save(output, "PNG", **({"exif": exif} if exif else {}))
    return output.getvalue()


class GalleryTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.allowed, self.offline = True, False
        self.app = Gallery(Path(self.temp.name) / "gallery.sqlite3", ORIGIN,
                           "222222222222222222", "333333333333333333", "test-only-secret",
                           discord=self.discord)
        self.sid = "test-session"
        self.app.sessions[self.sid] = {"user": USER, "token": "test-only-token", "csrf": "test-csrf",
                                       "expires": time.time() + 3600, "checked": 0}

    def tearDown(self):
        self.temp.cleanup()

    def discord(self, path, **kwargs):
        if self.offline:
            raise Problem(503, "offline")
        if path == "oauth2/token":
            return {"access_token": "test-only-token", "expires_in": 3600}
        if path == "users/@me":
            return {"id": USER}
        self.assertEqual(path, "users/@me/guilds/222222222222222222/member")
        return {"user": {"id": USER}, "roles": [ROLE] if self.allowed else ["999999999999999999"]}

    def request(self, path, method="GET", data=None, auth=True, headers=None):
        raw = data if isinstance(data, bytes) else json.dumps(data).encode() if data is not None else b""
        parsed = urlsplit(path)
        env = {"PATH_INFO": "/api/gallery" + parsed.path, "QUERY_STRING": parsed.query,
               "REQUEST_METHOD": method, "wsgi.input": io.BytesIO(raw), "CONTENT_LENGTH": str(len(raw)),
               "CONTENT_TYPE": "application/json", "HTTP_ORIGIN": ORIGIN,
               "HTTP_X_CSRF_TOKEN": "test-csrf", "REMOTE_ADDR": "127.0.0.1"}
        if auth:
            env["HTTP_COOKIE"] = COOKIE + "=" + self.sid
        env.update(headers or {})
        meta = {}
        def start(status, response_headers):
            meta.update(status=int(status.split()[0]), headers=response_headers)
        raw = b"".join(self.app(env, start))
        ctype = dict(meta["headers"]).get("Content-Type", "")
        return meta["status"], json.loads(raw) if "json" in ctype and raw else raw, dict(meta["headers"])

    def upload(self, key=None, raw=None):
        return self.request("/images", "POST", png() if raw is None else raw,
                            headers={"HTTP_X_UPLOAD_ID": key or secrets.token_hex(16)})

    def test_full_lifecycle_and_unchanged_compressed_bytes(self):
        status, item, _ = self.upload()
        self.assertEqual(status, 201)
        image_id = item["id"]
        media = "/media/" + image_id + "/image"
        self.assertEqual(self.request("/public", auth=False)[1]["items"], [])
        self.assertEqual(self.request(media, auth=False)[0], 404)
        original = self.request(media)[1]
        self.assertEqual(original[:4], b"RIFF")
        self.assertEqual(self.request("/images/" + image_id, "POST", {"caption": "อาคาร", "credit": "ช่างภาพ", "status": "published"})[0], 200)
        code, body, headers = self.request(media, auth=False)
        self.assertEqual((code, body), (200, original))
        self.assertEqual(headers["Cache-Control"], "no-store")
        public = self.request("/public", auth=False)[1]["items"][0]
        self.assertNotIn("owner", public)
        self.assertNotIn("digest", public)
        self.assertEqual(self.request(media, "HEAD", auth=False)[1], b"")
        self.request("/images/" + image_id, "POST", {"caption": "ชื่อใหม่"})
        self.assertEqual(self.request(media, auth=False)[1], original)
        self.request("/images/" + image_id, "POST", {"status": "unpublished"})
        self.assertEqual(self.request(media, auth=False)[0], 404)
        self.assertEqual(self.request(media, "HEAD", auth=False)[0], 404)
        self.assertEqual(self.request("/public", auth=False)[1]["items"], [])
        self.assertEqual(self.request("/images/" + image_id, "DELETE")[0], 200)
        self.assertEqual(self.request(media)[0], 404)
        with self.app.db() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM audit").fetchone()[0], 5)

    def test_oauth_state_cookie_replay_and_session_rotation(self):
        status, _, headers = self.request("/auth/login", auth=False)
        self.assertEqual(status, 302)
        state = parse_qs(urlsplit(headers["Location"]).query)["state"][0]
        self.assertEqual(self.request("/auth/callback?state=" + state + "&code=test", auth=False)[0], 403)
        self.assertIn(state, self.app.states)
        code, _, headers = self.request("/auth/callback?state=" + state + "&code=test", headers={"HTTP_COOKIE": OAUTH_COOKIE + "=" + state + "; " + COOKIE + "=" + self.sid})
        self.assertEqual(code, 302)
        self.assertEqual(headers["Location"], "/gallery-admin.html")
        self.assertNotIn(self.sid, self.app.sessions)
        self.assertEqual(self.request("/auth/callback?state=" + state + "&code=test", headers={"HTTP_COOKIE": OAUTH_COOKIE + "=" + state})[0], 403)

    def test_expired_oauth_and_declined_role(self):
        _, _, headers = self.request("/auth/login", auth=False)
        state = parse_qs(urlsplit(headers["Location"]).query)["state"][0]
        self.app.states[state] = time.time() - 1
        self.assertEqual(self.request("/auth/callback?state=" + state + "&code=test", headers={"HTTP_COOKIE": OAUTH_COOKIE + "=" + state})[0], 403)
        self.allowed = False
        self.assertEqual(self.request("/session")[0], 403)

    def test_missing_login_csrf_and_wrong_origin(self):
        self.assertEqual(self.request("/images", "POST", png(), auth=False)[0], 401)
        self.assertEqual(self.request("/images", "POST", png(), headers={"HTTP_X_CSRF_TOKEN": "wrong"})[0], 403)
        self.assertEqual(self.request("/images", "POST", png(), headers={"HTTP_ORIGIN": "https://evil.example"})[0], 403)

    def test_role_removed_blocks_write_even_with_fresh_session(self):
        self.request("/session")
        self.allowed = False
        self.assertEqual(self.upload()[0], 403)

    def test_discord_offline_blocks_writes_but_not_public_or_logout(self):
        _, item, _ = self.upload()
        self.request("/images/" + item["id"], "POST", {"caption": "public", "status": "published"})
        self.offline = True
        self.assertEqual(self.upload()[0], 503)
        self.assertEqual(self.request("/public", auth=False)[0], 200)
        self.assertEqual(self.request("/media/" + item["id"] + "/image", auth=False)[0], 200)
        self.assertEqual(self.request("/logout", "POST")[0], 200)
        self.assertEqual(self.request("/session")[0], 401)

    def test_owner_enforced_on_mutation_and_private_media(self):
        _, item, _ = self.upload()
        self.app.sessions[self.sid]["user"] = "444444444444444444"
        self.app.authorize = lambda *args: None
        self.assertEqual(self.request("/images/" + item["id"], "POST", {"caption": "stolen"})[0], 404)
        self.assertEqual(self.request("/images/" + item["id"], "DELETE")[0], 404)
        self.assertEqual(self.request("/media/" + item["id"] + "/image")[0], 404)

    def test_idempotent_retry_and_conflicting_payload(self):
        key = secrets.token_hex(16)
        first = self.upload(key)[1]
        second = self.upload(key)[1]
        self.assertEqual(first["id"], second["id"])
        self.assertEqual(self.upload(key, png((10, 10)))[0], 409)
        self.assertEqual(len(self.request("/mine")[1]["items"]), 1)

    def test_limits_invalid_files_and_no_raw_persistence(self):
        self.assertEqual(self.upload(raw=b"<svg>not an image</svg>")[0], 415)
        self.assertEqual(self.request("/images", "POST", b"x", headers={"HTTP_X_UPLOAD_ID": "a" * 32, "CONTENT_LENGTH": str(MAX_UPLOAD + 1)})[0], 413)
        self.assertEqual(self.request("/images", "POST", b"x", headers={"HTTP_X_UPLOAD_ID": "a" * 32, "CONTENT_LENGTH": "abc"})[0], 411)
        self.assertEqual(self.request("/images", "POST", b"x", headers={"HTTP_X_UPLOAD_ID": "a" * 32, "CONTENT_LENGTH": "20"})[0], 400)
        _, item, _ = self.upload()
        with self.app.db() as db:
            row = db.execute("SELECT image,thumb FROM images WHERE id=?", (item["id"],)).fetchone()
            self.assertTrue(all(blob.startswith(b"RIFF") for blob in row))
        self.assertEqual([p.name for p in Path(self.temp.name).iterdir()], ["gallery.sqlite3"])

    def test_quota_and_encoder_busy_leave_no_records(self):
        self.app.quota = 1
        self.assertEqual(self.upload()[0], 507)
        self.assertEqual(self.request("/mine")[1]["items"], [])
        self.app.encoder.acquire()
        try:
            self.assertEqual(self.upload()[0], 429)
        finally:
            self.app.encoder.release()

    def test_publish_requires_description_and_delete_requires_withdrawal(self):
        _, item, _ = self.upload()
        route = "/images/" + item["id"]
        self.assertEqual(self.request(route, "POST", {"status": "published"})[0], 400)
        self.assertEqual(self.request(route, "POST", {"caption": "x" * 1001})[0], 400)
        self.assertEqual(self.request(route, "POST", {"status": []})[0], 400)
        self.assertEqual(self.request(route, "POST", {"owner": "other"})[0], 400)
        self.assertEqual(self.request(route, "POST", {"caption": "OK", "status": "published"})[0], 200)
        self.assertEqual(self.request(route, "DELETE")[0], 409)

    def test_unknown_paths_and_pagination(self):
        self.assertEqual(self.request("/media/../../secrets/image", auth=False)[0], 404)
        self.assertEqual(self.request("/public?offset=-1", auth=False)[0], 400)
        for _ in range(25):
            self.upload()
        page = self.request("/mine")[1]
        self.assertEqual(len(page["items"]), 24)
        self.assertEqual(page["next_offset"], 24)
        self.assertEqual(len(self.request("/mine?offset=24")[1]["items"]), 1)

    def test_rate_limit_and_expired_session(self):
        for _ in range(30):
            self.app.rate(USER)
        self.assertEqual(self.upload()[0], 429)
        self.app.sessions[self.sid]["expires"] = 0
        self.assertEqual(self.request("/session")[0], 401)

    def test_backup_contains_media_and_audit_and_never_overwrites(self):
        _, item, _ = self.upload()
        destination = Path(self.temp.name) / "backup.sqlite3"
        backup(self.app.db_path, destination)
        with sqlite3.connect(destination) as db:
            self.assertEqual(db.execute("PRAGMA integrity_check").fetchone()[0], "ok")
            self.assertEqual(db.execute("SELECT id FROM images").fetchone()[0], item["id"])
            self.assertEqual(db.execute("SELECT COUNT(*) FROM audit").fetchone()[0], 1)
        with self.assertRaises(FileExistsError):
            backup(self.app.db_path, destination)

    def test_rate_limited_delete_keeps_image_then_succeeds_after_recovery(self):
        _, item, _ = self.upload()
        with patch.object(self.app, 'discord', side_effect=Problem(429, 'wait', 12)):
            code, _, headers = self.request('/images/' + item['id'], 'DELETE')
        self.assertEqual(code, 429)
        self.assertEqual(headers['Retry-After'], '12')
        with self.app.db() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM images').fetchone()[0], 1)
        self.assertEqual(self.request('/images/' + item['id'], 'DELETE')[0], 200)

    def test_low_disk_stops_upload_without_writing_image(self):
        with patch("backend.gallery.app.shutil.disk_usage") as usage:
            usage.return_value.free = 1
            self.assertEqual(self.upload()[0], 507)
        self.assertEqual(self.request("/mine")[1]["items"], [])

    def test_rotation_restore_and_failed_backup_preserves_previous(self):
        from backend.gallery.scheduled_backup import snapshot
        directory = Path(self.temp.name) / 'snapshots'
        _, item = self.upload()[:2]
        for _ in range(4):
            last = snapshot(self.app.db_path, directory, keep=2)
        self.assertEqual(len(list(directory.glob('*.sqlite3'))), 2)
        self.assertEqual(last.stat().st_mode & 0o777, 0o600)
        restored = Gallery(last, ORIGIN, '222222222222222222', '333333333333333333', 'test', discord=self.discord)
        with restored.db() as db:
            row = db.execute('SELECT id,image FROM images').fetchone()
            self.assertEqual(row['id'], item['id'])
            self.assertEqual(row['image'][:4], b'RIFF')
        before = set(directory.iterdir())
        with self.assertRaises(FileNotFoundError):
            snapshot(directory / 'missing.sqlite3', directory, keep=1)
        self.assertEqual(before, set(directory.iterdir()))


class CompressionTest(unittest.TestCase):
    def test_resize_no_upscale_and_metadata_removal(self):
        exif = Image.Exif()
        exif[270] = "private metadata"
        large, thumb, width, height = compress(png((3200, 1600), exif))
        self.assertEqual((width, height), (2560, 1280))
        for raw, expected in ((large, (2560, 1280)), (thumb, (480, 240))):
            with Image.open(io.BytesIO(raw)) as image:
                self.assertEqual(image.size, expected)
                self.assertEqual(image.format, "WEBP")
                self.assertFalse(image.getexif())
        self.assertEqual(compress(png((80, 40)))[2:], (80, 40))

    def test_orientation_is_applied_before_metadata_removed(self):
        exif = Image.Exif()
        exif[274] = 6
        self.assertEqual(compress(png((80, 40), exif))[2:], (40, 80))

    def test_reject_animated_and_pixel_bomb(self):
        output = io.BytesIO()
        Image.new("RGB", (10, 10), "red").save(output, "PNG", save_all=True,
            append_images=[Image.new("RGB", (10, 10), "blue")], duration=100)
        with self.assertRaises(Problem) as caught:
            compress(output.getvalue())
        self.assertEqual(caught.exception.status, 415)
        with patch("backend.gallery.app.MAX_PIXELS", 10):
            with self.assertRaises(Problem) as caught:
                compress(png((20, 20)))
            self.assertEqual(caught.exception.status, 413)


@unittest.skipUnless(importlib.util.find_spec("gunicorn"), "Gunicorn runtime not installed")
class GunicornTest(unittest.TestCase):
    def test_real_wsgi_server_with_production_worker_mode(self):
        try:
            probe = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            probe.close()
        except PermissionError:
            self.skipTest("Environment prohibits Unix sockets; run on CI/host before rollout")
        with tempfile.TemporaryDirectory(prefix="gallery-smoke-") as directory:
            sock_path = str(Path(directory) / "http.sock")
            env = dict(os.environ, GALLERY_DB=str(Path(directory) / "gallery.sqlite3"),
                       GALLERY_ORIGIN=ORIGIN, GALLERY_GUILD_ID="222222222222222222",
                       GALLERY_CLIENT_ID="333333333333333333", GALLERY_CLIENT_SECRET="test-only-secret")
            process = subprocess.Popen([sys.executable, "-m", "gunicorn", "--workers", "1",
                "--worker-class", "gthread", "--threads", "4", "--bind", "unix:" + sock_path,
                "backend.gallery.app:create_app()"], cwd=Path(__file__).resolve().parents[2],
                env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            try:
                for _ in range(100):
                    if Path(sock_path).exists() or process.poll() is not None:
                        break
                    time.sleep(0.05)
                self.assertIsNone(process.poll(), "Gunicorn must start successfully")
                connection = http.client.HTTPConnection("localhost", timeout=5)
                connection.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
                connection.sock.settimeout(5)
                connection.sock.connect(sock_path)
                connection.request("GET", "/api/gallery/public")
                response = connection.getresponse()
                self.assertEqual(response.status, 200)
                self.assertEqual(json.loads(response.read()), {"items": [], "next_offset": None})
                connection.close()
            finally:
                process.terminate()
                process.wait(timeout=10)




class DiscordTransportTest(unittest.TestCase):
    def setUp(self):
        self.cooldown = patch('backend.gallery.app.DISCORD_READY', 0)
        self.cooldown.start()
        self.addCleanup(self.cooldown.stop)

    def test_rate_limit_wait_is_preserved_and_next_request_does_not_hit_discord(self):
        from urllib.error import HTTPError
        from backend.gallery.app import discord_request
        error = HTTPError('https://discord.com/private', 429, 'limited', {'Retry-After': '2.5'}, io.BytesIO(b'{}'))
        with patch('backend.gallery.app.urlopen', side_effect=error) as remote:
            with self.assertRaises(Problem) as first:
                discord_request('users/@me', token='never-log-this')
            self.assertEqual((first.exception.status, first.exception.retry_after), (429, 3))
            with self.assertRaises(Problem) as second:
                discord_request('users/@me', token='never-log-this')
            self.assertEqual(second.exception.status, 429)
            self.assertEqual(remote.call_count, 1)

    def test_status_diagnostics_do_not_log_tokens_or_response_body(self):
        from urllib.error import HTTPError
        from backend.gallery.app import discord_request
        for code, expected in [(401, 401), (403, 403), (502, 503)]:
            error = HTTPError('https://discord.com/secret-url', code, 'secret-message', {}, io.BytesIO(b'secret-body'))
            with patch('backend.gallery.app.urlopen', side_effect=error), self.assertLogs('backend.gallery.app', 'WARNING') as logs:
                with self.assertRaises(Problem) as raised:
                    discord_request('users/@me', token='secret-token')
            self.assertEqual(raised.exception.status, expected)
            self.assertNotIn('secret', ' '.join(logs.output))

    def test_json_retry_after_and_successful_exhausted_bucket(self):
        from urllib.error import HTTPError
        from unittest.mock import MagicMock
        from backend.gallery.app import discord_request
        error = HTTPError('https://discord.com/', 429, '', {}, io.BytesIO(b'{"retry_after": 4.2}'))
        with patch('backend.gallery.app.urlopen', side_effect=error), self.assertRaises(Problem) as raised:
            discord_request('users/@me')
        self.assertEqual(raised.exception.retry_after, 5)
        reply = MagicMock()
        reply.__enter__.return_value = reply
        reply.read.return_value = b'{"roles": []}'
        reply.headers = {'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset-After': '2'}
        with patch('backend.gallery.app.DISCORD_READY', 0), patch('backend.gallery.app.urlopen', return_value=reply) as remote:
            self.assertEqual(discord_request('users/@me')['roles'], [])
            with self.assertRaises(Problem):
                discord_request('users/@me')
            self.assertEqual(remote.call_count, 1)




if __name__ == "__main__":
    unittest.main()
