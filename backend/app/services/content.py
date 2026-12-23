"""Posts, feed, reactions and comments.

Visibility is never decided here: every read and write asks
`app.services.permissions`. This module only moves data around.
"""

from __future__ import annotations

import base64
import binascii
import uuid
from datetime import datetime, timezone

from sqlalchemy import and_, func, or_, select, tuple_
from sqlalchemy.orm import Session, selectinload

from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from app.models import (
    Comment,
    Content,
    ContentContainer,
    Follow,
    HiddenPost,
    MediaFile,
    Post,
    PostMedia,
    Reaction,
    Repost,
    SavedPost,
    User,
)
from app.models.enums import (
    AudienceVisibility,
    ContainerKind,
    ContentType,
    FollowStatus,
    MediaKind,
    ReactionKind,
)
from app.schemas.content import CommentOut, PostCreate, PostOut, PostSource, PostUpdate, StickerOut
from app.schemas.user import MediaOut
from app.services import audit, permissions
from app.services import media as media_service
from app.services import profiles as profile_service
from app.services import stickers as sticker_service

MAX_PAGE = 30


# --------------------------------------------------------------------------- cursors
def encode_cursor(created_at: datetime, row_id: uuid.UUID) -> str:
    raw = f"{created_at.isoformat()}|{row_id}"
    return base64.urlsafe_b64encode(raw.encode()).decode().rstrip("=")


def decode_cursor(cursor: str) -> tuple[datetime, uuid.UUID]:
    try:
        padded = cursor + "=" * (-len(cursor) % 4)
        raw = base64.urlsafe_b64decode(padded).decode()
        timestamp, row_id = raw.split("|", 1)
        return datetime.fromisoformat(timestamp), uuid.UUID(row_id)
    except (ValueError, binascii.Error, UnicodeDecodeError) as exc:
        raise ValidationError("Invalid pagination cursor") from exc


# ----------------------------------------------------------------------------- posts
def _word_filter(db: Session, author: User, text: str) -> None:
    """Run a post or a comment body through the owner's word list.

    The list is empty until the owner fills it, so this costs one query on a write and
    changes nothing for anybody until a rule exists.
    """
    from app.services import banned_words as word_service

    word_service.enforce(db, actor=author, text=text, field="text")


def _queue_review(db: Session, author: User, text: str, *, target_type: str, target_id) -> None:
    """After the row exists, let a review rule put it in the moderation queue."""
    from app.services import banned_words as word_service

    word_service.queue_for_review(db, actor=author, text=text, target_type=target_type, target_id=target_id)


def create_post(db: Session, author: User, payload: PostCreate) -> Post:
    container = permissions.user_container(db, author)
    permissions.require(db, author, permissions.Capability.CREATE, container=container)
    _word_filter(db, author, payload.body)

    from app.services import platform_settings

    limit = int(platform_settings.get(db, "post_media_limit"))
    if len(payload.media_ids) > limit:
        raise ValidationError(f"A post can carry {limit} attachments")

    media_rows: list[MediaFile] = []
    for media_id in payload.media_ids:
        media = db.get(MediaFile, media_id)
        if media is None or media.deleted_at is not None or media.owner_id != author.id:
            raise ValidationError("You can only attach your own media")
        if media.kind != MediaKind.ATTACHMENT:
            raise ValidationError("That media cannot be attached to a post")
        media_rows.append(media)

    if payload.sticker_id:
        if media_rows:
            raise ValidationError("A post can carry a sticker or attachments, not both")
        if not sticker_service.exists(payload.sticker_id):
            raise ValidationError("Unknown sticker")

    content = Content(
        container_id=container.id,
        author_id=author.id,
        visibility=payload.visibility,
        content_type=ContentType.POST,
    )
    db.add(content)
    db.flush()

    post = Post(
        content_id=content.id,
        body=payload.body,
        background=payload.background,
        link_url=payload.link_url,
        location=payload.location,
        sticker_id=payload.sticker_id,
    )
    db.add(post)
    db.flush()

    for position, media in enumerate(media_rows):
        db.add(PostMedia(post_id=post.id, media_id=media.id, position=position))
    db.flush()
    audit.record(db, action="content.post_created", actor_id=author.id, target_type="post", target_id=post.id)
    _queue_review(db, author, payload.body, target_type="post", target_id=post.id)
    return post


def get_post(db: Session, post_id: uuid.UUID, viewer: User | None) -> Post:
    post = db.get(Post, post_id)
    if post is None:
        raise NotFoundError("Post not found")
    if not permissions.can_view_content(db, post.content, viewer):
        raise NotFoundError("Post not found")
    return post


def update_post(db: Session, user: User, post: Post, payload: PostUpdate) -> Post:
    permissions.require(db, user, permissions.Capability.EDIT, content=post.content)
    fields = payload.model_dump(exclude_unset=True)
    if "body" in fields and not fields["body"] and not post.sticker_id:
        raise ValidationError("A post needs some text")
    for field, value in fields.items():
        if field == "visibility":
            post.content.visibility = value
        else:
            setattr(post, field, value)
    if fields:
        post.edited_at = datetime.now(timezone.utc)
        audit.record(db, action="content.post_edited", actor_id=user.id, target_type="post", target_id=post.id,
                     metadata={"fields": sorted(fields)})
    db.flush()
    return post


def delete_post(db: Session, user: User, post: Post) -> None:
    permissions.require(db, user, permissions.Capability.DELETE, content=post.content)
    post.content.deleted_at = datetime.now(timezone.utc)
    db.flush()
    audit.record(db, action="content.post_deleted", actor_id=user.id, target_type="post", target_id=post.id)


# ------------------------------------------------------------------------------ feed
def feed(db: Session, viewer: User, *, scope: str = "following", limit: int = 20,
         cursor: str | None = None) -> tuple[list[Post], str | None]:
    limit = max(1, min(limit, MAX_PAGE))
    stmt = (
        select(Post)
        .join(Content, Post.content_id == Content.id)
        .join(ContentContainer, ContentContainer.id == Content.container_id)
        # The personal feed carries personal posts and the pages a person follows; a
        # group's posts live in the group.
        .where(Content.deleted_at.is_(None))
    )

    from app.services import pages as page_service

    if scope == "following":
        followed = select(Follow.following_id).where(
            Follow.follower_id == viewer.id, Follow.status == FollowStatus.ACCEPTED
        )
        stmt = stmt.where(
            or_(
                and_(
                    ContentContainer.kind == ContainerKind.USER,
                    or_(Content.author_id == viewer.id, Content.author_id.in_(followed)),
                ),
                and_(
                    ContentContainer.kind == ContainerKind.PAGE,
                    Content.container_id.in_(page_service.followed_page_containers(db, viewer)),
                ),
            )
        )
    elif scope == "discover":
        stmt = stmt.where(
            Content.visibility == AudienceVisibility.PUBLIC,
            ContentContainer.kind == ContainerKind.USER,
        )
    else:
        raise ValidationError("Unknown feed scope")

    hidden = select(HiddenPost.content_id).where(HiddenPost.user_id == viewer.id)
    stmt = stmt.where(Content.id.notin_(hidden))

    if cursor:
        created_at, row_id = decode_cursor(cursor)
        stmt = stmt.where(tuple_(Content.created_at, Content.id) < (created_at, row_id))

    stmt = stmt.order_by(Content.created_at.desc(), Content.id.desc()).limit(limit * 4)
    candidates = list(db.scalars(stmt))

    ctx = permissions.ViewerContext(db, viewer, [post.content for post in candidates])
    visible: list[Post] = []
    for post in candidates:
        if permissions.can_view_content(db, post.content, viewer, ctx):
            visible.append(post)
        if len(visible) >= limit:
            break

    # The trend weighs in after the window is chosen: a boosted post rises inside what the
    # reader was going to see anyway, a suppressed one falls behind it, and nothing new is
    # pulled in or hidden. Only the discover scope is weighted - a personal feed stays the
    # people you chose to follow, in the order they wrote.
    if scope == "discover" and visible:
        from app.services import trend as trend_service

        visible = trend_service.rank(db, visible)

    next_cursor = None
    if len(visible) == limit:
        last = visible[-1].content
        next_cursor = encode_cursor(last.created_at, last.id)
    return visible, next_cursor


# ------------------------------------------------------------------------ reactions
def set_reaction(db: Session, user: User, *, target_type: str, target_id: uuid.UUID,
                 kind: ReactionKind, content: Content) -> None:
    permissions.require(db, user, permissions.Capability.COMMENT, content=content)
    existing = db.scalar(
        select(Reaction).where(
            Reaction.user_id == user.id, Reaction.target_type == target_type, Reaction.target_id == target_id
        )
    )
    if existing is None:
        db.add(Reaction(user_id=user.id, target_type=target_type, target_id=target_id, kind=kind))
    else:
        existing.kind = kind
    db.flush()
    _notify_reaction(db, user, target_type, target_id)


def remove_reaction(db: Session, user: User, *, target_type: str, target_id: uuid.UUID) -> None:
    existing = db.scalar(
        select(Reaction).where(
            Reaction.user_id == user.id, Reaction.target_type == target_type, Reaction.target_id == target_id
        )
    )
    if existing is None:
        raise NotFoundError("You have not reacted to that")
    db.delete(existing)
    db.flush()


# ------------------------------------------------------------------------- comments
def list_content_comments(db: Session, content: Content, viewer: User | None, *, limit: int = 20,
                          cursor: str | None = None) -> tuple[list[Comment], str | None]:
    """Comments belong to a content row, so posts and reels share one reader."""
    limit = max(1, min(limit, MAX_PAGE))
    stmt = select(Comment).where(Comment.content_id == content.id, Comment.deleted_at.is_(None))
    if cursor:
        created_at, row_id = decode_cursor(cursor)
        stmt = stmt.where(tuple_(Comment.created_at, Comment.id) > (created_at, row_id))
    stmt = stmt.order_by(Comment.created_at.asc(), Comment.id.asc()).limit(limit + 1)
    rows = list(db.scalars(stmt))
    next_cursor = None
    if len(rows) > limit:
        rows = rows[:limit]
        last = rows[-1]
        next_cursor = encode_cursor(last.created_at, last.id)
    return rows, next_cursor


def list_comments(db: Session, post: Post, viewer: User | None, *, limit: int = 20,
                  cursor: str | None = None) -> tuple[list[Comment], str | None]:
    return list_content_comments(db, post.content, viewer, limit=limit, cursor=cursor)


def _enforce_comment_policy(db: Session, user: User, content: Content) -> None:
    """A personal post or reel answers to its author's own comment setting.

    Group and page content is left to the container's roles: the author of a group post
    does not get to close the group's comments from their account settings.
    """
    container = db.get(ContentContainer, content.container_id)
    if container is None or container.kind != ContainerKind.USER or container.owner_id == user.id:
        return
    author = db.get(User, container.owner_id)
    if author is None:
        return
    from app.services import profiles as profile_service

    if profile_service.can_comment(db, author, user):
        return
    if author.settings.who_can_comment == "nobody":
        raise ForbiddenError("This account has turned comments off")
    raise ForbiddenError("This account only accepts comments from its followers")


def add_content_comment(db: Session, user: User, content: Content, body: str, parent_id: uuid.UUID | None,
                        *, target_type: str, target_id: uuid.UUID) -> Comment:
    """Add a comment to any content row (a post or a reel)."""
    _enforce_comment_policy(db, user, content)
    _word_filter(db, user, body)
    permissions.require(db, user, permissions.Capability.COMMENT, content=content)
    if parent_id is not None:
        parent = db.get(Comment, parent_id)
        if parent is None or parent.content_id != content.id or parent.deleted_at is not None:
            raise ValidationError("You can only reply to a comment on this post")
    comment = Comment(content_id=content.id, author_id=user.id, body=body, parent_id=parent_id)
    db.add(comment)
    db.flush()
    audit.record(db, action="content.comment_created", actor_id=user.id, target_type="comment", target_id=comment.id)
    _queue_review(db, user, body, target_type="comment", target_id=comment.id)
    _notify_comment(db, user, content, comment, parent_id, target_type=target_type, target_id=target_id)
    return comment


def add_comment(db: Session, user: User, post: Post, body: str, parent_id: uuid.UUID | None) -> Comment:
    return add_content_comment(db, user, post.content, body, parent_id, target_type="post", target_id=post.id)


def get_comment(db: Session, comment_id: uuid.UUID, viewer: User | None) -> Comment:
    comment = db.get(Comment, comment_id)
    if comment is None or comment.deleted_at is not None:
        raise NotFoundError("Comment not found")
    content = db.get(Content, comment.content_id)
    if content is None or not permissions.can_view_content(db, content, viewer):
        raise NotFoundError("Comment not found")
    return comment


def update_comment(db: Session, user: User, comment: Comment, body: str) -> Comment:
    if comment.author_id != user.id and not user.is_staff:
        raise ForbiddenError("You can only edit your own comments")
    comment.body = body
    comment.edited_at = datetime.now(timezone.utc)
    db.flush()
    return comment


def delete_comment(db: Session, user: User, comment: Comment) -> None:
    content = db.get(Content, comment.content_id)
    allowed = (
        comment.author_id == user.id
        or user.is_staff
        or (content is not None and permissions.can(db, user, permissions.Capability.MODERATE, content=content))
    )
    if not allowed:
        raise ForbiddenError("You can only delete your own comments")
    comment.deleted_at = datetime.now(timezone.utc)
    db.flush()


# ---------------------------------------------------------------- saved and hidden
def save_post(db: Session, user: User, post: Post) -> None:
    if not permissions.can_view_content(db, post.content, user):
        raise NotFoundError("Post not found")
    existing = db.scalar(
        select(SavedPost).where(SavedPost.user_id == user.id, SavedPost.content_id == post.content_id)
    )
    if existing is not None:
        raise ConflictError("Post already saved")
    db.add(SavedPost(user_id=user.id, content_id=post.content_id))
    db.flush()


def unsave_post(db: Session, user: User, post: Post) -> None:
    existing = db.scalar(
        select(SavedPost).where(SavedPost.user_id == user.id, SavedPost.content_id == post.content_id)
    )
    if existing is None:
        raise NotFoundError("Post is not saved")
    db.delete(existing)
    db.flush()


def hide_post(db: Session, user: User, post: Post, reason: str | None = None) -> None:
    if not permissions.can_view_content(db, post.content, user):
        raise NotFoundError("Post not found")
    existing = db.scalar(
        select(HiddenPost).where(HiddenPost.user_id == user.id, HiddenPost.content_id == post.content_id)
    )
    if existing is None:
        db.add(HiddenPost(user_id=user.id, content_id=post.content_id, reason=reason))
    db.flush()


def saved_posts(db: Session, user: User, *, limit: int = 20) -> list[Post]:
    stmt = (
        select(Post)
        .join(SavedPost, SavedPost.content_id == Post.content_id)
        .join(Content, Content.id == Post.content_id)
        .where(SavedPost.user_id == user.id, Content.deleted_at.is_(None))
        .order_by(SavedPost.created_at.desc())
        .limit(limit)
    )
    return [post for post in db.scalars(stmt) if permissions.can_view_content(db, post.content, user)]


# -------------------------------------------------------------------- serialisation
def _media_out(media: MediaFile) -> MediaOut:
    return MediaOut(
        id=media.id,
        mime_type=media.mime_type,
        kind=media.kind.value,
        width=media.width,
        height=media.height,
        url=media_service.media_url(media) or "",
        thumbnail_url=f"/api/v1/media/{media.id}?variant=thumb",
    )


def _sticker_out(sticker_id: str | None) -> StickerOut | None:
    if not sticker_id:
        return None
    item = sticker_service.get(sticker_id)
    return StickerOut(**item) if item is not None else None


def _counts(db: Session, target_type: str, ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
    if not ids:
        return {}
    rows = db.execute(
        select(Reaction.target_id, func.count())
        .where(Reaction.target_type == target_type, Reaction.target_id.in_(ids))
        .group_by(Reaction.target_id)
    ).all()
    return {row[0]: int(row[1]) for row in rows}


def _counts_by_kind(db: Session, target_type: str,
                     ids: list[uuid.UUID]) -> dict[uuid.UUID, dict[ReactionKind, int]]:
    """Tallies per target and kind, for feeds that show what people picked."""
    if not ids:
        return {}
    rows = db.execute(
        select(Reaction.target_id, Reaction.kind, func.count())
        .where(Reaction.target_type == target_type, Reaction.target_id.in_(ids))
        .group_by(Reaction.target_id, Reaction.kind)
    ).all()
    out: dict[uuid.UUID, dict[ReactionKind, int]] = {}
    for target_id, kind, count in rows:
        out.setdefault(target_id, {})[kind] = int(count)
    return out


def _my_reactions(db: Session, viewer: User | None, target_type: str,
                  ids: list[uuid.UUID]) -> dict[uuid.UUID, ReactionKind]:
    if viewer is None or not ids:
        return {}
    rows = db.scalars(
        select(Reaction).where(
            Reaction.user_id == viewer.id, Reaction.target_type == target_type, Reaction.target_id.in_(ids)
        )
    )
    return {row.target_id: row.kind for row in rows}


def _sources(db: Session, viewer: User | None, posts: list[Post]) -> dict[uuid.UUID, PostSource | None]:
    """The group or page a post belongs to, when the viewer may know it exists.

    A personal post has no source. A group's name is attached only if the viewer can see
    that group: attribution must never become a side channel that reveals a private
    group's name, and it must not change who can read the post.
    """
    from app.models import Group, Page
    from app.models.enums import GroupPrivacy

    container_ids = {post.content.container_id for post in posts}
    if not container_ids:
        return {}
    containers = {
        container.id: container
        for container in db.scalars(select(ContentContainer).where(ContentContainer.id.in_(container_ids)))
    }
    groups = {
        group.container_id: group
        for group in db.scalars(select(Group).where(Group.container_id.in_(container_ids)))
    }
    pages = {
        page.container_id: page
        for page in db.scalars(select(Page).where(Page.container_id.in_(container_ids)))
    }
    out: dict[uuid.UUID, PostSource | None] = {}
    for post in posts:
        container = containers.get(post.content.container_id)
        if container is None or container.kind == ContainerKind.USER:
            out[post.id] = None
            continue
        if container.kind == ContainerKind.PAGE:
            page = pages.get(container.id)
            out[post.id] = (
                PostSource(kind="page", name=page.name, slug=page.slug)
                if page is not None and page.deleted_at is None
                else None
            )
            continue
        group = groups.get(container.id)
        if group is None or group.deleted_at is not None:
            out[post.id] = None
            continue
        visible = group.privacy == GroupPrivacy.PUBLIC or (
            viewer is not None and permissions.container_role(db, container, viewer) is not None
        )
        out[post.id] = (
            PostSource(kind="group", name=group.name, slug=group.slug) if visible else None
        )
    return out


def serialize_posts(
    db: Session,
    viewer: User | None,
    posts: list[Post],
    *,
    reposts: dict[uuid.UUID, Repost] | None = None,
    reposter: User | None = None,
) -> list[PostOut]:
    """Turn posts into what the client reads.

    `reposts` and `reposter` are for a profile timeline: they mark which entries are on the
    profile because the profile's owner carried them, and who that owner is.
    """
    if not posts:
        return []
    sources = _sources(db, viewer, posts)
    content_ids = [post.content_id for post in posts]
    reaction_counts = _counts_by_kind(db, "content", content_ids)
    my_reactions = _my_reactions(db, viewer, "content", content_ids)
    comment_rows = db.execute(
        select(Comment.content_id, func.count())
        .where(Comment.content_id.in_(content_ids), Comment.deleted_at.is_(None))
        .group_by(Comment.content_id)
    ).all()
    comment_counts = {row[0]: int(row[1]) for row in comment_rows}
    saved_ids: set[uuid.UUID] = set()
    if viewer is not None:
        saved_ids = set(
            db.scalars(
                select(SavedPost.content_id).where(
                    SavedPost.user_id == viewer.id, SavedPost.content_id.in_(content_ids)
                )
            )
        )

    media_rows = list(
        db.scalars(
            select(PostMedia)
            .where(PostMedia.post_id.in_([post.id for post in posts]))
            .order_by(PostMedia.position)
        )
    )
    media_by_post: dict[uuid.UUID, list[MediaFile]] = {}
    media_ids = {row.media_id for row in media_rows}
    media_files = {
        media.id: media
        for media in db.scalars(select(MediaFile).where(MediaFile.id.in_(media_ids)))
    } if media_ids else {}
    for row in media_rows:
        media = media_files.get(row.media_id)
        if media is not None and media.deleted_at is None:
            media_by_post.setdefault(row.post_id, []).append(media)

    ctx = permissions.ViewerContext(db, viewer, [post.content for post in posts])
    authors = {post.content.author_id: ctx.author(post.content.author_id) for post in posts}
    card_people = [author for author in authors.values() if author is not None]
    if reposter is not None:
        card_people.append(reposter)
    cards = profile_service.cards_for(db, viewer, card_people)
    from app.services import reposts as repost_service

    repost_counts = repost_service.counts(db, [post.id for post in posts])
    my_reposts = repost_service.mine(db, viewer, [post.id for post in posts])

    out: list[PostOut] = []
    for post in posts:
        author = authors.get(post.content.author_id)
        content = post.content
        gone = content.deleted_at is not None
        out.append(
            PostOut(
                id=post.id,
                # A deleted original is served as a tombstone: the entry keeps its place on
                # the profile and loses everything that belonged to the content.
                body="" if gone else post.body,
                background=None if gone else post.background,
                link_url=None if gone else post.link_url,
                location=None if gone else post.location,
                visibility=content.visibility,
                created_at=content.created_at,
                edited_at=post.edited_at,
                author=cards.get(author.id) if author else None,
                source=sources.get(post.id),
                media=[] if gone else [_media_out(media) for media in media_by_post.get(post.id, [])],
                sticker=None if gone else _sticker_out(post.sticker_id),
                reaction_count=0 if gone else sum(reaction_counts.get(content.id, {}).values()),
                reaction_counts={} if gone else reaction_counts.get(content.id, {}),
                comment_count=0 if gone else comment_counts.get(content.id, 0),
                my_reaction=None if gone else my_reactions.get(content.id),
                saved=content.id in saved_ids,
                can_edit=False if gone else permissions.can(
                    db, viewer, permissions.Capability.EDIT, content=content, ctx=ctx
                ),
                can_delete=False if gone else permissions.can(
                    db, viewer, permissions.Capability.DELETE, content=content, ctx=ctx
                ),
                deleted=gone,
                repost_count=repost_counts.get(post.id, 0),
                reposted=post.id in my_reposts,
                reposted_by=cards.get(reposter.id) if reposter is not None and (reposts or {}).get(post.id) else None,
                reposted_at=(reposts or {}).get(post.id).created_at if (reposts or {}).get(post.id) else None,
            )
        )
    return out


def serialize_comments(db: Session, viewer: User | None, comments: list[Comment]) -> list[CommentOut]:
    if not comments:
        return []
    ids = [comment.id for comment in comments]
    reaction_counts = _counts_by_kind(db, "comment", ids)
    my_reactions = _my_reactions(db, viewer, "comment", ids)
    author_ids = {comment.author_id for comment in comments}
    authors = {
        author.id: author
        for author in db.scalars(
            select(User).options(selectinload(User.profile)).where(User.id.in_(author_ids))
        )
    }
    cards = profile_service.cards_for(db, viewer, list(authors.values()))
    out: list[CommentOut] = []
    for comment in comments:
        author = authors.get(comment.author_id)
        is_staff = bool(viewer and viewer.is_staff)
        owns = bool(viewer and comment.author_id == viewer.id)
        out.append(
            CommentOut(
                id=comment.id,
                content_id=comment.content_id,
                parent_id=comment.parent_id,
                body=comment.body,
                created_at=comment.created_at,
                edited_at=comment.edited_at,
                author=cards.get(author.id) if author else None,
                reaction_count=sum(reaction_counts.get(comment.id, {}).values()),
                reaction_counts=reaction_counts.get(comment.id, {}),
                my_reaction=my_reactions.get(comment.id),
                can_edit=owns or is_staff,
                can_delete=owns or is_staff,
            )
        )
    return out


def profile_timeline(db: Session, author: User, viewer: User | None, *, limit: int = 20) -> list[PostOut]:
    """A profile's timeline: what this person wrote and what they carried, newest first."""
    from app.services import reposts as repost_service

    entries = repost_service.timeline(db, author, viewer, limit=limit)
    posts = [post for post, _ in entries]
    reposts = {post.id: row for post, row in entries if row is not None}
    return serialize_posts(db, viewer, posts, reposts=reposts, reposter=author)


def posts_by_author(db: Session, author: User, viewer: User | None, *, limit: int = 20) -> list[Post]:
    # A person's timeline is their personal container only: a group post is the
    # group's content and must not appear on the author's profile.
    stmt = (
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
    )
    visible = [
        post for post in db.scalars(stmt) if permissions.can_view_content(db, post.content, viewer)
    ]
    return visible[:limit]


def content_of_comment(db: Session, comment: Comment) -> Content:
    content = db.get(Content, comment.content_id)
    if content is None:
        raise NotFoundError("Comment not found")
    return content


def reaction_summary(db: Session, viewer: User | None, *, target_type: str, target_id: uuid.UUID) -> dict:
    rows = db.execute(
        select(Reaction.kind, func.count())
        .where(Reaction.target_type == target_type, Reaction.target_id == target_id)
        .group_by(Reaction.kind)
    ).all()
    counts = {kind: int(count) for kind, count in rows}
    mine = None
    if viewer is not None:
        mine = db.scalar(
            select(Reaction.kind).where(
                Reaction.user_id == viewer.id, Reaction.target_type == target_type, Reaction.target_id == target_id
            )
        )
    return {"reaction_count": sum(counts.values()), "my_reaction": mine, "reaction_counts": counts}


def _notify_reaction(db: Session, user: User, target_type: str, target_id: uuid.UUID) -> None:
    from app.models.enums import NotificationType
    from app.services import notifications as notification_service

    if target_type == "content":
        content = db.get(Content, target_id)
        if content is None:
            return
        notification_service.notify(
            db,
            recipient_id=content.author_id,
            actor_id=user.id,
            kind=NotificationType.REACTION,
            target_type="post",
            target_id=target_id,
        )
    else:
        comment = db.get(Comment, target_id)
        if comment is None:
            return
        notification_service.notify(
            db,
            recipient_id=comment.author_id,
            actor_id=user.id,
            kind=NotificationType.REACTION,
            target_type="comment",
            target_id=comment.id,
        )


def _notify_comment(db: Session, user: User, content: Content, comment: Comment, parent_id: uuid.UUID | None,
                    *, target_type: str, target_id: uuid.UUID) -> None:
    from app.models.enums import NotificationType
    from app.services import notifications as notification_service

    # A comment lives on a content row; the reader needs the post's own id to be taken to
    # the post rather than to the top of the feed, so it is resolved once here.
    post_id = db.scalar(select(Post.id).where(Post.content_id == content.id))
    extra = {"post_id": str(post_id)} if post_id else {}

    notification_service.notify(
        db,
        recipient_id=content.author_id,
        actor_id=user.id,
        kind=NotificationType.COMMENT,
        target_type=target_type,
        target_id=target_id,
        # The post id travels with the notification so the reader can be taken to the post
        # itself rather than to the top of the feed.
        payload={"excerpt": comment.body[:120], **extra},
    )
    if parent_id is not None:
        parent = db.get(Comment, parent_id)
        if parent is not None:
            notification_service.notify(
                db,
                recipient_id=parent.author_id,
                actor_id=user.id,
                kind=NotificationType.REPLY,
                target_type="comment",
                target_id=comment.id,
                payload={"excerpt": comment.body[:120], **extra},
            )
