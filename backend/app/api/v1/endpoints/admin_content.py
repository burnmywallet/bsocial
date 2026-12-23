"""Content management: every post and comment, including the ones already removed.

A removed post is not a gap in the record: it keeps its row, its author and the moment it
was removed, and this screen shows it that way so a decision can be reviewed or undone.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import func, or_, select

from app.api.deps import AdminUser, DbSession
from app.core.errors import NotFoundError
from app.models import Comment, Content, Post, Report, User
from app.schemas.admin import AdminContentPage, AdminContentRow
from app.schemas.common import Message
from app.services import audit

router = APIRouter(prefix="/admin", tags=["admin"])

KINDS = ("post", "comment")


def _excerpt(text: str | None, limit: int = 140) -> str:
    flat = " ".join((text or "").split())
    return flat[:limit] + ("…" if len(flat) > limit else "")


def _report_counts(db, kind: str, ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
    if not ids:
        return {}
    rows = db.execute(
        select(Report.target_id, func.count())
        .where(Report.target_type == kind, Report.target_id.in_(ids))
        .group_by(Report.target_id)
    ).all()
    return {row[0]: int(row[1]) for row in rows}


def _post_query(state: str, needle: str | None):
    stmt = select(Post).join(Content, Post.content_id == Content.id)
    if state == "live":
        stmt = stmt.where(Content.deleted_at.is_(None))
    elif state == "removed":
        stmt = stmt.where(Content.deleted_at.isnot(None))
    if needle:
        stmt = stmt.where(func.lower(Post.body).like(needle))
    return stmt


def _comment_query(state: str, needle: str | None):
    stmt = select(Comment).join(Content, Comment.content_id == Content.id)
    if state == "live":
        stmt = stmt.where(Comment.deleted_at.is_(None), Content.deleted_at.is_(None))
    elif state == "removed":
        stmt = stmt.where(or_(Comment.deleted_at.isnot(None), Content.deleted_at.isnot(None)))
    if needle:
        stmt = stmt.where(func.lower(Comment.body).like(needle))
    return stmt


def _count(db, stmt) -> int:
    return int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)


def _usernames(db, ids: list[uuid.UUID]) -> dict[uuid.UUID, str]:
    if not ids:
        return {}
    return {row.id: row.username for row in db.scalars(select(User).where(User.id.in_(ids)))}


def _post_rows(db, posts: list[Post]) -> list[AdminContentRow]:
    authors = _usernames(db, [post.content.author_id for post in posts])
    counts = _report_counts(db, "post", [post.id for post in posts])
    return [
        AdminContentRow(
            id=post.id,
            kind="post",
            excerpt=_excerpt(post.body),
            author_id=post.content.author_id,
            author_username=authors.get(post.content.author_id, ""),
            created_at=post.created_at,
            removed=post.content.deleted_at is not None,
            removed_at=post.content.deleted_at,
            report_count=counts.get(post.id, 0),
        )
        for post in posts
    ]


def _comment_rows(db, comments: list[Comment]) -> list[AdminContentRow]:
    authors = _usernames(db, [comment.author_id for comment in comments])
    counts = _report_counts(db, "comment", [comment.id for comment in comments])
    # A comment carries a content id, not a relationship: read the parents in one query so
    # a comment whose post was removed shows as removed too.
    parents: dict[uuid.UUID, datetime | None] = {}
    if comments:
        parent_ids = {comment.content_id for comment in comments}
        parents = {
            row.id: row.deleted_at
            for row in db.scalars(select(Content).where(Content.id.in_(parent_ids)))
        }
    return [
        AdminContentRow(
            id=comment.id,
            kind="comment",
            excerpt=_excerpt(comment.body),
            author_id=comment.author_id,
            author_username=authors.get(comment.author_id, ""),
            created_at=comment.created_at,
            removed=comment.deleted_at is not None or parents.get(comment.content_id) is not None,
            removed_at=comment.deleted_at or parents.get(comment.content_id),
            report_count=counts.get(comment.id, 0),
        )
        for comment in comments
    ]


@router.get("/content", response_model=AdminContentPage)
def list_content(
    db: DbSession,
    _: AdminUser,
    kind: Annotated[str, Query(pattern="^(post|comment|all)$")] = "all",
    state: Annotated[str, Query(pattern="^(live|removed|all)$")] = "all",
    q: Annotated[str | None, Query(max_length=120)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> AdminContentPage:
    """The console's content list: by kind, by whether it was removed, and by text."""
    needle = f"%{q.strip().lower()}%" if q and q.strip() else None
    posts: list[Post] = []
    comments: list[Comment] = []
    total = 0
    # Each kind is read with room for the whole page, then the two are merged by time and
    # the page is taken from the merge: a mixed list that is not two lists stapled together.
    window = limit + offset

    if kind in ("post", "all"):
        post_stmt = _post_query(state, needle)
        total += _count(db, post_stmt)
        posts = list(db.scalars(post_stmt.order_by(Post.created_at.desc()).limit(window)))

    if kind in ("comment", "all"):
        comment_stmt = _comment_query(state, needle)
        total += _count(db, comment_stmt)
        comments = list(db.scalars(comment_stmt.order_by(Comment.created_at.desc()).limit(window)))

    merged = sorted(_post_rows(db, posts) + _comment_rows(db, comments), key=lambda row: row.created_at, reverse=True)
    rows = merged[offset : offset + limit]
    return AdminContentPage(
        items=rows,
        total=total,
        limit=limit,
        offset=offset,
        has_more=offset + len(rows) < total,
    )


def _load(db, kind: str, content_id: uuid.UUID):
    if kind == "post":
        row = db.get(Post, content_id)
        if row is None:
            raise NotFoundError("That post does not exist")
        return row, row.content
    row = db.get(Comment, content_id)
    if row is None:
        raise NotFoundError("That comment does not exist")
    content = db.get(Content, row.content_id)
    if content is None:
        raise NotFoundError("That comment has no parent")
    return row, content


@router.post("/content/{kind}/{content_id}/remove", response_model=Message)
def remove_content(kind: str, content_id: uuid.UUID, db: DbSession, admin: AdminUser) -> Message:
    """Take a post or a comment out of the product, keeping the row and who did it."""
    if kind not in KINDS:
        raise NotFoundError("Unknown content kind")
    row, content = _load(db, kind, content_id)
    now = datetime.now(timezone.utc)
    if kind == "comment":
        row.deleted_at = row.deleted_at or now
    content.deleted_at = content.deleted_at or now
    audit.record(
        db, action=f"admin.content.{kind}_removed", actor_id=admin.id, target_type=kind, target_id=row.id
    )
    db.commit()
    return Message(message="Content removed")


@router.post("/content/{kind}/{content_id}/restore", response_model=Message)
def restore_content(kind: str, content_id: uuid.UUID, db: DbSession, admin: AdminUser) -> Message:
    """Put back what a decision took out, when the decision was wrong."""
    if kind not in KINDS:
        raise NotFoundError("Unknown content kind")
    row, content = _load(db, kind, content_id)
    if kind == "comment":
        row.deleted_at = None
    content.deleted_at = None
    audit.record(
        db, action=f"admin.content.{kind}_restored", actor_id=admin.id, target_type=kind, target_id=row.id
    )
    db.commit()
    return Message(message="Content restored")
