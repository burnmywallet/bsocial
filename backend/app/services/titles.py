"""Awarding the yearly title.

The ladder is the person's own: membership year one is the year they registered, so nobody
inherits a calendar year they were not here for. Each completed year on the platform awards
the next title, in catalogue order, and the ladder ends after year 150 - there is nothing
after "The Last Title" to give.

Awarding happens on read. That is deliberate: a schedule can be missed, a laptop can be
closed, and a title that arrives a day late is a title somebody did not see. Reading the
profile or the titles endpoint settles whatever is due first, and the unique constraints in
the table make a double award impossible even if two requests race.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.data.titles import TITLE_YEARS, Title, title_for_year
from app.models import User, UserTitle


def now() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(value: datetime) -> datetime:
    return value if value.tzinfo is not None else value.replace(tzinfo=timezone.utc)


def membership_year(joined_at: datetime, at: datetime | None = None) -> int:
    """How many membership years this person is into the ladder, counting the first as 1."""
    joined = _as_utc(joined_at)
    moment = _as_utc(at or now())
    if moment < joined:
        return 1
    years = moment.year - joined.year
    # The anniversary has to have happened: joining in December does not make you a year
    # older in January.
    if (moment.month, moment.day) < (joined.month, joined.day):
        years -= 1
    return min(max(years + 1, 1), TITLE_YEARS)


def _anniversary(joined_at: datetime, year: int) -> datetime:
    joined = _as_utc(joined_at)
    try:
        return joined.replace(year=joined.year + (year - 1))
    except ValueError:
        # 29 February in a year that has no 29 February: the award lands on 1 March.
        return joined.replace(year=joined.year + (year - 1), month=3, day=1)


def ensure_awarded(db: Session, user: User, at: datetime | None = None) -> list[UserTitle]:
    """Award every title that is due, in order, and return the person's grants."""
    moment = at or now()
    due = membership_year(user.created_at, moment)
    held = {row.year: row for row in db.scalars(select(UserTitle).where(UserTitle.user_id == user.id))}
    added = False
    for year in range(1, due + 1):
        if year in held:
            continue
        title: Title | None = title_for_year(year)
        if title is None:
            break
        row = UserTitle(
            user_id=user.id,
            year=title.year,
            title_key=title.key,
            title_ar=title.ar,
            title_en=title.en,
            awarded_at=_anniversary(user.created_at, title.year),
        )
        db.add(row)
        held[year] = row
        added = True
    if added:
        db.flush()
    return [held[year] for year in sorted(held)]


def history(db: Session, user: User, at: datetime | None = None) -> list[UserTitle]:
    return ensure_awarded(db, user, at)


def current(db: Session, user: User, at: datetime | None = None) -> UserTitle | None:
    rows = ensure_awarded(db, user, at)
    return rows[-1] if rows else None


def next_award_at(user: User, at: datetime | None = None) -> datetime | None:
    """When the next title lands, or None once the ladder is finished."""
    year = membership_year(user.created_at, at)
    if year >= TITLE_YEARS:
        return None
    return _anniversary(user.created_at, year + 1)


def title_out(row: UserTitle | None):
    """The schema the API answers with, from a row or from nothing."""
    from app.schemas.titles import TitleOut

    return TitleOut.of(row) if row is not None else None


def by_user_ids(db: Session, user_ids: list[uuid.UUID]) -> dict[uuid.UUID, UserTitle]:
    """The current title for many people at once, for lists that show a card each."""
    if not user_ids:
        return {}
    rows = db.scalars(
        select(UserTitle).where(UserTitle.user_id.in_(user_ids)).order_by(UserTitle.user_id, UserTitle.year)
    )
    latest: dict[uuid.UUID, UserTitle] = {}
    for row in rows:
        latest[row.user_id] = row
    return latest
