"""Protected gateway tests: real sessions/CSRF, stubbed private bot responses."""
import io
import json
import tempfile
import time
import unittest
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from unittest.mock import Mock, patch

from backend.gallery.app import Gallery, COOKIE, OAUTH_COOKIE
from backend.control_proxy import control_request

USER = "123456789012345678"
ORIGIN = "https://control.example"


class ControlGatewayTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.control = Mock(return_value=(200, {"items": []}))
        self.telecom = False
        self.app = Gallery(Path(self.temp.name) / "gallery.sqlite3", ORIGIN,
                           "222222222222222222", "333333333333333333", "test-secret",
                           discord=self.discord, control=self.control)
        self.sid = "test-session"
        self.app.sessions[self.sid] = {
            "user": USER, "token": "test-oauth", "csrf": "test-csrf",
            "expires": time.time() + 3600, "checked": time.time(), "gallery_authorized": False}

    def tearDown(self):
        self.temp.cleanup()

    def discord(self, path, **kwargs):
        if path == "oauth2/token":
            return {"access_token": "test-oauth", "expires_in": 3600}
        if path == "users/@me":
            return {"id": USER}
        return {"user": {"id": USER}, "roles": [self.app.role] if self.telecom else []}

    def request(self, path, method="GET", body=None, auth=True, **headers):
        parts = urlsplit(path)
        raw = json.dumps(body).encode() if body is not None else b""
        env = {"PATH_INFO": parts.path, "QUERY_STRING": parts.query,
               "REQUEST_METHOD": method, "wsgi.input": io.BytesIO(raw),
               "CONTENT_LENGTH": str(len(raw)), "HTTP_ORIGIN": ORIGIN,
               "HTTP_X_CSRF_TOKEN": "test-csrf", "REMOTE_ADDR": "127.0.0.1"}
        if auth:
            env["HTTP_COOKIE"] = COOKIE + "=" + self.sid
        env.update(headers)
        meta = {}
        def start(status, response_headers):
            meta.update(code=int(status.split()[0]), headers=dict(response_headers))
        data = b"".join(self.app(env, start))
        return meta["code"], json.loads(data) if data else {}, meta["headers"]

    def test_session_required_before_upstream_reads_and_writes(self):
        for path, method in [("/api/control/requests/whitelist", "GET"),
                             ("/api/control/builder/1/approve", "POST")]:
            self.assertEqual(self.request(path, method, {}, auth=False)[0], 401)
        self.control.assert_not_called()

    def test_csrf_and_origin_required_before_any_decision(self):
        for headers in [{"HTTP_X_CSRF_TOKEN": "forged"}, {"HTTP_ORIGIN": "https://evil.example"},
                        {"HTTP_ORIGIN": ""}]:
            self.assertEqual(self.request("/api/control/whitelist/1/approve", "POST", {}, **headers)[0], 403)
        self.control.assert_not_called()

    def test_actor_is_session_identity_and_untrusted_fields_are_discarded(self):
        self.control.return_value = 200, {"success": True}
        self.assertEqual(self.request("/api/control/whitelist/1/approve", "POST",
            {"note": "reviewed", "decided_by": "999", "decided_by_discord_id": "999"})[0], 200)
        self.control.assert_called_once_with("POST", "/control/whitelist/1/approve", USER, {"note": "reviewed"})

    def test_approver_session_does_not_grant_gallery_permission(self):
        self.control.return_value = 200, {"can_approve": True}
        code, body, _ = self.request("/api/control/session")
        self.assertEqual(code, 200)
        self.assertEqual(body["csrf"], "test-csrf")
        self.assertEqual(self.request("/api/gallery/session")[0], 403)
        self.assertEqual(self.request("/api/gallery/images", "POST", {})[0], 403)

    def test_login_returns_to_admin_for_approver_without_telecom(self):
        self.control.return_value = 200, {"can_approve": True}
        code, _, headers = self.request("/api/gallery/auth/login?next=admin", auth=False)
        self.assertEqual(code, 302)
        state = parse_qs(urlsplit(headers["Location"]).query)["state"][0]
        code, _, headers = self.request("/api/gallery/auth/callback?state=" + state + "&code=test",
            auth=False, HTTP_COOKIE=OAUTH_COOKIE + "=" + state)
        self.assertEqual((code, headers["Location"]), (302, "/admin.html"))

    def test_bot_denial_and_outage_are_not_empty_success(self):
        for status in [403, 409, 503]:
            self.control.return_value = status, {"error": "bot-failure"}
            code, body, headers = self.request("/api/control/requests/builder")
            self.assertEqual((code, body["error"]), (status, "bot-failure"))
            self.assertEqual(headers["Cache-Control"], "no-store")

    def test_payload_routes_and_rate_are_bounded(self):
        for body in [[], {"note": 42}, {"note": "x" * 1001}]:
            self.assertEqual(self.request("/api/control/builder/1/reject", "POST", body)[0], 400)
        self.assertEqual(self.request("/api/control/not-a-route")[0], 404)
        self.app.rates.clear()
        for _ in range(60):
            self.assertEqual(self.request("/api/control/requests/whitelist")[0], 200)
        self.assertEqual(self.request("/api/control/requests/whitelist")[0], 429)

    def test_upstream_token_stays_private_and_failures_are_sanitized(self):
        with patch.dict("os.environ", {"CONTROL_API_TOKEN": "test-private"}, clear=False), \
             patch("backend.control_proxy.http.client.HTTPConnection") as connection:
            upstream = connection.return_value
            upstream.getresponse.return_value.status = 200
            upstream.getresponse.return_value.read.return_value = b'{"items":[]}'
            self.assertEqual(control_request("GET", "/control/session", USER), (200, {"items": []}))
            self.assertEqual(upstream.request.call_args.kwargs["headers"]["X-Discord-User-ID"], USER)
            upstream.request.side_effect = OSError("private internal details")
            status, payload = control_request("GET", "/control/session", USER)
            self.assertEqual(status, 503)
            self.assertNotIn("private internal", payload["error"])
