"""The sticker catalogue: what the composer and the picker are allowed to send."""

from __future__ import annotations

from fastapi import APIRouter

from app.schemas.content import StickerCatalogue
from app.services import stickers as sticker_service

router = APIRouter(prefix="/stickers", tags=["stickers"])


@router.get("", response_model=StickerCatalogue)
def list_stickers() -> StickerCatalogue:
    data = sticker_service.catalogue()
    return StickerCatalogue(
        set=data["set"],
        licence=data["licence"],
        source=data["source"],
        items=data["items"],
    )
