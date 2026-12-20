"""Stories: create, read the tray, view, delete.

A story lives for 24 hours. Every read filters on `expires_at`, so expiry needs no
job for correctness; a scheduled cleanup only reclaims rows and files later.

A story is written by a person and, when it belongs to a page, lives in that page's
container. A personal story has no container: its audience stays the author's profile,
exactly as before. A page's story is readable by whoever may see the page, which for a
followers page means its team and its followers, and only the page's team may write,
list the viewers of, or remove one.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.errors import ForbiddenError, NotFoundError, ValidationError
from app.models import ContentContainer, Follow, MediaFile, Page, Story, StoryView, User
from app.models.enums import ContainerKind, FollowStatus, MediaKind, UserRole, UserStatus
from app.schemas.content import PostSource
from app.schemas.stories import PageStoryCard, StoryOut
from app.schemas.user import MediaOut
from app.services import audit, permissions
from app.services import media as media_service
from app.services import pages as page_service
from app.services import profiles as profile_service

STORY_TTL = timedelta(hours=24)
MAX_BODY = 500


@dataclass
class TrayGroup:
    """One tray tile: a person's stories, or a page's."""

    stories: list[Story]
    all_seen: bool
    user: User | None = None
    page: Page | None = None


def now() -> datetime:
    return datetime.now(timezone.utc)


def page_of(db: Session, story: Story) -> Page | None:
    """The page a story belongs to, or None for a personal story."""
    if story.container_id is None:
        return None
    container = db.get(ContentContainer, story.container_id)
    if container is None or container.kind != ContainerKind.PAGE:
        return None
    return db.scalar(select(Page).where(Page.container_id == container.id))


def media_out(db: Session, story: Story) -> MediaOut | None:
    if story.media_id is None:
        return None
    media = db.get(MediaFile, story.media_id)
    if media is None or media.deleted_at is not None:
        return None
    return MediaOut(
        id=media.id,
        mime_type=media.mime_type,
        kind=media.kind.value,
        width=media.width,
        height=media.height,
        url=media_service.media_url(media) or "",
        thumbnail_url=f"/api/v1/media/{media.id}?variant=thumb" if media.thumbnail_key else None,
    )


def source_of(db: Session, story: Story) -> PostSource | None:
    """Attribution only: the page a story was written for, when there is one."""
    page = page_of(db, story)
    if page is None or page.deleted_at is not None:
        return None
    return PostSource(kind="page", name=page.name, slug=page.slug)


def page_card(db: Session, page: Page) -> PageStoryCard:
    avatar = media_service.media_out(db, page.avatar_id) if page.avatar_id is not None else None
    return PageStoryCard(id=page.id, slug=page.slug, name=page.name, accent=page.accent, avatar=avatar)


def story_out(
    db: Session,
    story: Story,
    viewer: User | None,
    *,
    seen: bool | None = None,
    view_count: int | None = None,
) -> StoryOut:
    if seen is None:
        seen = bool(
            viewer is not None
            and db.scalar(
                select(StoryView.id).where(StoryView.story_id == story.id, StoryView.viewer_id == viewer.id)
            )
            is not None
        )
    if view_count is None:
        view_count = len(list(db.scalars(select(StoryView.id).where(StoryView.story_id == story.id))))
    return StoryOut(
        id=story.id,
        body=story.body,
        background=story.background,
        media=media_out(db, story),
        created_at=story.created_at,
        expires_at=story.expires_at,
        seen=seen,
        view_count=view_count,
        is_mine=viewer is not None and story.author_id == viewer.id,
        source=source_of(db, story),
        # The interface must not offer a button the server will refuse, so the permission
        # travels with the story instead of being guessed from the presence of a page.
        can_delete=viewer is not None and _may_manage(db, story, viewer),
    )


def serialize(db: Session, viewer: User | None, stories: list[Story]) -> list[StoryOut]:
    return [story_out(db, story, viewer) for story in stories]


def create_story(
    db: Session,
    author: User,
    *,
    media_id: uuid.UUID | None,
    body: str | None,
    background: str | None,
    page: Page | None = None,
) -> Story:
    if page is not None:
        if page.deleted_at is not None:
            raise NotFoundError("Page not found")
        if page_service.role_of(db, page, author) not in page_service.POSTING_ROLES:
            raise ForbiddenError("Only the page's team can post as the page")

    text = (body or "").strip()
    if media_id is None and not text:
        raise ValidationError("A story needs a photo, a video or some text")
    if len(text) > MAX_BODY:
        raise ValidationError(f"Story text must be {MAX_BODY} characters or fewer")
    if media_id is not None:
        media = db.get(MediaFile, media_id)
        if media is None or media.deleted_at is not None or media.owner_id != author.id:
            raise ValidationError("You can only use your own media")
        if media.kind != MediaKind.ATTACHMENT:
            raise ValidationError("That media cannot be used in a story")
    story = Story(
        author_id=author.id,
        container_id=page.container_id if page is not None else None,
        media_id=media_id,
        body=text or None,
        background=background,
        expires_at=now() + STORY_TTL,
    )
    db.add(story)
    db.flush()
    if page is not None:
        audit.record(db, action="pages.story_created", actor_id=author.id, target_type="story",
                     target_id=story.id, metadata={"page_id": str(page.id)})
    else:
        audit.record(db, action="stories.created", actor_id=author.id, target_type="story", target_id=story.id)
    return story


def can_view_story(db: Session, story: Story, viewer: User | None) -> bool:
    """Deny by default: the author sees their own, everyone else follows the profile."""
    if story.deleted_at is not None or story.expires_at <= now():
        return False
    if story.container_id is not None:
        # The page is the audience, not the person who pressed publish, so its own setting
        # decides: the same rule that decides who may read the page's posts and reels.
        return permissions.can_view_page(db, page_of(db, story), viewer)
    author = db.get(User, story.author_id)
    if author is None or author.status != UserStatus.ACTIVE:
        return False
    if viewer is not None and viewer.id == author.id:
        return True
    if viewer is not None and viewer.role in {UserRole.ADMIN, UserRole.MODERATOR}:
        return True
    if viewer is not None and profile_service.is_blocked_between(db, viewer.id, author.id):
        return False
    return profile_service.can_view_profile(db, author, viewer)


def get_story(db: Session, story_id: uuid.UUID, viewer: User | None) -> Story:
    story = db.get(Story, story_id)
    if story is None or not can_view_story(db, story, viewer):
        raise NotFoundError("Story not found")
    return story


def tray(db: Session, viewer: User) -> list[TrayGroup]:
    """Live stories grouped by author, and by page.

    The viewer comes first, then the people they follow, then the pages they follow.
    Each group carries `all_seen` so the UI can ring unseen authors.
    """
    followed = select(Follow.following_id).where(
        Follow.follower_id == viewer.id, Follow.status == FollowStatus.ACCEPTED
    )
    author_ids = [viewer.id, *list(db.scalars(followed))]
    page_containers = page_service.followed_page_containers(db, viewer)

    where = [Story.author_id.in_(author_ids)]
    if page_containers:
        where.append(Story.container_id.in_(page_containers))
    rows = list(
        db.scalars(
            select(Story)
            .where(Story.expires_at > now(), Story.deleted_at.is_(None), or_(*where))
            .order_by(Story.created_at.asc())
        )
    )
    seen = set(db.scalars(select(StoryView.story_id).where(StoryView.viewer_id == viewer.id)))

    personal: dict[uuid.UUID, list[Story]] = {}
    for_page: dict[uuid.UUID, list[Story]] = {}
    for story in rows:
        if not can_view_story(db, story, viewer):
            continue
        if story.container_id is None:
            personal.setdefault(story.author_id, []).append(story)
        else:
            for_page.setdefault(story.container_id, []).append(story)

    ordered: list[TrayGroup] = []
    for author_id in author_ids:
        stories = personal.get(author_id)
        if not stories:
            continue
        author = db.get(User, author_id)
        if author is None:
            continue
        ordered.append(
            TrayGroup(user=author, stories=stories, all_seen=all(story.id in seen for story in stories))
        )
    if for_page:
        pages = {
            page.container_id: page
            for page in db.scalars(select(Page).where(Page.container_id.in_(for_page.keys())))
        }
        for container_id in page_containers:
            stories = for_page.get(container_id)
            if not stories:
                continue
            page = pages.get(container_id)
            if page is None or page.deleted_at is not None:
                continue
            ordered.append(
                TrayGroup(page=page, stories=stories, all_seen=all(story.id in seen for story in stories))
            )
    return ordered


def page_stories(db: Session, page: Page, viewer: User | None, *, limit: int = 30) -> list[Story]:
    """A page's live stories, for its own surface. Expiry does the hiding."""
    if page.deleted_at is not None:
        raise NotFoundError("Page not found")
    rows = list(
        db.scalars(
            select(Story)
            .where(
                Story.container_id == page.container_id,
                Story.expires_at > now(),
                Story.deleted_at.is_(None),
            )
            .order_by(Story.created_at.asc())
            .limit(limit)
        )
    )
    return [story for story in rows if can_view_story(db, story, viewer)]


def mark_viewed(db: Session, story: Story, viewer: User) -> None:
    if viewer.id == story.author_id:
        return  # the author's own view is not a view
    existing = db.scalar(
        select(StoryView).where(StoryView.story_id == story.id, StoryView.viewer_id == viewer.id)
    )
    if existing is None:
        db.add(StoryView(story_id=story.id, viewer_id=viewer.id))
        db.flush()


def _may_manage(db: Session, story: Story, user: User) -> bool:
    """The person who published it, the page's team, or a moderator."""
    if story.author_id == user.id:
        return True
    if user.role in {UserRole.ADMIN, UserRole.MODERATOR}:
        return True
    page = page_of(db, story)
    if page is None:
        return False
    return page_service.role_of(db, page, user) in page_service.POSTING_ROLES


def viewers(db: Session, story: Story, viewer: User) -> tuple[list[User], int]:
    if not _may_manage(db, story, viewer):
        raise ForbiddenError("Only the author can see who viewed a story")
    rows = list(
        db.scalars(
            select(StoryView).where(StoryView.story_id == story.id).order_by(StoryView.created_at.desc())
        )
    )
    people: list[User] = []
    for row in rows:
        user = db.get(User, row.viewer_id)
        if user is not None:
            people.append(user)
    return people, len(people)


def delete_story(db: Session, story: Story, viewer: User) -> None:
    if not _may_manage(db, story, viewer):
        raise NotFoundError("Story not found")
    story.deleted_at = now()
    db.flush()
    audit.record(db, action="stories.deleted", actor_id=viewer.id, target_type="story", target_id=story.id)


def purge_expired(db: Session) -> int:
    """Reclaim expired stories and their uploads. Correctness never depends on this."""
    rows = list(db.scalars(select(Story).where(Story.expires_at <= now(), Story.deleted_at.is_(None))))
    for story in rows:
        story.deleted_at = now()
        if story.media_id is not None:
            media_service.delete_media(db, db.get(MediaFile, story.media_id))
    db.flush()
    return len(rows)
