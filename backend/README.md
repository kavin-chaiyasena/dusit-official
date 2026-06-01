# Dusitchintana Backend Scaffold

This folder is a **backend planning scaffold** for systems that existed in the earlier website/dashboard experiment.

It is intentionally not wired into the current frontend and is not deployed by the current static-site workflow. The goal is to give the frontend developer a clean backend contract to review before deciding how to integrate it into the website.

## Current production frontend

The current website is a static site served from:

```text
/var/www/dusit-official
```

The repository currently contains:

```text
index.html
css/style.css
js/main.js
data/news.json
.github/workflows/deploy.yml
```

## Backend systems we may want later

The previous website experiment included these backend-like pieces:

1. Public-safe status JSON
   - Website online/offline summary
   - Minecraft Java/Bedrock public availability
   - Control-plane summary without exposing internal secrets

2. Protected admin request view
   - Read-only approval/request summary
   - Data source was the Dusit Approval Bot SQLite datastore
   - No approve/reject buttons yet

3. Future admin workflow
   - Request review
   - Question editor
   - Audit log
   - Settings page
   - Write actions only after authentication, authorization, CSRF protection, and audit logging are designed

## Important boundaries

This backend scaffold must not expose:

- Discord bot token
- Pelican API token
- SSH key or deploy key
- RCON password
- Internal IPs or container addresses
- Raw Discord user IDs unless explicitly needed and access-controlled
- Admin panel URL details beyond what is already public

## Recommended architecture

Keep the public website static. Add a backend only for dynamic data.

```text
Frontend static site
  ↓ fetch()
Backend API
  ↓ read-only queries first
Server-side data sources
```

Initial backend should be **read-only**.

Write actions such as approve/reject/build-role changes should wait until these exist:

- Login/authentication
- Role-based permissions
- CSRF protection or signed action tokens
- Rate limiting
- Audit log
- Manual rollback path

## Suggested API groups

```text
/api/health
/api/public/status
/api/public/news
/api/admin/approval-summary
/api/admin/audit-log
```

See `backend/api/openapi.yaml` for a draft API contract.

## Suggested integration order

1. Frontend keeps using static files.
2. Dev reviews backend contract.
3. Add `/api/public/status` first.
4. Add protected admin read-only endpoints.
5. Only later add write actions.

## Deployment note

The current GitHub Actions deployment only syncs static files to the web root. If this backend becomes real, it should be deployed as a separate service, for example:

```text
dusit-web-backend.service
```

Do not mix long-running backend code into the static Nginx document root without a clear deploy plan.
