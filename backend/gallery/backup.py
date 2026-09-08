"""Consistent gallery backup (metadata, WebP media and audit) using SQLite backup.

Usage: python3 -m backend.gallery.backup SOURCE.sqlite3 NEW_BACKUP.sqlite3
Destination must not already exist. Run as the gallery user or an authorized
backup operator; never place the result in Git or under the public webroot.
"""
import os
import sqlite3
import sys
from pathlib import Path


def backup(source, destination):
    source, destination = Path(source).resolve(strict=True), Path(destination).absolute()
    fd = os.open(destination, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    os.close(fd)
    try:
        reader = sqlite3.connect(source.as_uri() + "?mode=ro", uri=True)
        writer = sqlite3.connect(destination)
        try:
            reader.backup(writer, pages=256)
            if writer.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
                raise RuntimeError("Backup integrity check failed")
        finally:
            reader.close()
            writer.close()
    except Exception:
        destination.unlink()  # Only the new incomplete file created above.
        raise


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Usage: python3 -m backend.gallery.backup SOURCE NEW_BACKUP")
    backup(sys.argv[1], sys.argv[2])
    print("Gallery backup verified.")
