"""Private daily snapshots; prune only after a new verified backup succeeds."""
import fcntl
import os
import re
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from backend.gallery.backup import backup

NAME = re.compile(r"gallery-\d{8}T\d{12}Z-[a-f0-9]{8}\.sqlite3")


def snapshot(source, directory, keep=7):
    if keep < 1:
        raise ValueError("Keep at least one backup")
    directory = Path(directory)
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    if directory.is_symlink() or directory.stat().st_mode & 0o077:
        raise ValueError("Backup directory must be private (0700)")
    with (directory / '.backup.lock').open('a') as lock:
        os.chmod(lock.name, 0o600)
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
        destination = directory / f'gallery-{stamp}-{uuid.uuid4().hex[:8]}.sqlite3'
        backup(source, destination)
        # No prune on backup failure; only files owned by this naming convention.
        entries = sorted(p for p in directory.iterdir() if NAME.fullmatch(p.name) and p.is_file() and not p.is_symlink())
        for old in entries[:-keep]:
            old.unlink()
        return destination


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('Usage: python3 -m backend.gallery.scheduled_backup SOURCE PRIVATE_DIRECTORY')
    print('Verified gallery backup:', snapshot(sys.argv[1], sys.argv[2]))
