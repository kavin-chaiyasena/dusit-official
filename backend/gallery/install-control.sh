#!/usr/bin/env bash
# OCI only, after both PRs are merged and the bot code is deployed.
# Installs the protected control gateway; preserves the existing nginx routes.
set -Eeuo pipefail
[[ $EUID -eq 0 ]] || { echo 'Run with sudo bash backend/gallery/install-control.sh'; exit 1; }
control_source="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
control_python=/opt/dusit-gallery/venv/bin/python
control_bot_python=/opt/dusit-approval-bot/venv/bin/python
control_nginx=/etc/nginx/snippets/dusit-official-api-readonly.conf
test -x "$control_python"
test -x "$control_bot_python"
test -f /etc/dusit-gallery/gallery.env
test -f /root/dusit-approval-bot.env
test -f "$control_nginx"
test -f /opt/dusit-gallery/backend/gallery/app.py
PYTHONPATH=/opt/dusit-approval-bot "$control_bot_python" -c 'from dusit_approval.control_api import dispatch' \
    >/dev/null 2>&1 || { echo 'Deploy the companion bot PR first.'; exit 1; }
nginx -t
cd "$control_source/.."
"$control_python" -m unittest backend.gallery.test_gallery backend.gallery.test_control -q
# Test current bot configuration without contacting Discord or changing the DB.
"$control_bot_python" /opt/dusit-approval-bot/modular_bot.py --preflight >/dev/null
install -d -m 0700 /root/maintenance
control_backup="$(mktemp -d /root/maintenance/dusit-control.XXXXXXXX)"
export CONTROL_INSTALL_SOURCE="$control_source" CONTROL_INSTALL_BACKUP="$control_backup"
# Save originals and a self-contained rollback script BEFORE changing any target.
python3 - <<'PY'
import os, shlex, shutil
from pathlib import Path
backup = Path(os.environ["CONTROL_INSTALL_BACKUP"])
targets = [
    Path("/opt/dusit-gallery/backend/gallery/app.py"),
    Path("/opt/dusit-gallery/backend/control_proxy.py"),
    Path("/etc/nginx/snippets/dusit-official-api-readonly.conf"),
    Path("/etc/dusit-control/control.env"),
    Path("/etc/systemd/system/dusit-gallery.service.d/90-control-api.conf"),
    Path("/etc/systemd/system/dusit-approval-bot.service.d/90-control-api.conf"),
]
commands = ["#!/usr/bin/env bash", "set -Eeuo pipefail"]
for index, target in enumerate(targets):
    if target.exists():
        saved = backup / str(index)
        shutil.copy2(target, saved)
        commands.append("cp -a -- " + shlex.quote(str(saved)) + " " + shlex.quote(str(target)))
    else:
        commands.append("rm -f -- " + shlex.quote(str(target)))
commands += ["systemctl daemon-reload",
             "systemctl restart dusit-approval-bot.service dusit-gallery.service",
             "nginx -t", "systemctl reload nginx"]
rollback = backup / "rollback.sh"
rollback.write_text("\n".join(commands) + "\n")
rollback.chmod(0o700)
PY
echo "Recovery point: $control_backup"
control_rollback() {
    echo "Activation failed; restoring previous code/configuration." >&2
    bash "$control_backup/rollback.sh"
}
trap control_rollback ERR
python3 - <<'PY'
import os, re, secrets
from pathlib import Path
env_file = Path("/etc/dusit-control/control.env")
env_file.parent.mkdir(mode=0o700, exist_ok=True)
token = None
if env_file.exists():
    match = re.search(r"^CONTROL_API_TOKEN=([A-Za-z0-9_-]{32,})$", env_file.read_text(), re.M)
    if not match:
        raise RuntimeError("Existing control.env format not recognized; preserved for review")
    token = match.group(1)
else:
    token = secrets.token_urlsafe(48)
env_file.write_text("CONTROL_API_ENABLED=true\nCONTROL_API_BIND=127.0.0.1\n"
                    "CONTROL_API_PORT=8090\nCONTROL_API_TOKEN=" + token + "\n")
env_file.chmod(0o600)
for service in ("dusit-gallery", "dusit-approval-bot"):
    directory = Path("/etc/systemd/system") / (service + ".service.d")
    directory.mkdir(parents=True, exist_ok=True)
    (directory / "90-control-api.conf").write_text(
        "[Service]\nEnvironmentFile=/etc/dusit-control/control.env\n")
# Replace only the control location, or add it to the existing public API snippet.
# The TLS/map/gallery/site config is never replaced.
config = Path("/etc/nginx/snippets/dusit-official-api-readonly.conf")
text = config.read_text()
matches = list(re.finditer(r"location\s+(?:\^~\s+)?/api/control/\s*\{", text))
if len(matches) > 1:
    raise RuntimeError("Duplicate control locations; refusing ambiguous update")
block = """location ^~ /api/control/ {
    if ($request_method !~ ^(GET|POST)$) { return 405; }
    client_max_body_size 8k;
    proxy_connect_timeout 5s;
    proxy_read_timeout 65s;
    proxy_send_timeout 65s;
    proxy_cache off;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_pass http://127.0.0.1:8082;
}
"""
if matches:
    start = matches[0].start()
    cursor = matches[0].end()
    depth = 1
    while depth and cursor < len(text):
        depth += (text[cursor] == "{") - (text[cursor] == "}")
        cursor += 1
    if depth:
        raise RuntimeError("Unbalanced control location; refusing update")
    text = text[:start] + block + text[cursor:]
else:
    text += "\n" + block
config.write_text(text)
PY
install -m 0644 "$control_source/gallery/app.py" /opt/dusit-gallery/backend/gallery/app.py
install -m 0644 "$control_source/control_proxy.py" /opt/dusit-gallery/backend/control_proxy.py
nginx -t
systemctl daemon-reload
systemctl restart dusit-approval-bot.service dusit-gallery.service
# Wait for the bot to reach Discord readiness and start its loopback listener.
control_ready=false
for attempt in {1..60}; do
    control_code="$(curl --silent --output /dev/null --write-out '%{http_code}' \
        --max-time 2 http://127.0.0.1:8090/control/session || true)"
    if [[ "$control_code" == 401 ]]; then control_ready=true; break; fi
    sleep 1
done
[[ "$control_ready" == true ]]
for control_service in dusit-approval-bot.service dusit-gallery.service; do
    systemctl is-active --quiet "$control_service"
done
curl --fail --silent http://127.0.0.1:8082/api/gallery/public >/dev/null
control_code="$(curl --silent --output /dev/null --write-out '%{http_code}' \
    http://127.0.0.1:8082/api/control/requests/whitelist)"
[[ "$control_code" == 401 ]]
systemctl reload nginx
control_code="$(curl --silent --output /dev/null --write-out '%{http_code}' \
    https://dusit.dyn.mk/api/control/requests/whitelist)"
[[ "$control_code" == 401 ]]
trap - ERR
echo 'Protected control gateway installed. No Minecraft restart or database change.'
echo 'Deploy the website using its manual GitHub Actions workflow, then sign in at /admin.html.'
echo "Rollback: sudo bash $control_backup/rollback.sh"
