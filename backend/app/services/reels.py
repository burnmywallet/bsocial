"""Reels: short vertical video, its stream, likes, comments and sharing.

A reel reuses the content envelope, so visibility is decided by
`app.services.permissions.can_view_content` exactly as it is for a post, and
comments and reactions go through the same tables. Nothing here invents a second
permission rule.
"""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone

from sqlalchemy import and_, func, or_, select, tuple_
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from app.models import Comment, Content, ContentContainer, Follow, MediaFile, Page, PostMedia, Reel, User
from app.models.enums import AudienceVisibility, ContainerKind, ContentType, FollowStatus, MediaKind
from app.schemas.content import PostSource
from app.schemas.reels import MAX_CAPTION, ReelOut
from app.schemas.user import MediaOut
from app.services import audit, permissions
from app.services import media as media_service
from app.services import pages as page_service
from app.services import profiles as profile_service
from app.services.content import MAX_PAGE, _counts, _my_reactions, decode_cursor, encode_cursor

REEL_STREAM = "reels"
ALLOWED_REEL_MIME = {"video/mp4", "video/webm"}
MAX_HASHTAGS = 10
HASHTAG_RE = re.compile(r"#([^\s#@!?.,;:'\"()\[\]{}]{1,50})")


def now() -> datetime:
    return datetime.now(timezone.utc)


def extract_hashtags(caption: str | None) -> list[str]:
    """Lowercased, de-duplicated hashtags in the order they were written."""
    if not caption:
        return []
    seen: list[str] = []
    for match in HASHTAG_RE.finditer(caption):
        tag = match.group(1).lower()
        if tag not in seen:
            seen.append(tag)
        if len(seen) >= MAX_HASHTAGS:
            break
    return seen


def _hashtag_index(tags: list[str]) -> str | None:
    """Space-padded form so `LIKE '% tag %'` matches a whole tag, not a prefix."""
    return f" {' '.join(tags)} " if tags else None


def hashtags_of(reel: Reel) -> list[str]:
    return (reel.hashtags or "").split()


def create_reel(db: Session, author: User, *, media_id: uuid.UUID, caption: str | None,
                visibility: AudienceVisibility, page: Page | None = None) -> Reel:
    """Publish a reel, as a person or as a page.

    A page's reel lives in the page's container, exactly like a page post, so the same
    permission check decides who may publish it: the page's team, never a follower. The
    page is the audience, so a page reel is public whatever the payload asked for.
    """
    if page is None:
        container = permissions.user_container(db, author)
        audience = visibility
    else:
        if page.deleted_at is not None:
            raise NotFoundError("Page not found")
        if page_service.role_of(db, page, author) not in page_service.POSTING_ROLES:
            raise ForbiddenError("Only the page's team can post as the page")
        container = page.container
        audience = AudienceVisibility.PUBLIC
    permissions.require(db, author, permissions.Capability.CREATE, container=container)

    text = (caption or "").strip()
    if len(text) > MAX_CAPTION:
        raise ValidationError(f"Captions must be {MAX_CAPTION} characters or fewer")

    media = db.get(MediaFile, media_id)
    if media is None or media.deleted_at is not None or media.owner_id != author.id:
        raise ValidationError("You can only use your own media")
    if media.kind != MediaKind.ATTACHMENT:
        raise ValidationError("That media cannot be used in a reel")
    # The stored mime type comes from the bytes, never the filename, so a renamed
    # image or an executable can never pass as a video here.
    if media.mime_type not in ALLOWED_REEL_MIME:
        raise ValidationError("Reels need an MP4 or WebM video")
    if media.byte_size > settings.media_max_video_mb * 1024 * 1024:
        raise ValidationError(f"Videos must be smaller than {settings.media_max_video_mb} MB")

    in_post = db.scalar(select(PostMedia.id).where(PostMedia.media_id == media.id))
    if in_post is not None:
        raise ConflictError("That video is already attached to a post")
    in_reel = db.scalar(select(Reel.id).where(Reel.media_id == media.id, Reel.content_id.is_not(None)))
    if in_reel is not None:
        raise ConflictError("That video is already used in a reel")

    content = Content(
        container_id=container.id,
        author_id=author.id,
        visibility=audience,
        content_type=ContentType.REEL,
        stream_channel=REEL_STREAM,
    )
    db.add(content)
    db.flush()

    tags = extract_hashtags(text)
    reel = Reel(content_id=content.id, media_id=media.id, caption=text or None, hashtags=_hashtag_index(tags))
    db.add(reel)
    db.flush()
    if page is not None:
        audit.record(db, action="pages.reel_created", actor_id=author.id, target_type="reel",
                     target_id=reel.id, metadata={"page_id": str(page.id)})
    else:
        audit.record(db, action="content.reel_created", actor_id=author.id, target_type="reel", target_id=reel.id)
    return reel


def get_reel(db: Session, reel_id: uuid.UUID, viewer: User | None) -> Reel:
    reel = db.get(Reel, reel_id)
    if reel is None or reel.content is None:
        raise NotFoundError("Reel not found")
    if not permissions.can_view_content(db, reel.content, viewer):
        raise NotFoundError("Reel not found")
    return reel


def delete_reel(db: Session, user: User, reel: Reel) -> None:
    permissions.require(db, user, permissions.Capability.DELETE, content=reel.content)
    reel.content.deleted_at = now()
    if reel.media_id is not None:
        media_service.delete_media(db, db.get(MediaFile, reel.media_id))
    db.flush()
    audit.record(db, action="content.reel_deleted", actor_id=user.id, target_type="reel", target_id=reel.id)


def share_reel(db: Session, reel: Reel, viewer: User | None) -> int:
    if not permissions.can_view_content(db, reel.content, viewer):
        raise NotFoundError("Reel not found")
    reel.share_count = (reel.share_count or 0) + 1
    db.flush()
    return reel.share_count


def share_url(reel: Reel) -> str:
    base = settings.public_base_url.rstrip("/")
    return f"{base}/reels/{reel.id}"


def feed(db: Session, viewer: User, *, scope: str = "discover", tag: str | None = None,
         limit: int = 20, cursor: str | None = None) -> tuple[list[Reel], str | None]:
    limit = max(1, min(limit, MAX_PAGE))
    stmt = (
        select(Reel)
        .join(Content, Reel.content_id == Content.id)
        .where(Content.deleted_at.is_(None), Content.content_type == ContentType.REEL)
    )

    if scope == "following":
        followed = select(Follow.following_id).where(
            Follow.follower_id == viewer.id, Follow.status == FollowStatus.ACCEPTED
        )
        # A person's reels come from the people they follow; a page's reels come from the
        # pages they follow. Following the page is what subscribes someone to its reels,
        # not following whichever manager happened to upload one.
        page_containers = page_service.followed_page_containers(db, viewer)
        stmt = stmt.join(ContentContainer, ContentContainer.id == Content.container_id).where(
            or_(
                and_(
                    ContentContainer.kind == ContainerKind.USER,
                    or_(Content.author_id == viewer.id, Content.author_id.in_(followed)),
                ),
                and_(
                    ContentContainer.kind == ContainerKind.PAGE,
                    Content.container_id.in_(page_containers),
                ),
            )
        )
    elif scope == "discover":
        stmt = stmt.where(Content.visibility == AudienceVisibility.PUBLIC)
    else:
        raise ValidationError("Unknown reels scope")

    if tag:
        cleaned = tag.strip().lstrip("#").lower()
        if not cleaned:
            raise ValidationError("Unknown hashtag")
        stmt = stmt.where(Reel.hashtags.like(f"% {cleaned} %"))

    if cursor:
        created_at, row_id = decode_cursor(cursor)
        stmt = stmt.where(tuple_(Content.created_at, Content.id) < (created_at, row_id))

    stmt = stmt.order_by(Content.created_at.desc(), Content.id.desc()).limit(limit * 4)
    candidates = list(db.scalars(stmt))

    visible: list[Reel] = []
    for reel in candidates:
        if reel.media_id is None:
            continue  # a reel whose video is gone is not playable, so it is not served
        if permissions.can_view_content(db, reel.content, viewer):
            visible.append(reel)
        if len(visible) >= limit:
            break

    next_cursor = None
    if len(visible) == limit:
        last = visible[-1].content
        next_cursor = encode_cursor(last.created_at, last.id)
    return visible, next_cursor


def by_author(db: Session, author: User, viewer: User | None, *, limit: int = 20) -> list[Reel]:
    # A person's timeline is their personal container only: a page's reel is the page's
    # content and must not appear on the profile of whoever uploaded it.
    stmt = (
        select(Reel)
        .join(Content, Reel.content_id == Content.id)
        .join(ContentContainer, ContentContainer.id == Content.container_id)
        .where(
            Content.author_id == author.id,
            Content.deleted_at.is_(None),
            ContentContainer.kind == ContainerKind.USER,
        )
        .order_by(Content.created_at.desc())
        .limit(limit * 4)
    )
    rows = [
        reel
        for reel in db.scalars(stmt)
        if reel.media_id is not None and permissions.can_view_content(db, reel.content, viewer)
    ]
    return rows[:limit]


def page_reels(db: Session, page: Page, viewer: User | None, *, limit: int = 20) -> list[Reel]:
    """A page's reels, newest first, for the page's own surface."""
    if page.deleted_at is not None:
        raise NotFoundError("Page not found")
    stmt = (
        select(Reel)
        .join(Content, Reel.content_id == Content.id)
        .where(
            Content.container_id == page.container_id,
            Content.deleted_at.is_(None),
            Reel.media_id.is_not(None),
        )
        .order_by(Content.created_at.desc())
        .limit(limit * 4)
    )
    visible = [reel for reel in db.scalars(stmt) if permissions.can_view_content(db, reel.content, viewer)]
    return visible[:limit]


def _page_sources(db: Session, reels: list[Reel]) -> dict[uuid.UUID, PostSource | None]:
    """The page each reel belongs to, keyed by content id. Attribution, nothing more."""
    container_ids = {reel.content.container_id for reel in reels if reel.content is not None}
    if not container_ids:
        return {}
    containers = {
        container.id: container
        for container in db.scalars(select(ContentContainer).where(ContentContainer.id.in_(container_ids)))
    }
    page_containers = {
        container_id for container_id, container in containers.items() if container.kind == ContainerKind.PAGE
    }
    pages = {
        page.container_id: page
        for page in db.scalars(select(Page).where(Page.container_id.in_(page_containers)))
    } if page_containers else {}
    out: dict[uuid.UUID, PostSource | None] = {}
    for reel in reels:
        container = containers.get(reel.content.container_id) if reel.content is not None else None
        page = pages.get(container.id) if container is not None and container.kind == ContainerKind.PAGE else None
        out[reel.content_id] = (
            PostSource(kind="page", name=page.name, slug=page.slug)
            if page is not None and page.deleted_at is None
            else None
        )
    return out


def serialize(db: Session, viewer: User | None, reels: list[Reel]) -> list[ReelOut]:
    if not reels:
        return []
    content_ids = [reel.content_id for reel in reels]
    reaction_counts = _counts(db, "content", content_ids)
    my_reactions = _my_reactions(db, viewer, "content", content_ids)
    comment_rows = db.execute(
        select(Comment.content_id, func.count())
        .where(Comment.content_id.in_(content_ids), Comment.deleted_at.is_(None))
        .group_by(Comment.content_id)
    ).all()
    comment_counts = {row[0]: int(row[1]) for row in comment_rows}
    sources = _page_sources(db, reels)

    out: list[ReelOut] = []
    for reel in reels:
        content = reel.content
        author = db.get(User, content.author_id)
        media = db.get(MediaFile, reel.media_id) if reel.media_id is not None else None
        if media is not None and media.deleted_at is not None:
            media = None
        out.append(
            ReelOut(
                id=reel.id,
                content_id=content.id,
                caption=reel.caption,
                hashtags=hashtags_of(reel),
                media=MediaOut(
                    id=media.id,
                    mime_type=media.mime_type,
        kind=media.kind.value,
                    width=media.width,
                    height=media.height,
                    url=media_service.media_url(media) or "",
                    thumbnail_url=None,
                )
                if media is not None
                else None,
                visibility=content.visibility,
                created_at=content.created_at,
                source=sources.get(content.id),
                author=profile_service.card_for(db, author, viewer) if author else None,
                reaction_count=reaction_counts.get(content.id, 0),
                comment_count=comment_counts.get(content.id, 0),
                share_count=reel.share_count or 0,
                my_reaction=my_reactions.get(content.id),
                is_mine=bool(viewer and content.author_id == viewer.id),
                can_edit=permissions.can(db, viewer, permissions.Capability.EDIT, content=content),
                can_delete=permissions.can(db, viewer, permissions.Capability.DELETE, content=content),
            )
        )
    return out
