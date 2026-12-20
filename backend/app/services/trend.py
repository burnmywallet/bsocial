"""What the trend weighs, and how it moves the feed.

A weight is applied on top of recency, inside the window the feed already reads: a boosted
post rises above the posts around it, a suppressed one falls behind them, and everything
unweighted keeps the order it had. Nothing is hidden - a suppressed post is still there,
lower down - because the owner asked for a thumb on the scale, not for a disappearance.

Hashtags count through the words in a post, and an account's weight counts on everything it
writes, so one decision reaches the posts that belong to it.
"""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.models import Post, TrendSignal, User

TARGET_TYPES = ("post", "hashtag", "user")
MAX_WEIGHT = 100
HASHTAG = re.compile(r"#([^\s#]{1,60})")


def now() -> datetime:
    return datetime.now(timezone.utc)


def active(db: Session, at: datetime | None = None) -> list[TrendSignal]:
    moment = at or now()
    return list(db.scalars(select(TrendSignal).where(TrendSignal.expires_at > moment)))


def hashtags_of(body: str) -> set[str]:
    return {match.group(1).lower() for match in HASHTAG.finditer(body or "")}


def weights_for_posts(db: Session, posts: list[Post], at: datetime | None = None) -> dict[uuid.UUID, int]:
    """The weight on each post: its own, its hashtags', and its author's, added up."""
    if not posts:
        return {}
    signals = active(db, at)
    if not signals:
        return {post.id: 0 for post in posts}
    by_post: dict[uuid.UUID, int] = {}
    by_hashtag: dict[str, int] = {}
    by_user: dict[uuid.UUID, int] = {}
    for signal in signals:
        if signal.target_type == "post" and signal.target_id is not None:
            by_post[signal.target_id] = by_post.get(signal.target_id, 0) + signal.weight
        elif signal.target_type == "hashtag" and signal.target_key:
            key = signal.target_key.lower()
            by_hashtag[key] = by_hashtag.get(key, 0) + signal.weight
        elif signal.target_type == "user" and signal.target_id is not None:
            by_user[signal.target_id] = by_user.get(signal.target_id, 0) + signal.weight

    out: dict[uuid.UUID, int] = {}
    for post in posts:
        weight = by_post.get(post.id, 0) + by_user.get(post.content.author_id, 0)
        for tag in hashtags_of(post.body):
            weight += by_hashtag.get(tag, 0)
        out[post.id] = max(-MAX_WEIGHT, min(MAX_WEIGHT, weight))
    return out


def rank(db: Session, posts: list[Post], at: datetime | None = None) -> list[Post]:
    """Order the posts a feed already selected: weight first, then the order they came in."""
    weights = weights_for_posts(db, posts, at)
    if not any(weights.values()):
        return posts
    indexed = list(enumerate(posts))
    indexed.sort(key=lambda pair: (-weights.get(pair[1].id, 0), pair[0]))
    return [post for _, post in indexed]


def set_signal(
    db: Session,
    *,
    actor: User,
    target_type: str,
    weight: int,
    reason: str,
    hours: int,
    target_id: uuid.UUID | None = None,
    target_key: str | None = None,
) -> TrendSignal:
    from app.core.errors import AppError

    if target_type not in TARGET_TYPES:
        raise AppError(f"target_type must be one of {', '.join(TARGET_TYPES)}", status_code=400)
    if weight == 0 or abs(weight) > MAX_WEIGHT:
        raise AppError(f"weight must be between -{MAX_WEIGHT} and {MAX_WEIGHT}, and not 0", status_code=400)
    if hours < 1 or hours > 24 * 90:
        raise AppError("hours must be between 1 and 2160", status_code=400)
    if not reason.strip():
        raise AppError("a reason is required", status_code=400)
    if target_type == "hashtag" and not target_key:
        raise AppError("a hashtag needs a name", status_code=400)
    if target_type != "hashtag" and target_id is None:
        raise AppError("a post or an account needs an id", status_code=400)

    from datetime import timedelta

    signal = TrendSignal(
        target_type=target_type,
        target_id=target_id if target_type != "hashtag" else None,
        target_key=target_key.lower().lstrip("#") if target_type == "hashtag" and target_key else None,
        weight=weight,
        reason=reason.strip(),
        expires_at=now() + timedelta(hours=hours),
        created_by=actor.id,
    )
    db.add(signal)
    db.flush()
    return signal


def clear(db: Session, signal_id: uuid.UUID) -> bool:
    signal = db.get(TrendSignal, signal_id)
    if signal is None:
        return False
    db.delete(signal)
    db.flush()
    return True


def current(db: Session, at: datetime | None = None) -> list[TrendSignal]:
    moment = at or now()
    return list(
        db.scalars(select(TrendSignal).where(TrendSignal.expires_at > moment).order_by(TrendSignal.weight.desc()))
    )


def signals_for(db: Session, target_type: str, target_id: uuid.UUID) -> list[TrendSignal]:
    return list(
        db.scalars(
            select(TrendSignal).where(
                TrendSignal.target_type == target_type,
                or_(TrendSignal.target_id == target_id, TrendSignal.target_id.is_(None)),
            )
        )
    )
