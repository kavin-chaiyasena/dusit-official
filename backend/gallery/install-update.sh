#!/bin/bash
# Run from the reviewed, merged checkout. Updates ONLY the Gallery backend/backup.
set -Eeuo pipefail
[[ $EUID -eq 0 ]] || { echo 'Run with sudo bash backend/gallery/install-update.sh'; exit 1; }
gallery_source="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
gallery_python=/opt/dusit-gallery/venv/bin/python
test -x "$gallery_python"
test -f /var/lib/dusit-gallery/gallery.sqlite3
# Refuse to overwrite an already customized backup schedule.
test ! -e /etc/systemd/system/dusit-gallery-backup.service
test ! -e /etc/systemd/system/dusit-gallery-backup.timer
cd "$gallery_source/../.."
"$gallery_python" -m unittest backend.gallery.test_gallery -q
install -d -m 0700 /root/maintenance
rollback_dir="$(mktemp -d /root/maintenance/dusit-gallery-update.XXXXXXXX)"
cp -a /opt/dusit-gallery/backend/gallery "$rollback_dir/gallery"
if test -f /opt/dusit-gallery/backend/control_proxy.py; then
    cp -a /opt/dusit-gallery/backend/control_proxy.py "$rollback_dir/control_proxy.py"
fi
cd /opt/dusit-gallery
"$gallery_python" -m backend.gallery.backup /var/lib/dusit-gallery/gallery.sqlite3 "$rollback_dir/gallery-before.sqlite3"
echo "Previous backend and verified database backup: $rollback_dir"
rollback_backend() {
    echo "Update failed; restoring previous backend from $rollback_dir/gallery" >&2
    cp -a "$rollback_dir/gallery/." /opt/dusit-gallery/backend/gallery/
    if test -f "$rollback_dir/control_proxy.py"; then
        cp -a "$rollback_dir/control_proxy.py" /opt/dusit-gallery/backend/control_proxy.py
    else
        rm -f -- /opt/dusit-gallery/backend/control_proxy.py
    fi
    systemctl restart dusit-gallery.service
}
trap rollback_backend ERR
install -m 0644 "$gallery_source/../control_proxy.py" /opt/dusit-gallery/backend/control_proxy.py
for module in app.py backup.py scheduled_backup.py __init__.py; do
    install -m 0644 "$gallery_source/$module" "/opt/dusit-gallery/backend/gallery/$module"
done
systemctl restart dusit-gallery.service
curl --fail --silent --show-error --retry 5 --retry-connrefused --retry-delay 1 http://127.0.0.1:8082/api/gallery/public >/dev/null
trap - ERR
install -d -m 0700 /var/backups/dusit-gallery
install -m 0644 "$gallery_source/dusit-gallery-backup.service" /etc/systemd/system/dusit-gallery-backup.service
install -m 0644 "$gallery_source/dusit-gallery-backup.timer" /etc/systemd/system/dusit-gallery-backup.timer
systemctl daemon-reload
systemctl start dusit-gallery-backup.service
systemctl enable --now dusit-gallery-backup.timer
systemctl list-timers dusit-gallery-backup.timer --no-pager
echo 'Backend updated; first scheduled-format backup verified. Sessions require login again.'
echo 'Deploy the static website via the existing GitHub Actions workflow next.'
