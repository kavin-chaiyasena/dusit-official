# Dusitchintana Official Website

Official website for the Dusitchintana student-run Minecraft build server.

Production has two deliberately small layers:

- A static public frontend served by Nginx.
- A separate read-only Python backend for the approved catalog, status and media routes.

The current frontend is intentionally simple:

```text
index.html
css/style.css
js/main.js
data/news.json
data/status.json
declaration.html
privacy.html
terms.html
backend/
.github/workflows/deploy.yml
```

## Design direction

The public website uses the **community portal** language in `css/portal.css`:

- A formal community masthead, utility bar, news board, article sidebar and
  legal-document layout modelled on a civic portal.
- Kanit for Thai body text; Press Start 2P only for small labels and step
  numbers, never for long paragraphs.
- Navy, paper, muted blue-grey and signature red, with grass/dirt rules,
  item-slot image frames and pixel labels as the Minecraft accent.
- Build screenshots are content (hero, gallery, article media), not a
  full-screen wallpaper. This keeps them sharp and readable.
- Keep the public pages on `css/portal.css`. The protected admin console keeps
  its own dark control-room styles in `css/mc-theme.css` and
  `css/admin-control.css`.
- Add new public sections with the existing `wrap`, `panel`, `nsw-button`,
  `body-layout`, `sidebar` and `publication-card` patterns.
- Do not introduce a frontend framework unless there is a clear reason.

## Editing news

Publish through the Discord bot’s **Apps → Publish to website** action or `/news`
commands. Editors can select their own or another member’s messages, combine parts,
include selected thread supplements and attach PDF/PNG/JPEG documents. Optional
metadata triggers fill fields while keeping original content intact.

News is an approved snapshot, with draft/review/revision/withdrawal controls.
Do not edit `data/news.json` to publish real news; it is an empty legacy seed.
Runtime catalog: `/var/lib/dusit-publications/public/catalog.json`. Source and
installation instructions are in the stack repository’s `docs/WEBSITE_PUBLICATIONS.md`.


## Gallery editing

The separate `gallery.html` page keeps the original screenshots and loads new
published images from a protected Gallery service. The homepage links to it. Open **จัดการภาพ** to sign in with
Discord. The exact DusitTelecom role `1348676163811410001` can upload, preview,
publish, edit and withdraw its members' own images. The website does not grant
access merely because another role is higher in Discord's hierarchy.

New uploads are stored only as compressed WebP (longest edge 2560 px, quality 85)
plus a 480 px thumbnail. Users must keep their own originals. No image is published
until its uploader explicitly confirms it. Existing static screenshots are unchanged.

See [Gallery installation and recovery](backend/gallery/README.md) before deploying:
the static-site workflow alone does **not** install the OAuth/upload service.
Backend installation, role/OAuth verification and Nginx routing are manual gates.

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
- News/Changelog load `/api/public/catalog` with `/data/publications.json` fallback.
- Read More / Show Less works.
- Privacy Policy and Terms of Service links work.
- Declaration is available from the primary navigation on every public page.
- Status is live-checked in the browser every 30 seconds against public services:
  `mcsrvstat.us` for Minecraft Java/Bedrock, the Discord invite API, and a
  same-origin `api/health` call. Timestamps, note and aggregate summary are
  replaced with live values when at least one check is conclusive; otherwise
  the static snapshot is shown unchanged.
- A stale status snapshot is clearly labelled as unverified.

Do not test by opening `index.html` directly from the filesystem if you are checking publication data requests; browser file-mode restrictions may block the request.

Validate the repository data and backend before opening a pull request:

```bash
python3 backend/validate_public_data.py
python3 -m pip install -r backend/gallery/requirements.txt
python3 -m unittest discover -s backend -p 'test_*.py'
npm ci --prefix tests
node --test tests/publications.test.cjs tests/gallery.test.cjs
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
/api/public/catalog
/api/public/changelog
/api/public/media/<publication_id>/<attachment_id>
```

Status reads `/var/www/dusit-official/data`. Publications read `/var/lib/dusit-publications/public/catalog.json`; Nginx serves that same catalog as the fallback. The backend checks catalog membership before every media response. Runtime news/media survive static deployment. Install the companion runtime changes before activating the bot feature.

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

The protected approval dashboard is available at `/admin.html` (also
`/dashboard.html`). It uses the existing Discord OAuth session and delegates
decisions to the bot, which checks the exact `ADMIN_ROLE_ID` used by Discord
commands. DusitTelecom alone does not grant approval permission. Gallery writes
still require the exact DusitTelecom role and image ownership.

See [Control dashboard deployment and recovery](backend/CONTROL_DASHBOARD.md).
Static deployment alone does not install or activate this gateway.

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
