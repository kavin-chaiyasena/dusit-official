# Dusitchintana Read-only Backend

This folder contains the source, contract, tests, and service template for the public read-only backend currently used by the Dusitchintana website.

## Production boundary

The static frontend is served from:

```text
/var/www/dusit-official
```

The backend runs separately as:

```text
dusit-web-backend.service
127.0.0.1:8081
```

Nginx exposes only these exact public routes:

```text
/api/health
/api/public/status
/api/public/news
/api/public/catalog
/api/public/changelog
/api/public/media/<publication_id>/<attachment_id>
```

All other `/api/` routes return `404`. Non-GET/HEAD requests to approved routes return `405` at Nginx.

The static deploy excludes `backend/`. Backend source and service configuration therefore require their own controlled deployment and verification; a normal static-site deploy must not silently replace the running backend.

## Public data source

`backend/app.py` reads public JSON from `DUSIT_PUBLIC_DATA_DIR` when configured. Production should use:

```text
DUSIT_PUBLIC_DATA_DIR=/var/www/dusit-official/data
```

Status retains that data source. News/changelog instead read the approved runtime
catalog from `DUSIT_PUBLICATIONS_ROOT=/var/lib/dusit-publications`, at
`public/catalog.json`. Nginx's exact `/data/publications.json` alias reads the same
atomic file; it must never point at a second writable news source. Media requests
check current publication membership and read only hashed files under `media/`.
The public process cannot access the bot's private source/audit database.
Local development defaults to the empty `data/publications.json` seed.

`data/status.json` is currently a manual snapshot, not live monitoring. The frontend marks it unverified after its configured freshness window expires.

## Local run and tests

From the repository root:

```bash
python3 backend/validate_public_data.py
python3 -m unittest discover -s backend -p 'test_*.py'
python3 backend/app.py
```

Default local address:

```text
http://127.0.0.1:8081
```

Useful checks:

```bash
curl -s http://127.0.0.1:8081/api/health | python3 -m json.tool
curl -s http://127.0.0.1:8081/api/public/status | python3 -m json.tool
curl -s http://127.0.0.1:8081/api/public/news | python3 -m json.tool
```

## Write boundary

The public backend must remain read-only. Do not add approval, rejection, role, whitelist, question-editor, or settings writes here.

Before any protected admin surface is deployed, require authentication, role-based authorization, rate limiting, audit logging, safe error handling, and a rollback procedure. Write actions additionally require CSRF protection or signed action tokens, idempotency where practical, and a manual recovery path.
