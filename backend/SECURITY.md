# Backend Security Boundaries

Publication additions retain this read-only boundary. Every media GET/HEAD checks
the current approved catalog. Pausing an article revokes its previous media URLs.
There is no static media alias or public write endpoint. PDF responses download;
HTML/SVG/Word uploads are not supported. Private drafts, full audit records and
member data stay outside the webroot and outside the backend's readable paths.
All public catalog/media responses are no-store. The Nginx fallback must read the
same runtime catalog with open-file caching and conditional responses disabled.

The public frontend is static and the deployed backend is deliberately read-only. Any additional backend capability increases attack surface and must preserve this boundary.

## Baseline rule

Public frontend code and public JSON must contain only information that is safe for any visitor to see.

Do not expose credentials, private service addresses, internal control-plane details, raw databases, or admin-only identifiers through public API responses.

## Public endpoints

Public endpoints may return high-level service information such as:

```json
{
  "summary": "Online",
  "updated_at": "2026-06-13T14:40:00Z",
  "services": [
    {
      "label": "Minecraft Java",
      "status": "online",
      "detail": "Use dusit.dyn.mk after approval."
    }
  ]
}
```

Public endpoints must not return:

```text
private network addresses
service credentials
raw database rows
admin-only URLs
full user records
moderation notes
approval answers
```

## Admin endpoints

Admin endpoints are not part of the deployed public backend.

Before any admin endpoint is deployed, require:

```text
authentication
role-based authorization
rate limiting
audit logging
safe error handling
clear rollback procedure
```

Before any write action is deployed, additionally require:

```text
CSRF protection or signed action tokens
idempotency where possible
manual recovery path
explicit operator confirmation for sensitive actions
```

## Deployed read-only surface

The only approved public API routes are:

```text
/api/health
/api/public/status
/api/public/news
```

Possible later protected routes:

```text
/api/admin/approval-summary
/api/admin/audit-log
```

Write actions such as approvals, rejections, role grants, and whitelist changes must remain out of scope until the security model is implemented and reviewed.

## Deployment boundary

This `backend/` folder is intentionally excluded from the static website deploy path. Backend source is deployed separately as `dusit-web-backend.service` and is exposed only through exact Nginx routes.

Keep its logs, health check, rollback path, service account, and Nginx routing separate from the public webroot.
