"""Private upstream client. Only the authenticated Gallery WSGI app calls this."""
from __future__ import annotations

import http.client
import json
import os


def control_request(method, path, actor, body=None):
    token = os.environ.get("CONTROL_API_TOKEN", "")
    if not token:
        return 503, {"error": "ยังไม่ได้ตั้งค่าการเชื่อมต่อ Approval Bot"}
    headers = {"Authorization": "Bearer " + token, "X-Discord-User-ID": str(actor)}
    raw = None if body is None else json.dumps(body, ensure_ascii=False).encode()
    if raw is not None:
        headers["Content-Type"] = "application/json"
    # The target is deliberately fixed to loopback; never use a browser-supplied URL.
    connection = http.client.HTTPConnection(
        "127.0.0.1", int(os.environ.get("CONTROL_API_PORT", "8090")), timeout=55)
    try:
        connection.request(method, path, body=raw, headers=headers)
        response = connection.getresponse()
        data = response.read(2 * 1024 * 1024 + 1)
        if len(data) > 2 * 1024 * 1024:
            raise ValueError("Response too large")
        payload = json.loads(data)
        if not isinstance(payload, dict):
            raise ValueError("Invalid response")
        if response.status == 401:
            return 503, {"error": "การตั้งค่าเชื่อมต่อ Approval Bot ไม่ตรงกัน"}
        return response.status, payload
    except (OSError, ValueError, http.client.HTTPException):
        return 503, {"error": "ติดต่อ Approval Bot ไม่สำเร็จ กรุณารีเฟรชตรวจสถานะก่อนทำรายการซ้ำ"}
    finally:
        connection.close()
