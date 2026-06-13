# Dusitchintana Backend Plan

This folder is a planning scaffold for a future Dusitchintana website backend.

The current production website remains a static site. The frontend already reads public JSON files such as:

```text
data/news.json
data/status.json
```

The next backend step should keep that same public-safe shape, but generate or serve the data from a controlled backend service.

## Current production boundary

The production webroot is:

```text
/var/www/dusit-official
```

The production deploy script syncs static files into the webroot and intentionally excludes this folder:

```text
backend/
```

That means this folder is source documentation and local prototype code only until a backend runtime is explicitly designed.

## Phase 4 goal

Phase 4 is read-only backend design and local-only backend prototyping.

Allowed first targets:

```text
/api/health
/api/public/status
/api/public/news
```

Not allowed in the first backend release:

```text
approve/reject actions
role changes
whitelist changes
question editor writes
admin settings writes
```

## Local prototype

`backend/app.py` is a dependency-free Python prototype. It serves read-only API responses from the existing static JSON files.

Run from the repository root:

```bash
python3 backend/app.py
```

Default bind address:

```text
127.0.0.1:8081
```

Local checks:

```bash
curl -s http://127.0.0.1:8081/api/health | python3 -m json.tool
curl -s http://127.0.0.1:8081/api/public/status | python3 -m json.tool
curl -s http://127.0.0.1:8081/api/public/news | python3 -m json.tool
```

Run smoke tests:

```bash
python3 -m unittest backend/test_app.py
```

This local prototype must not be exposed publicly until a service file, Nginx route, logs, health checks, and rollback path are ready.

## Recommended architecture

```text
Static frontend
  -> fetch public JSON or read-only API
Backend service
  -> read-only public-safe checks first
Server-side data sources
```

The backend should be a separate service, not mixed into the static webroot.

Suggested future service name:

```text
dusit-web-backend.service
```

Suggested future Nginx route:

```text
/api/ -> localhost backend service
```

Do not add that route until the backend service, auth model, deployment path, logs, and rollback plan are ready.

## Public status contract

The current static `data/status.json` shape is the baseline public contract. A backend `/api/public/status` should return compatible public-safe data so the frontend can migrate without a redesign.

Minimum fields:

```json
{
  "updated_at": "2026-06-13T14:40:00Z",
  "summary": "Online",
  "note": "Public-safe status snapshot.",
  "services": []
}
```

## Integration order

1. Keep the current static site working.
2. Keep `data/status.json` as fallback.
3. Build `/api/health` first.
4. Build `/api/public/status` second.
5. Test the backend locally only.
6. Add a systemd service only after local tests pass.
7. Add Nginx `/api` routing only after the service is stable.
8. Point frontend to the API only after the API is stable.
9. Add protected read-only admin endpoints later.
10. Add write actions only after authentication, authorization, rate limits, audit logs, and rollback are designed.
