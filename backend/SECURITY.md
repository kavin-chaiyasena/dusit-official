# Backend Security Boundaries

The current website is static and low-risk by default. A backend increases attack surface, so the first backend release must be read-only.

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

Admin endpoints are not part of the first backend release.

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

## Read-only first

Recommended first release:

```text
/api/health
/api/public/status
/api/public/news
```

Recommended later release:

```text
/api/admin/approval-summary
/api/admin/audit-log
```

Write actions such as approvals, rejections, role grants, and whitelist changes must remain out of scope until the security model is implemented and reviewed.

## Deployment boundary

This `backend/` folder is not currently deployed. It is intentionally excluded from the static website deploy path.

When a backend becomes real, deploy it as a separate service with its own logs, health check, rollback path, and Nginx route.
