# Gallery: protected upload, compressed previews, explicit publication

## Scope and boundaries

Gallery is a separate public `gallery.html` page, linked in the main navigation
and from homepage `#builds`. The homepage does not fetch or embed gallery images.
Editing remains in `gallery-admin.html`.
The three original Git-managed screenshots are preserved;
they are not silently imported, recompressed or made editable by the new panel.
No framework migration, new albums, CMS, bot token, PR merge or live deployment.
`backend/app.py` and its read-only publication routes are unchanged.

A separate WSGI service owns `/api/gallery/*`. Its public routes only read
published records; authenticated write routes check the exact DusitTelecom role
`1348676163811410001` in the configured guild. Higher Discord role positions and
Administrator permission do not implicitly grant Gallery access. There is no
web superadmin bypass: every editor can manage only their own records.

## Editor workflow

1. Open **จัดการภาพ** on the Gallery page and log in through Discord.
2. Select 1–10 static JPEG, PNG or WebP files (20 MiB and 24 megapixels per file).
3. Files upload sequentially. Each success is saved as a private draft. Failed
   items retain their upload IDs for retry within the open tab, avoiding duplicate
   records after a lost response. Changing the selection starts a new batch.
4. Click the thumbnail to inspect the actual compressed image in a new tab.
5. Add a description (required for publishing, also used as alt text) and optional
   photographer/creator credit. Upload identity is not automatically public credit.
6. Click **เผยแพร่ภาพ**; no second approver is required. Metadata edits do not
   touch/recompress image bytes. Withdrawal removes the image from public listing
   and makes new unauthenticated requests to its media URLs return 404.
7. Drafts/withdrawn images can be permanently deleted after an explicit confirmation.
   Published images must first be withdrawn. Deletion is not undoable through the
   panel; a private backup may still contain an older copy.

Private previews require the owner's valid session. Public metadata never exposes
owner IDs, OAuth tokens, upload hashes or audit records. All API/media responses
are `no-store`; there are no public filesystem aliases for gallery media. Already
downloaded files, in-flight responses and copies made by visitors cannot be revoked.

## Image policy and storage

- Main WebP: longest edge <= 2560 px, quality 85, method 4, no upscaling.
- Thumbnail WebP: longest edge <= 480 px, quality 75, method 4.
- Orientation is applied before EXIF/GPS/XMP are removed. Only normalized raster
  data persists, never original files. Users must retain their own originals.
- Animated files, SVG, HEIC and malformed raster inputs are rejected.
- One decoder runs at a time; an overlapping upload receives a retryable 429.
- Default quota: 512 MiB of compressed media, plus DB/audit/index/journal overhead.
  Uploads stop if disk free space falls below 256 MiB. Reserve additional capacity
  for backups and transient SQLite journals. This is a configurable starting cap,
  not a measurement of free space on the live host.

The small Gallery keeps both WebP variants as SQLite BLOBs. That makes publication,
metadata and audit updates transactional and backup a single consistent operation.
The database is private, outside both the Git checkout and static webroot. Deleted
space is reused inside SQLite; the database file does not necessarily shrink.
Offline compaction can be planned separately if reclaiming filesystem space is
necessary. Backups, logs and audit retention also need the operator's disk policy.

## OAuth and sessions

Register the exact redirect URI `https://dusit.dyn.mk/api/gallery/auth/callback`
on the chosen Discord OAuth application, or substitute the confirmed website
origin. Scopes: `identify guilds.members.read`. No bot token or email scope needed.
OAuth client secrets stay only in the protected environment file.

The one-time OAuth state is bound to a Secure/HttpOnly/SameSite=Lax host-only
cookie and expires after ten minutes. A fresh session ID is issued after login.
Tokens live in process memory only. Sessions expire after at most eight hours,
or earlier when the access token expires. Restarting the service signs everyone
out; it does not affect published images. No refresh tokens are retained.

**Exactly one worker** is required for consistent in-memory states, sessions and
rate limits. Four threads allow reads while one image is compressed. Do not use
preload, multiple instances, or automatic worker recycling without first moving
session/rate state into a shared store. A future scale change is out of scope.

Every write validates Origin, CSRF token, owner and a fresh Discord role lookup.
Admin reads recheck roles at most 60 seconds apart. Role removal does not erase
existing photos. Discord failure blocks writes but public images remain readable;
logout works without calling Discord. Writes are capped at 30/user/minute.

## Proposed installation (manual, not performed by this change)

The Gallery package also requires `backend/control_proxy.py` at
`/opt/dusit-gallery/backend/control_proxy.py`. This is a private loopback client;
it does not expose a public HTTP handler. Existing Gallery installations should
use [the control gateway rollout](../CONTROL_DASHBOARD.md) to activate approvals.

1. Review the current `nginx -T`, service accounts, free disk/RAM and loopback port
   availability. Port 8082 and `/opt/dusit-gallery` below are proposed new targets,
   not claims about the live machine. Confirm Guild ID; do not infer it from a
   role ID. Do not modify Pelican, Minecraft or the existing read-only backend.
2. Create a dedicated unprivileged `dusit-gallery` system user/group. Install this
   release's `backend/gallery/` under `/opt/dusit-gallery/backend/gallery/`, owned
   by root and not writable by the service user. Create a Python 3.12+ venv at
   `/opt/dusit-gallery/venv`; install `backend/gallery/requirements.txt` inside it.
   Do not install packages into the existing bot or public backend environment.
3. Copy `gallery.env.example` to `/etc/dusit-gallery/gallery.env`, root-owned mode
   0600 in a private directory. Fill Guild ID, OAuth Client ID and Client Secret
   locally. **Do not paste or commit secrets.** The role is fixed in the code.
4. Install the reviewed service unit. `StateDirectory` creates the private writable
   `/var/lib/dusit-gallery` directory. Source and environment must remain outside
   the public webroot. The unit caps CPU at one core and memory at 768 MiB; these
   are protection limits, not predicted steady-state usage.
5. Back up the current Nginx configuration. Add the HTTP-context definitions from
   `nginx-http.conf.example` and the server-context location from
   `nginx-server.conf.example`. Keep existing CSP/TLS headers and exact public API
   routes. Do not add a broad write-enabled `/api/` location or a media alias.
   Preserve the gallery query-free access log and suppress query-bearing error logs;
   do not enable Gunicorn access logging with request query strings.
6. In the agreed change window, start only `dusit-gallery.service`, verify its
   loopback `/api/gallery/public` returns `{"items":[],"next_offset":null}`, run
   `nginx -t`, then reload Nginx only if the configuration validates.
7. Deploy static files through the existing manual workflow. The inspected source
   `ops/pelican/dusit-web-deploy` (blob `854c6db45fca449ec0b9deae50b1deff82084e57`)
   includes root HTML/CSS/JS and excludes `backend/`, so no companion source change
   is needed. Confirm the live deploy script still matches that behavior for
   `gallery-admin.html`, `css/gallery-panel.css` and `js/gallery-admin.js`. If it
   uses an explicit file allowlist, its companion stack change must be reviewed
   before this rollout. Never solve that by copying the entire repository publicly.
8. Configure normal backup/log rotation separately. No timers or cron jobs are
   installed or modified by this change.

If changing the origin, change the environment and registered redirect together.
Secure `__Host-` cookies require HTTPS; do not weaken them for production. Local
tests mock WSGI requests and Discord without real credentials.

## Backup, restore and rollback

Take a consistent online snapshot with the supplied tool, as an authorized backup
operator; destination must be new and private:

```bash
python3 -m backend.gallery.backup /var/lib/dusit-gallery/gallery.sqlite3 /private/backup/location/gallery-UNIQUE.sqlite3
```

The destination above is a placeholder, not an existing backup path. Use the
SQLite backup API, not a blind copy of a live database. The result includes both
compressed variants, metadata and audit; no original image or OAuth session.
Never put it in Git, the static webroot or an unprotected cloud bucket.

Before a future schema upgrade, take and verify a backup. Schema version 1 is
created automatically on an empty database; unknown versions fail closed. To
restore, stop **only** the Gallery service, preserve its current DB separately,
validate the chosen backup with `PRAGMA integrity_check`, install the backup with
service ownership and mode 0600, then restart and verify listing/media/owner rules.
Images and edits after that backup point will not be present in the restored DB.

For rollout rollback: restore the previous static release and Nginx config, run
`nginx -t` before reload, stop the new Gallery service and preserve its database.
No Minecraft restart, existing backend replacement or deletion of new uploads is
needed. If only the gallery service fails, the rest of the homepage remains available;
new API-backed images are temporarily unavailable (no stale-publication fallback).

## Verification gates

```bash
python3 -m pip install -r backend/gallery/requirements.txt
python3 -m unittest backend.gallery.test_gallery -v
python3 -m unittest discover -s backend -p 'test_*.py' -v
python3 backend/validate_public_data.py
npm ci --prefix tests --no-audit --no-fund
node --test tests/gallery.test.cjs tests/publications.test.cjs
node --check js/gallery.js
node --check js/gallery-admin.js
```

Before live acceptance, check a real allowed and disallowed Discord account,
role removal during a session, logged-out draft URLs, unpublish/direct-link
revocation, upload retry after an interrupted response, mobile file selection,
keyboard lightbox controls and a backup/restore on an isolated copy. Inspect
5–10 actual Minecraft screenshots at full size before changing compression
settings. Unit/DOM tests do not certify visual quality or live OAuth configuration.

Audit tracks upload/update/delete, actor IDs and before/after metadata. It is an
operational history, not tamper-proof evidence against a compromised service.
An operator with private server access handles exceptional moderation, offboarding
draft cleanup and recovery; no generalized moderation panel is included.

## September 8 update

See [reviewed update and backup installation](UPDATE-20260908.md). The backup
service/timer are opt-in through that manual installer: daily, latest 7 verified
snapshots, private same-host storage. Discord errors now preserve retry delays
and record safe status-only diagnostics; all writes still require a fresh role
check, including deletion. No claim of a live incident fix without retesting.
