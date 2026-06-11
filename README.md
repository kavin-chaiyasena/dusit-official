# Dusitchintana Official Website

Static official website for the Dusitchintana student-run Minecraft build server.

The current frontend is intentionally simple:

```text
index.html
css/style.css
js/main.js
data/news.json
privacy.html
terms.html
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

Do not test by opening `index.html` directly from the filesystem if you are checking `fetch('data/news.json')`; browser file-mode restrictions may block the request.

## Deployment

The GitHub Actions workflow deploys only on pushes to `main` or manual `workflow_dispatch`.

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

The deployment workflow syncs static files to the server and excludes repository/admin-only files such as `.git`, `.github`, and `README.md`.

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

This repo currently serves a static website. Future Discord OAuth, admin panels, whitelist actions, or bot/database integration must be designed as backend work first.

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
- News JSON is valid.
- Privacy/terms still match the actual server process.
- Local static test passes.
