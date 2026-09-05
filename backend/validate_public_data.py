#!/usr/bin/env python3
"""Validate public website JSON without third-party dependencies."""

from __future__ import annotations

import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any
from app import validate_catalog

REPO_ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = REPO_ROOT / "data"
ALLOWED_STATUS_MODES = {"manual_snapshot", "automated_snapshot", "live"}
ALLOWED_SERVICE_STATUSES = {
    "online",
    "open",
    "degraded",
    "maintenance",
    "offline",
    "unknown",
}


def load_json(name: str) -> Any:
    path = DATA_DIR / name
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def require_text(value: Any, field: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{field} must be a non-empty string")
    return value


def validate_news() -> None:
    news = load_json("news.json")
    if not isinstance(news, list):
        raise ValueError("news.json must contain an array")

    seen_ids: set[str] = set()
    for index, item in enumerate(news):
        if not isinstance(item, dict):
            raise ValueError(f"news[{index}] must be an object")

        item_id = str(item.get("id", ""))
        if not item_id or item_id in seen_ids:
            raise ValueError(f"news[{index}].id must be present and unique")
        seen_ids.add(item_id)

        require_text(item.get("title"), f"news[{index}].title")
        require_text(item.get("content"), f"news[{index}].content")
        raw_date = require_text(item.get("date"), f"news[{index}].date")
        date.fromisoformat(raw_date)


def validate_status() -> None:
    status = load_json("status.json")
    if not isinstance(status, dict):
        raise ValueError("status.json must contain an object")

    updated_at = require_text(status.get("updated_at"), "status.updated_at")
    updated_at_value = datetime.fromisoformat(updated_at.replace("Z", "+00:00"))
    if updated_at_value.tzinfo is None:
        raise ValueError("status.updated_at must include a timezone")
    if updated_at_value > datetime.now(timezone.utc) + timedelta(minutes=5):
        raise ValueError("status.updated_at must not be more than five minutes in the future")
    require_text(status.get("summary"), "status.summary")

    mode = require_text(status.get("mode"), "status.mode")
    if mode not in ALLOWED_STATUS_MODES:
        raise ValueError(f"status.mode must be one of {sorted(ALLOWED_STATUS_MODES)}")

    stale_after = status.get("stale_after_seconds")
    if not isinstance(stale_after, int) or isinstance(stale_after, bool) or stale_after < 60:
        raise ValueError("status.stale_after_seconds must be an integer of at least 60")

    services = status.get("services")
    if not isinstance(services, list):
        raise ValueError("status.services must contain an array")

    seen_ids: set[str] = set()
    for index, service in enumerate(services):
        if not isinstance(service, dict):
            raise ValueError(f"status.services[{index}] must be an object")

        service_id = require_text(service.get("id"), f"status.services[{index}].id")
        if service_id in seen_ids:
            raise ValueError(f"duplicate status service id: {service_id}")
        seen_ids.add(service_id)

        require_text(service.get("label"), f"status.services[{index}].label")
        service_status = require_text(
            service.get("status"), f"status.services[{index}].status"
        )
        if service_status not in ALLOWED_SERVICE_STATUSES:
            raise ValueError(
                f"status.services[{index}].status must be one of "
                f"{sorted(ALLOWED_SERVICE_STATUSES)}"
            )


def main() -> None:
    validate_news()
    validate_status()
    validate_catalog(load_json("publications.json"))
    print("Public JSON validation passed.")


if __name__ == "__main__":
    main()
