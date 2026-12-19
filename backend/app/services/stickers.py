"""The sticker catalogue.

Stickers are not user uploads: the artwork ships with the frontend build as static files
and a manifest here is the source of truth for what exists. That keeps the catalogue out of
the per-owner media table, where every row needs an owner and a visibility.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

MANIFEST_PATH = Path(__file__).resolve().parent.parent / "data" / "stickers.json"


@lru_cache(maxsize=1)
def catalogue() -> dict:
    with MANIFEST_PATH.open(encoding="utf-8") as handle:
        return json.load(handle)


def items() -> list[dict]:
    return list(catalogue().get("items", []))


def get(sticker_id: str) -> dict | None:
    for item in catalogue().get("items", []):
        if item["id"] == sticker_id:
            return item
    return None


def exists(sticker_id: str) -> bool:
    return get(sticker_id) is not None
