# Backend Security Boundaries

This document defines what the future backend must not do by accident.

## Baseline rule

The current public website is static and safe by default. Any backend added later increases the attack surface, so it should start read-only.

## Do not expose secrets

Never expose these to frontend JavaScript, public JSON, logs, or GitHub:

- Discord bot token
- Pelican API token
- GitHub deploy key or private key
- RCON password
- SSH private key
- `.env` files
- Internal hostnames or private IP addresses
- Database files

## Public endpoints

Public endpoints must return only public-safe information.

Allowed examples:

```json
{
  "minecraft_java": "online",
  "website": "online",
  "updated_at": "2026-06-01T00:00:00Z"
}
```

Avoid examples:

```json
{
  "internal_ip": "172.18.0.5",
  "pelican_token": "...",
  "rcon_password": "..."
}
```

## Admin endpoints

Admin endpoints must require authentication before deployment.

Minimum requirements before write actions:

- Login/authentication
- Role-based permission checks
- CSRF protection or signed action tokens
- Rate limiting
- Audit log for every action
- Clear rollback/manual recovery path

## Read-only first

Recommended first backend release:

```text
/api/health
/api/public/status
/api/public/news
```

Recommended second release:

```text
/api/admin/approval-summary
/api/admin/audit-log
```

Write actions should be a later release only.

## GitHub repository note

This backend folder is a planning scaffold. It should not be auto-deployed until the team explicitly decides the backend runtime, service name, port, auth model, and Nginx routing.
