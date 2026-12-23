"""Titles: the ladder, how many people stand on each rung, and who holds what."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import func, or_, select

from app.api.deps import AdminUser, DbSession
from app.data.titles import TITLE_YEARS
from app.models import User
from app.models.titles import UserTitle
from app.schemas.admin import AdminTitleGrant, AdminTitlesOut

router = APIRouter(prefix="/admin", tags=["admin"])


@router.get("/titles", response_model=AdminTitlesOut)
def titles_overview(
    db: DbSession,
    _: AdminUser,
    q: Annotated[str | None, Query(max_length=60)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
) -> AdminTitlesOut:
    """The ladder, its totals, and — when a person is named — the titles they hold."""
    granted_total = int(db.scalar(select(func.count()).select_from(UserTitle)) or 0)
    holders = int(db.scalar(select(func.count(func.distinct(UserTitle.user_id)))) or 0)

    # Titles are awarded when a person opens their own page, so the ladder is the truth
    # about what exists, and the grants are the truth about who holds what.
    counts = dict(
        db.execute(select(UserTitle.title_key, func.count()).group_by(UserTitle.title_key)).all()
    )
    from app.data.titles import TITLES

    catalogue = [
        AdminTitleGrant(
            key=title.key,
            year=title.year,
            ar=title.ar,
            en=title.en,
            holders=int(counts.get(title.key, 0)),
        )
        for title in TITLES
    ]

    recent_rows = list(
        db.scalars(select(UserTitle).order_by(UserTitle.awarded_at.desc()).limit(10))
    )
    usernames = {
        row.id: row.username
        for row in db.scalars(select(User).where(User.id.in_([r.user_id for r in recent_rows])))
    } if recent_rows else {}
    recent = [
        {
            "username": usernames.get(row.user_id, ""),
            "year": row.year,
            "title_ar": row.title_ar,
            "title_en": row.title_en,
            "awarded_at": row.awarded_at,
        }
        for row in recent_rows
    ]

    person = None
    if q and q.strip():
        needle = q.strip().lstrip("@").lower()
        user = db.scalar(
            select(User).where(or_(func.lower(User.username) == needle, func.lower(User.email) == needle))
        )
        if user is not None:
            rows = list(
                db.scalars(
                    select(UserTitle).where(UserTitle.user_id == user.id).order_by(UserTitle.year.asc())
                )
            )
            person = {
                "username": user.username,
                "display_name": user.profile.display_name if user.profile else "",
                "titles": [
                    {
                        "year": row.year,
                        "ar": row.title_ar,
                        "en": row.title_en,
                        "awarded_at": row.awarded_at,
                    }
                    for row in rows
                ],
            }

    return AdminTitlesOut(
        catalogue_size=TITLE_YEARS,
        granted_total=granted_total,
        holders=holders,
        catalogue=catalogue[:limit] if not (q and q.strip()) else catalogue[:limit],
        recent=recent,
        person=person,
    )
