# Dusitchintana Official Website

Official website for the Dusitchintana student-run Minecraft build server.

Production has two deliberately small layers:

- A static public frontend served by Nginx.
- A separate read-only Python backend for the three approved public API routes.

The current frontend is intentionally simple:

```text
index.html
css/style.css
js/main.js
data/news.json
data/status.json
privacy.html
terms.html
backend/
.github/workflows/deploy.yml
```

## Design direction

Keep the current IBM Carbon-inspired visual language:

- Use IBM Plex Sans.
- Use the existing `--cds-*` design tokens in `css/style.css`.
- Prefer black, white, gray, and Carbon blue accents.
- Prefer rectangular tiles/buttons over rounded game-style UI.
- Add new sections using the existing `container`, `grid`, `card`, `step-tile`, `btn`, and `fade-in-section` patterns.
- Do not introduce a frontend framework unless there is a clear reason.

## Editing news

Public news is stored in:

```text
data/news.json
```

Each item should use this shape:

```json
{
  "id": 1,
  "title": "Server Relaunch",
  "date": "2026-06-01",
  "content": "Dusitchintana has been updated with new builds and improved performance."
}
```

Rules:

- Keep `id` unique.
- Use ISO dates: `YYYY-MM-DD`.
- Keep `content` plain text. Do not add HTML or JavaScript.
- The frontend renders news with DOM APIs and `textContent`, so news content is treated as text.

## Local test

From the repository root, run a tiny static server:

```bash
python3 -m http.server 8080
```

Open:

```text
http://127.0.0.1:8080/
```

Check:

- Home page loads.
- CSS loads.
- Latest News loads from `data/news.json`.
- Read More / Show Less works.
- Privacy Policy and Terms of Service links work.
- A stale status snapshot is clearly labelled as unverified.

Do not test by opening `index.html` directly from the filesystem if you are checking `fetch('data/news.json')`; browser file-mode restrictions may block the request.

Validate the repository data and backend before opening a pull request:

```bash
python3 backend/validate_public_data.py
python3 -m unittest backend/test_app.py
node --check js/main.js
```

## Production topology and deployment

Pushes and pull requests targeting `main` run validation only. Production deployment is manual through `workflow_dispatch` and requires selecting `DEPLOY`.

Deployment target:

```text
/var/www/dusit-official
```

Expected repository secrets:

```text
DUSIT_DEPLOY_HOST
DUSIT_DEPLOY_USER
DUSIT_DEPLOY_SSH_KEY
```

The workflow connects with the configured deploy identity and explicitly runs `sudo -n /usr/local/sbin/dusit-web-deploy`. A password prompt or a failed server-side deploy makes the workflow fail instead of reporting a false success. The deploy identity and sudo policy should be restricted to this exact command on the server. The server-side implementation is maintained in `kavin-chaiyasena/dusit-server-stack` as `ops/pelican/dusit-web-deploy`. It backs up the current webroot, clones the latest `main`, validates it, and syncs only public static files. Repository files and `backend/` are excluded from the public webroot.

The backend runs separately as `dusit-web-backend.service` behind exact Nginx routes:

```text
/api/health
/api/public/status
/api/public/news
```

The production service reads public JSON from `/var/www/dusit-official/data`, keeping the API and static fallback on one public-data source after the runtime service configuration is updated.

## Security rules

Never commit:

- Discord bot tokens
- Pelican API tokens
- RCON passwords
- SSH private keys
- `.env` files
- SQLite/database files
- Internal IP allowlists or private infrastructure details

Keep public JavaScript public-safe. Anything in frontend code can be read by anyone visiting the site.

## Backend boundary

The deployed backend is public and read-only. Future Discord OAuth, admin panels, whitelist actions, or bot/database integration must be designed as a separate protected backend surface first.

Do not add write actions such as approve/reject, role changes, or whitelist changes until these exist:

- Authentication
- Role-based permissions
- CSRF protection or signed action tokens
- Rate limiting
- Audit log
- Manual rollback path

## Branch workflow

Use a branch and pull request for changes:

```text
main
└── website/<short-change-name>
```

Recommended PR checklist:

- Static files only unless backend work is explicitly scoped.
- No secrets in diff.
- `backend/validate_public_data.py` passes.
- Backend smoke tests pass.
- JavaScript syntax check passes.
- Privacy/terms still match the actual server process.
- Local static test passes.

The intended `main` protection settings are:

- Require a pull request before merging.
- Require the `Validate static site` check.
- Block force pushes and branch deletion.
- Keep production deployment manual.
