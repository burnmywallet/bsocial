"""The yearly title, as the client reads it."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel

from app.models import UserTitle


class TitleOut(BaseModel):
    year: int
    key: str
    ar: str
    en: str
    awarded_at: datetime

    @classmethod
    def of(cls, row: UserTitle) -> TitleOut:
        return cls(
            year=row.year,
            key=row.title_key,
            ar=row.title_ar,
            en=row.title_en,
            awarded_at=row.awarded_at,
        )


class TitlesOut(BaseModel):
    """The title held now, the whole ladder so far, and when the next one lands."""

    current: TitleOut | None = None
    history: list[TitleOut] = []
    next_award_at: datetime | None = None
    ladder_length: int = 150
