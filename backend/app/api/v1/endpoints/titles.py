"""The signed-in person's yearly titles."""

from __future__ import annotations

from fastapi import APIRouter

from app.api.deps import CurrentUser, DbSession
from app.data.titles import TITLE_YEARS
from app.schemas.titles import TitleOut, TitlesOut
from app.services import titles as title_service

router = APIRouter(prefix="/me", tags=["titles"])


@router.get("/titles", response_model=TitlesOut)
def my_titles(db: DbSession, user: CurrentUser) -> TitlesOut:
    """Settle what is due, then answer with the current title and the full ladder.

    Reading is what awards: a person who has been here three years and never opened this
    page still gets years one, two and three, dated to their anniversaries.
    """
    rows = title_service.history(db, user)
    return TitlesOut(
        current=TitleOut.of(rows[-1]) if rows else None,
        history=[TitleOut.of(row) for row in rows],
        next_award_at=title_service.next_award_at(user),
        ladder_length=TITLE_YEARS,
    )
