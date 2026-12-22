"""Carrying a post on your own profile.

A repost is a pointer, not a copy: the original stays the original, its author stays its
author, and every edit or deletion lands in both places at once. What the reposter adds is
one thing only - the fact that this post is on their profile, and when they put it there.

When the original goes away the pointer stays in the table but stops being read. That is
deliberate: deleting a row would also delete the record that somebody once carried it, and
a restore of the original would silently lose the reposts. Filtering it out of every read
keeps the profile from ever showing a card that cannot open, without throwing anything away.
"""

from __future__ import annotations

import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Content, ContentContainer, Post, Repost, User
from app.models.enums import ContainerKind
from app.services import permissions


def add(db: Session, user: User, post: Post) -> Repost:
    """Carry this post on this profile. Doing it twice is the same as doing it once."""
    existing = db.scalar(select(Repost).where(Repost.user_id == user.id, Repost.post_id == post.id))
    if existing is not None:
        return existing
    row = Repost(user_id=user.id, post_id=post.id)
    db.add(row)
    db.flush()
    return row


def remove(db: Session, user: User, post: Post) -> bool:
    """Take the post off this profile. The original is untouched."""
    row = db.scalar(select(Repost).where(Repost.user_id == user.id, Repost.post_id == post.id))
    if row is None:
        return False
    db.delete(row)
    db.flush()
    return True


def counts(db: Session, post_ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
    """How many profiles carry each post, counting only posts that still exist."""
    if not post_ids:
        return {}
    rows = db.execute(
        select(Repost.post_id, func.count())
        .join(Post, Post.id == Repost.post_id)
        .join(Content, Content.id == Post.content_id)
        .where(Repost.post_id.in_(post_ids), Content.deleted_at.is_(None))
        .group_by(Repost.post_id)
    ).all()
    return {row[0]: int(row[1]) for row in rows}


def mine(db: Session, viewer: User | None, post_ids: list[uuid.UUID]) -> set[uuid.UUID]:
    if viewer is None or not post_ids:
        return set()
    return set(
        db.scalars(select(Repost.post_id).where(Repost.user_id == viewer.id, Repost.post_id.in_(post_ids)))
    )


def carried_by(db: Session, post_ids: list[uuid.UUID]) -> dict[uuid.UUID, Repost]:
    """The repost rows behind a set of posts, for the timeline that shows who carried them."""
    if not post_ids:
        return {}
    rows = db.scalars(select(Repost).where(Repost.post_id.in_(post_ids)))
    return {row.post_id: row for row in rows}


def timeline(db: Session, author: User, viewer: User | None, *, limit: int = 20) -> list[tuple[Post, Repost | None]]:
    """What this profile holds, newest first: what they wrote and what they carried.

    One list, ordered by when each item arrived: a post by the day it was written, a repost
    by the day it was carried. A repost whose original was deleted stays in the list as a
    tombstone: the person put something on their profile, and that it is gone is part of the
    timeline, not a hole in it.
    """
    # A person's timeline is their personal container: a group's post belongs to the group
    # and must not turn up on the author's profile, written or carried.
    written = db.scalars(
        select(Post)
        .join(Content, Post.content_id == Content.id)
        .join(ContentContainer, ContentContainer.id == Content.container_id)
        .where(
            Content.author_id == author.id,
            Content.deleted_at.is_(None),
            ContentContainer.kind == ContainerKind.USER,
        )
        .order_by(Content.created_at.desc())
        .limit(limit * 4)
    ).all()
    # Deleted originals are read too, so they can be shown as tombstones. The filter that
    # keeps them out is gone from the query on purpose: the row is needed, not its content,
    # and the container join still keeps a group's post off the profile.
    carried = db.execute(
        select(Post, Repost)
        .join(Repost, Repost.post_id == Post.id)
        .join(Content, Content.id == Post.content_id)
        .join(ContentContainer, ContentContainer.id == Content.container_id)
        .where(Repost.user_id == author.id, ContentContainer.kind == ContainerKind.USER)
        .order_by(Repost.created_at.desc())
        .limit(limit * 4)
    ).all()

    merged: list[tuple[object, Post, Repost | None]] = []
    for post in written:
        merged.append((post.content.created_at, post, None))
    for post, repost in carried:
        # A post carried by its own author is not a second entry on the same profile.
        if post.content.author_id == author.id:
            continue
        merged.append((repost.created_at, post, repost))
    merged.sort(key=lambda item: item[0], reverse=True)

    out: list[tuple[Post, Repost | None]] = []
    for _, post, repost in merged:
        if post.content.deleted_at is not None:
            # Gone, but the person carried it while it was there: keep the place, drop the
            # content. Only a repost can reach this branch; a deleted post of your own is
            # not in `written` at all.
            if repost is not None:
                out.append((post, repost))
        elif permissions.can_view_content(db, post.content, viewer):
            out.append((post, repost))
        if len(out) >= limit:
            break
    return out
