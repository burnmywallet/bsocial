"""The handful of platform choices a signed-out client still needs to know.

Only things that shape what a screen offers, never anything about a person. The composer
asks for the attachment ceiling so it can stop at the same number the API enforces.
"""

from __future__ import annotations

from fastapi import APIRouter
from pydantic import BaseModel

from app.api.deps import DbSession
from app.services import platform_settings

router = APIRouter(tags=["config"])


class PublicConfig(BaseModel):
    post_media_limit: int


@router.get("/config", response_model=PublicConfig)
def public_config(db: DbSession) -> PublicConfig:
    return PublicConfig(post_media_limit=int(platform_settings.get(db, "post_media_limit")))
