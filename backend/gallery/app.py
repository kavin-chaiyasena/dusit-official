"""Small WSGI gallery service. Run one Gunicorn worker (bounded in-memory sessions).

Only normalized WebP bytes are persisted. SQLite keeps metadata, media and audit
changes atomic, avoiding a second database/filesystem publication protocol.
"""
from __future__ import annotations

import hashlib
import io
import json
import logging
import math
import os
import re
import secrets
import shutil
import sqlite3
import threading
import time
import warnings
from contextlib import contextmanager
from http.cookies import SimpleCookie
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import Request, urlopen

from PIL import Image, ImageOps, UnidentifiedImageError, features
from backend.control_proxy import control_request

PREFIX = "/api/gallery"
COOKIE = "__Host-dusit_gallery"
OAUTH_COOKIE = "__Host-dusit_gallery_oauth"
ID = re.compile(r"[a-f0-9]{32}")
MAX_UPLOAD = 20 * 1024 * 1024
MAX_PIXELS = 24_000_000
Image.MAX_IMAGE_PIXELS = MAX_PIXELS
PUBLIC_FIELDS = "id,caption,credit,status,width,height,size,thumb_size,created,updated"
LOG = logging.getLogger(__name__)


class Problem(Exception):
    def __init__(self, status, message, retry_after=None):
        self.status, self.message = status, message
        self.retry_after = retry_after


def compress(raw):
    """Decode bounded static raster input once; never re-encode on metadata edits."""
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw)) as original:
                if original.format not in {"JPEG", "PNG", "WEBP"}:
                    raise Problem(415, "รองรับ JPEG, PNG และ WebP เท่านั้น")
                if getattr(original, "n_frames", 1) != 1:
                    raise Problem(415, "ยังไม่รองรับภาพเคลื่อนไหว")
                if original.width * original.height > MAX_PIXELS:
                    raise Problem(413, "ภาพต้องไม่เกิน 24 ล้านพิกเซล")
                original.load()
                picture = ImageOps.exif_transpose(original).convert("RGBA" if "A" in original.getbands() or "transparency" in original.info else "RGB")
            picture.thumbnail((2560, 2560), Image.Resampling.LANCZOS)
            # A fresh pixel-only image drops EXIF/GPS/XMP and other source metadata.
            clean = Image.new(picture.mode, picture.size)
            clean.paste(picture)
            output = io.BytesIO()
            clean.save(output, "WEBP", quality=85, method=4)
            clean.thumbnail((480, 480), Image.Resampling.LANCZOS)
            thumb = io.BytesIO()
            clean.save(thumb, "WEBP", quality=75, method=4)
            return output.getvalue(), thumb.getvalue(), picture.width, picture.height
    except Problem:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning):
        raise Problem(413, "ภาพมีจำนวนพิกเซลสูงเกินกำหนด") from None
    except (OSError, ValueError, UnidentifiedImageError):
        raise Problem(415, "อ่านภาพไม่ได้ หรือไฟล์ภาพเสียหาย") from None


# Serialize outbound checks and respect Discord cooldowns across all sessions.
# This is deliberately conservative: no cached role ever authorizes a write.
DISCORD_LOCK = threading.Lock()
DISCORD_READY = 0.0


def retry_seconds(value, fallback=60):
    try:
        seconds = float(value)
        if not math.isfinite(seconds) or seconds < 0:
            raise ValueError()
        return max(1, math.ceil(seconds))
    except (ValueError, TypeError, OverflowError):
        return fallback


def discord_request(path, token=None, form=None):
    global DISCORD_READY
    headers = {"User-Agent": "DiscordBot (https://github.com/kavin-chaiyasena/dusit-official, 1.1)"}
    data = None
    if token:
        headers["Authorization"] = "Bearer " + token
    if form is not None:
        data = urlencode(form).encode()
        headers["Content-Type"] = "application/x-www-form-urlencoded"
    # Never log URLs, IDs, query strings, tokens or Discord response bodies.
    with DISCORD_LOCK:
        remaining = DISCORD_READY - time.monotonic()
        if remaining > 0:
            seconds = max(1, math.ceil(remaining))
            raise Problem(429, f"Discord จำกัดคำขอชั่วคราว กรุณารอ {seconds} วินาทีแล้วลองใหม่", seconds)
        try:
            with urlopen(Request("https://discord.com/api/v10/" + path, data=data, headers=headers), timeout=8) as reply:
                result = json.loads(reply.read(128 * 1024))
                if reply.headers.get("X-RateLimit-Remaining") == "0":
                    DISCORD_READY = time.monotonic() + retry_seconds(reply.headers.get("X-RateLimit-Reset-After"))
                return result
        except HTTPError as exc:
            code = exc.code
            try:
                if code == 429:
                    delay = exc.headers.get("Retry-After")
                    if delay is None:
                        try:
                            delay = json.loads(exc.read(128 * 1024)).get("retry_after")
                        except (ValueError, AttributeError, OSError):
                            delay = None
                    seconds = retry_seconds(delay)
                    DISCORD_READY = time.monotonic() + seconds
                    LOG.warning("Discord check HTTP 429; cooldown_seconds=%s", seconds)
                    raise Problem(429, f"Discord จำกัดคำขอชั่วคราว กรุณารอ {seconds} วินาทีแล้วลองใหม่", seconds) from None
                LOG.warning("Discord check HTTP %s", code)
                if code == 401:
                    raise Problem(401, "การเข้าสู่ระบบ Discord หมดอายุหรือถูกยกเลิก กรุณาเข้าสู่ระบบใหม่") from None
                if code in {403, 404}:
                    raise Problem(403, "Discord ไม่อนุญาตให้เข้าถึง กรุณาเข้าสู่ระบบใหม่และตรวจยศ") from None
                raise Problem(503, f"Discord ตอบกลับผิดปกติ (HTTP {code}) กรุณาลองใหม่ภายหลัง") from None
            finally:
                exc.close()
        except (URLError, TimeoutError, OSError, ValueError):
            LOG.warning("Discord check network/response failure")
            raise Problem(503, "ติดต่อ Discord ไม่ได้ชั่วคราว กรุณาลองใหม่ภายหลัง") from None


class Gallery:
    def __init__(self, db_path, origin, guild_id, client_id, client_secret,
                 role_id="1348676163811410001", quota=512 * 1024 * 1024,
                 discord=discord_request, control=control_request):
        parsed = urlsplit(origin)
        if parsed.scheme != "https" or not parsed.netloc or parsed.path or parsed.query or parsed.fragment or parsed.username:
            raise ValueError("GALLERY_ORIGIN must be an HTTPS origin without a trailing slash")
        if not all(re.fullmatch(r"[0-9]{17,20}", value) for value in (guild_id, client_id, role_id)) or not client_secret:
            raise ValueError("Configure Discord guild, client, secret and exact role IDs")
        if not features.check("webp"):
            raise RuntimeError("Pillow must have WebP support")
        self.db_path, self.origin = str(db_path), origin
        self.guild, self.client, self.secret, self.role = guild_id, client_id, client_secret, role_id
        self.quota, self.discord = int(quota), discord
        self.control = control
        self.sessions, self.states, self.rates = {}, {}, {}
        self.lock, self.encoder = threading.RLock(), threading.BoundedSemaphore(1)
        with self.db() as conn:
            version = conn.execute("PRAGMA user_version").fetchone()[0]
            if version not in (0, 1):
                raise RuntimeError("Unsupported gallery schema; restore a compatible release")
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS images (
                    id TEXT PRIMARY KEY, owner TEXT NOT NULL, upload_key TEXT NOT NULL,
                    digest TEXT NOT NULL, caption TEXT NOT NULL DEFAULT '',
                    credit TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft'
                    CHECK(status IN ('draft','published','unpublished')),
                    width INTEGER NOT NULL, height INTEGER NOT NULL,
                    size INTEGER NOT NULL, thumb_size INTEGER NOT NULL,
                    created INTEGER NOT NULL, updated INTEGER NOT NULL,
                    image BLOB NOT NULL, thumb BLOB NOT NULL, UNIQUE(owner,upload_key));
                CREATE INDEX IF NOT EXISTS images_owner ON images(owner,created);
                CREATE INDEX IF NOT EXISTS images_status ON images(status,created);
                CREATE TABLE IF NOT EXISTS audit (
                    id INTEGER PRIMARY KEY, at INTEGER NOT NULL, actor TEXT NOT NULL,
                    image_id TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL);
                PRAGMA user_version=1;
            """)

    @contextmanager
    def db(self):
        conn = sqlite3.connect(self.db_path, timeout=10)
        conn.row_factory = sqlite3.Row
        try:
            with conn:
                yield conn
        finally:
            conn.close()

    def audit(self, conn, user, image_id, action, details=None):
        conn.execute("INSERT INTO audit(at,actor,image_id,action,details) VALUES(?,?,?,?,?)",
                     (int(time.time()), user, image_id, action, json.dumps(details or {}, ensure_ascii=False)))

    def cookie(self, name, value, age):
        return ("Set-Cookie", f"{name}={value}; Path=/; Max-Age={age}; Secure; HttpOnly; SameSite=Lax")

    def cookies(self, env):
        try:
            jar = SimpleCookie(env.get("HTTP_COOKIE", ""))
            return {key: item.value for key, item in jar.items()}
        except Exception:
            return {}

    def rate(self, key, limit=30):
        now = time.monotonic()
        with self.lock:
            self.rates = {k: v for k, v in self.rates.items() if v[0] > now - 60}
            started, count = self.rates.get(key, (now, 0))
            if count >= limit or (key not in self.rates and len(self.rates) >= 1024):
                raise Problem(429, "ทำรายการถี่เกินไป กรุณารอสักครู่")
            self.rates[key] = (started, count + 1)

    def session(self, env, write=False, gallery=True):
        sid = self.cookies(env).get(COOKIE, "")
        with self.lock:
            now = time.time()
            self.sessions = {k: v for k, v in self.sessions.items() if v["expires"] > now}
            session = self.sessions.get(sid)
        if not session:
            raise Problem(401, "กรุณาเข้าสู่ระบบด้วย Discord")
        if write:
            if env.get("HTTP_ORIGIN") != self.origin or not secrets.compare_digest(env.get("HTTP_X_CSRF_TOKEN", ""), session["csrf"]):
                raise Problem(403, "คำขอไม่ถูกต้อง กรุณาโหลดหน้าใหม่")
            self.rate(session["user"])
        # Recheck every write. Read-only admin checks may use a 60-second cache.
        if gallery and (write or not session.get("gallery_authorized", True) or session["checked"] < now - 60):
            self.authorize(session["token"], session["user"])
            session["checked"] = time.time()
            session["gallery_authorized"] = True
        return session

    def authorize(self, token, expected_user, gallery=True):
        member = self.discord(f"users/@me/guilds/{self.guild}/member", token=token)
        if member.get("user", {}).get("id") != expected_user or member.get("pending", False):
            raise Problem(403, "ต้องเป็นสมาชิกเซิร์ฟเวอร์ Discord")
        if gallery and self.role not in member.get("roles", []):
            raise Problem(403, "ต้องเป็นสมาชิกที่มียศ DusitTelecom จึงจัดการภาพได้")

    def control_route(self, env):
        path, method = env.get("PATH_INFO", ""), env["REQUEST_METHOD"]
        if method not in {"GET", "POST"}:
            raise Problem(405, "วิธีเรียก API ไม่ถูกต้อง")
        session = self.session(env, write=method == "POST", gallery=False)
        self.rate("control:" + session["user"], 60)
        if path == "/api/control/session" and method == "GET":
            status, payload = self.control("GET", "/control/session", session["user"])
            if status == 200:
                payload = {**payload, "csrf": session["csrf"]}
            return status, payload, []
        read = re.fullmatch(r"/api/control/requests/(whitelist|builder)(?:/[1-9][0-9]*)?", path)
        write = re.fullmatch(r"/api/control/(whitelist|builder)/[1-9][0-9]*/(approve|reject)", path)
        if not ((method == "GET" and read) or (method == "POST" and write)):
            raise Problem(404, "ไม่พบรายการ")
        body = None
        if method == "POST":
            try:
                supplied = json.loads(self.body(env, 8192))
                if not isinstance(supplied, dict):
                    raise ValueError()
                note = supplied.get("note", "")
                if not isinstance(note, str) or len(note) > 1000:
                    raise ValueError()
            except (ValueError, UnicodeError):
                raise Problem(400, "บันทึกต้องเป็นข้อความไม่เกิน 1,000 ตัวอักษร") from None
            # Identity always comes from the server-side session, never the request.
            body = {"note": note}
        status, payload = self.control(method, path.replace("/api/control", "/control", 1),
                                       session["user"], body)
        return status, payload, []

    def body(self, env, maximum):
        try:
            size = int(env.get("CONTENT_LENGTH", ""))
        except ValueError:
            raise Problem(411, "ต้องระบุขนาดข้อมูล") from None
        if size < 1 or size > maximum:
            raise Problem(413, "ไฟล์หรือข้อมูลมีขนาดเกินกำหนด")
        raw = env["wsgi.input"].read(size)
        if len(raw) != size:
            raise Problem(400, "รับข้อมูลไม่ครบ กรุณาลองใหม่")
        return raw

    def info(self, row):
        item = dict(row)
        item["url"] = f"{PREFIX}/media/{item['id']}/image"
        item["thumbnail"] = f"{PREFIX}/media/{item['id']}/thumb"
        return item

    def listing(self, env, owner=None):
        query = parse_qs(env.get("QUERY_STRING", ""))
        try:
            offset = int(query.get("offset", ["0"])[0])
            if offset < 0 or offset > 100000:
                raise ValueError()
        except ValueError:
            raise Problem(400, "ตำแหน่งหน้าไม่ถูกต้อง") from None
        condition, args = ("owner=?", [owner]) if owner else ("status='published'", [])
        with self.db() as conn:
            rows = conn.execute(f"SELECT {PUBLIC_FIELDS} FROM images WHERE {condition} ORDER BY created DESC,id DESC LIMIT 25 OFFSET ?", args + [offset]).fetchall()
        return {"items": [self.info(row) for row in rows[:24]], "next_offset": offset + 24 if len(rows) > 24 else None}

    def upload(self, env, session):
        key = env.get("HTTP_X_UPLOAD_ID", "")
        if not ID.fullmatch(key):
            raise Problem(400, "รหัสการอัปโหลดไม่ถูกต้อง")
        raw = self.body(env, MAX_UPLOAD)
        digest = hashlib.sha256(raw).hexdigest()
        with self.db() as conn:
            row = conn.execute(f"SELECT {PUBLIC_FIELDS},digest FROM images WHERE owner=? AND upload_key=?", (session["user"], key)).fetchone()
        if row:
            item = dict(row)
            if item.pop("digest") != digest:
                raise Problem(409, "รหัสอัปโหลดนี้ถูกใช้กับภาพอื่นแล้ว")
            return self.info(item)
        if not self.encoder.acquire(blocking=False):
            raise Problem(429, "กำลังประมวลผลภาพอื่น กรุณาลองอีกครั้ง")
        try:
            if shutil.disk_usage(Path(self.db_path).parent).free < 256 * 1024 * 1024:
                raise Problem(507, "พื้นที่เซิร์ฟเวอร์เหลือน้อย หยุดรับภาพชั่วคราว")
            picture, thumbnail, width, height = compress(raw)
            image_id, now = secrets.token_hex(16), int(time.time())
            with self.db() as conn:
                conn.execute("BEGIN IMMEDIATE")
                existing = conn.execute(f"SELECT {PUBLIC_FIELDS},digest FROM images WHERE owner=? AND upload_key=?", (session["user"], key)).fetchone()
                if existing:
                    result = dict(existing)
                    if result.pop("digest") != digest:
                        raise Problem(409, "รหัสอัปโหลดนี้ถูกใช้กับภาพอื่นแล้ว")
                    return self.info(result)
                used = conn.execute("SELECT COALESCE(SUM(size+thumb_size),0) FROM images").fetchone()[0]
                if used + len(picture) + len(thumbnail) > self.quota:
                    raise Problem(507, "พื้นที่ Gallery เต็ม กรุณาติดต่อผู้ดูแล")
                conn.execute("""INSERT INTO images(id,owner,upload_key,digest,width,height,size,thumb_size,created,updated,image,thumb)
                    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)""", (image_id, session["user"], key, digest, width, height, len(picture), len(thumbnail), now, now, picture, thumbnail))
                self.audit(conn, session["user"], image_id, "upload")
                row = conn.execute(f"SELECT {PUBLIC_FIELDS} FROM images WHERE id=?", (image_id,)).fetchone()
            return self.info(row)
        finally:
            self.encoder.release()

    def change(self, env, session, image_id, delete=False):
        if delete:
            values = {}
        else:
            if env.get("CONTENT_TYPE", "").split(";")[0] != "application/json":
                raise Problem(415, "ต้องส่งข้อมูลแบบ JSON")
            try:
                values = json.loads(self.body(env, 8192))
            except (ValueError, UnicodeError):
                raise Problem(400, "ข้อมูลไม่ถูกต้อง") from None
            if not isinstance(values, dict) or set(values) - {"caption", "credit", "status"}:
                raise Problem(400, "ช่องข้อมูลไม่ถูกต้อง")
        with self.db() as conn:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute(f"SELECT {PUBLIC_FIELDS},owner FROM images WHERE id=? AND owner=?", (image_id, session["user"])).fetchone()
            if row is None:
                raise Problem(404, "ไม่พบภาพที่คุณมีสิทธิ์จัดการ")
            before = dict(row)
            if delete:
                if row["status"] == "published":
                    raise Problem(409, "ถอนเผยแพร่ก่อนลบภาพ")
                conn.execute("DELETE FROM images WHERE id=?", (image_id,))
                self.audit(conn, session["user"], image_id, "delete", before)
                return {"deleted": True}
            caption, credit, status = (values.get(k, row[k]) for k in ("caption", "credit", "status"))
            if not isinstance(caption, str) or not isinstance(credit, str) or len(caption) > 1000 or len(credit) > 200:
                raise Problem(400, "คำบรรยายสูงสุด 1,000 ตัวอักษร และเครดิต 200 ตัวอักษร")
            if not isinstance(status, str) or status not in {"draft", "published", "unpublished"}:
                raise Problem(400, "สถานะไม่ถูกต้อง")
            if status == "published" and not caption.strip():
                raise Problem(400, "ใส่คำอธิบายภาพก่อนเผยแพร่")
            conn.execute("UPDATE images SET caption=?,credit=?,status=?,updated=? WHERE id=?", (caption.strip(), credit.strip(), status, int(time.time()), image_id))
            self.audit(conn, session["user"], image_id, "update", {"before": before, "after": {"caption": caption.strip(), "credit": credit.strip(), "status": status}})
            return self.info(conn.execute(f"SELECT {PUBLIC_FIELDS} FROM images WHERE id=?", (image_id,)).fetchone())

    def route(self, env):
        path, method = env.get("PATH_INFO", ""), env["REQUEST_METHOD"]
        headers = []
        if path.startswith("/api/control/"):
            return self.control_route(env)
        if path == PREFIX + "/auth/login" and method == "GET":
            self.rate("oauth:" + env.get("REMOTE_ADDR", ""), 20)
            state = secrets.token_urlsafe(32)
            target = parse_qs(env.get("QUERY_STRING", "")).get("next", ["gallery"])[0]
            target = "admin" if target == "admin" else "gallery"
            # Prefix is part of the random state, protected by the OAuth cookie.
            state = target + "." + state
            with self.lock:
                self.states = {k: v for k, v in self.states.items() if v > time.time()}
                if len(self.states) >= 256:
                    raise Problem(429, "กรุณาลองเข้าสู่ระบบใหม่ภายหลัง")
                self.states[state] = time.time() + 600
            query = urlencode({"client_id": self.client, "response_type": "code", "scope": "identify guilds.members.read", "state": state, "redirect_uri": self.origin + PREFIX + "/auth/callback"})
            return 302, b"", [self.cookie(OAUTH_COOKIE, state, 600), ("Location", "https://discord.com/oauth2/authorize?" + query)]
        if path == PREFIX + "/auth/callback" and method == "GET":
            query = parse_qs(env.get("QUERY_STRING", ""))
            state = query.get("state", [""])[0]
            if not state or not secrets.compare_digest(state, self.cookies(env).get(OAUTH_COOKIE, "")):
                raise Problem(403, "การเข้าสู่ระบบไม่ถูกต้อง กรุณาเริ่มใหม่")
            with self.lock:
                expiry = self.states.pop(state, 0)
            if expiry < time.time() or "code" not in query or "error" in query:
                raise Problem(403, "การเข้าสู่ระบบหมดอายุหรือถูกยกเลิก กรุณาเริ่มใหม่")
            auth = self.discord("oauth2/token", form={"grant_type": "authorization_code", "code": query["code"][0], "redirect_uri": self.origin + PREFIX + "/auth/callback", "client_id": self.client, "client_secret": self.secret})
            token = auth["access_token"]
            user = self.discord("users/@me", token=token)["id"]
            admin = state.startswith("admin.")
            self.authorize(token, user, gallery=not admin)
            if admin:
                status, payload = self.control("GET", "/control/session", user)
                if status != 200:
                    raise Problem(status, payload.get("error", "ตรวจสอบสิทธิ์ไม่สำเร็จ"))
            lifetime = max(1, min(8 * 3600, int(auth["expires_in"])))
            sid = secrets.token_urlsafe(32)
            with self.lock:
                self.sessions = {k: v for k, v in self.sessions.items() if v["expires"] > time.time()}
                if len(self.sessions) >= 256:
                    raise Problem(503, "จำนวนผู้ใช้ชั่วคราวเต็ม กรุณาลองภายหลัง")
                old_sid = self.cookies(env).get(COOKIE, "")
                self.sessions.pop(old_sid, None)
                self.sessions[sid] = {"token": token, "user": user, "csrf": secrets.token_urlsafe(32), "expires": time.time() + lifetime, "checked": time.time(), "gallery_authorized": not admin}
            return 302, b"", [self.cookie(COOKIE, sid, lifetime), self.cookie(OAUTH_COOKIE, "", 0), ("Location", "/admin.html" if admin else "/gallery-admin.html")]
        if path == PREFIX + "/public" and method in {"GET", "HEAD"}:
            return 200, self.listing(env), headers
        media = re.fullmatch(re.escape(PREFIX) + r"/media/([a-f0-9]{32})/(image|thumb)", path)
        if media and method in {"GET", "HEAD"}:
            image_id, variant = media.groups()
            with self.db() as conn:
                # Status is read before bytes, in one read transaction, on every request.
                conn.execute("BEGIN")
                row = conn.execute("SELECT owner,status FROM images WHERE id=?", (image_id,)).fetchone()
                if row is None:
                    raise Problem(404, "ไม่พบภาพ")
                if row["status"] != "published":
                    try:
                        session = self.session(env)
                    except Problem:
                        raise Problem(404, "ไม่พบภาพ") from None
                    if row["owner"] != session["user"]:
                        raise Problem(404, "ไม่พบภาพ")
                body = conn.execute(f"SELECT {variant} FROM images WHERE id=?", (image_id,)).fetchone()[0]
            return 200, body, [("Content-Type", "image/webp")]
        if path == PREFIX + "/session" and method == "GET":
            session = self.session(env)
            return 200, {"csrf": session["csrf"], "expires": session["expires"]}, headers
        if path == PREFIX + "/logout" and method == "POST":
            # Local logout must remain possible when Discord is offline or a role is removed.
            sid = self.cookies(env).get(COOKIE, "")
            with self.lock:
                session = self.sessions.get(sid)
                if env.get("HTTP_ORIGIN") != self.origin or not session or not secrets.compare_digest(env.get("HTTP_X_CSRF_TOKEN", ""), session["csrf"]):
                    raise Problem(403, "คำขอไม่ถูกต้อง")
                self.sessions.pop(sid, None)
            return 200, {"logged_out": True}, [self.cookie(COOKIE, "", 0)]
        if path == PREFIX + "/mine" and method == "GET":
            return 200, self.listing(env, self.session(env)["user"]), headers
        if path == PREFIX + "/images" and method == "POST":
            return 201, self.upload(env, self.session(env, write=True)), headers
        change = re.fullmatch(re.escape(PREFIX) + r"/images/([a-f0-9]{32})", path)
        if change and method in {"POST", "DELETE"}:
            return 200, self.change(env, self.session(env, write=True), change[1], method == "DELETE"), headers
        raise Problem(404, "ไม่พบรายการ")

    def __call__(self, env, start_response):
        try:
            status, body, headers = self.route(env)
        except Problem as exc:
            status, body, headers = exc.status, {"error": exc.message}, []
            if exc.retry_after is not None:
                headers.append(("Retry-After", str(exc.retry_after)))
        except Exception:
            # Do not log OAuth codes, tokens, request bodies or raw exception payloads.
            LOG.error("Gallery request failed; check storage/configuration and retry")
            status, body, headers = 503, {"error": "Gallery ไม่พร้อมใช้งานชั่วคราว"}, []
        if not isinstance(body, bytes):
            body = json.dumps(body, ensure_ascii=False).encode()
            headers.append(("Content-Type", "application/json; charset=utf-8"))
        headers.extend([("Content-Length", str(len(body))), ("Cache-Control", "no-store"), ("X-Content-Type-Options", "nosniff"), ("Referrer-Policy", "no-referrer"), ("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")])
        if status == 429 and not any(key == "Retry-After" for key, _ in headers):
            headers.append(("Retry-After", "60"))
        from http import HTTPStatus
        start_response(f"{status} {HTTPStatus(status).phrase}", headers)
        return [b"" if env["REQUEST_METHOD"] == "HEAD" else body]


def create_app():
    return Gallery(os.environ["GALLERY_DB"], os.environ["GALLERY_ORIGIN"],
                   os.environ["GALLERY_GUILD_ID"], os.environ["GALLERY_CLIENT_ID"],
                   os.environ["GALLERY_CLIENT_SECRET"],
                   quota=int(os.environ.get("GALLERY_QUOTA_BYTES", str(512 * 1024 * 1024))))
