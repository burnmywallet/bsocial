"""Pages: create, discover, follow, run, and post as a page.

Membership and roles live on `ContainerMember`, the same table the capability checks
already use, so a page cannot invent a second permission rule. The page's own audience
setting decides who may read it and the content it holds: a public page is readable by
anyone, a followers page only by its team and its followers.

Who may do what, in one place:
  owner     - everything, including roles, deletion and the page's identity
  admin     - edit the page, post as it, remove followers and editors
  moderator - the page's editor: post as the page
  member    - a follower: reads the page and its posts
"""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from app.models import (
    Comment,
    ContainerMember,
    Content,
    ContentContainer,
    MediaFile,
    Page,
    Post,
    PostMedia,
    Reaction,
    User,
)
from app.models.enums import (
    AudienceVisibility,
    ContainerKind,
    ContainerRole,
    ContentType,
    MediaKind,
    PageCategory,
    UserStatus,
)
from app.schemas.content import PostCreate
from app.schemas.pages import PageOut
from app.services import audit, permissions
from app.services import media as media_service
from app.services import profiles as profile_service
from app.services import stickers as sticker_service

MAX_NAME = 120
MAX_ABOUT = 2000
MAX_WEBSITE = 200
MAX_LOCATION = 120
MAX_PAGE = 30
SLUG_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$")
RESERVED_SLUGS = {"new", "create", "admin", "api", "settings", "discover"}
MANAGING_ROLES = {ContainerRole.OWNER, ContainerRole.ADMIN, ContainerRole.MODERATOR}
POSTING_ROLES = {ContainerRole.OWNER, ContainerRole.ADMIN, ContainerRole.MODERATOR}
DEFAULT_ACCENT = "#8b5cf6"


def now() -> datetime:
    return datetime.now(timezone.utc)


def slugify(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    base = re.sub(r"-{2,}", "-", base)[:60].strip("-")
    return base or "page"


def validate_slug(slug: str) -> str:
    cleaned = slug.strip().lower()
    if not SLUG_RE.match(cleaned):
        raise ValidationError("A page address needs 3-60 characters: a-z, 0-9 and dashes")
    if cleaned in RESERVED_SLUGS:
        raise ValidationError("That page address is reserved")
    return cleaned


def _unique_slug(db: Session, base: str) -> str:
    candidate = base
    suffix = 1
    while db.scalar(select(Page.id).where(Page.slug == candidate)) is not None:
        suffix += 1
        tail = f"-{suffix}"
        candidate = base[: 60 - len(tail)] + tail
    return candidate


def role_of(db: Session, page: Page, user: User | None) -> ContainerRole | None:
    return permissions.container_role(db, page.container, user)


def _follower_count(db: Session, page: Page) -> int:
    return int(
        db.scalar(select(func.count()).where(ContainerMember.container_id == page.container_id)) or 0
    )


def _post_count(db: Session, page: Page) -> int:
    return int(
        db.scalar(
            select(func.count())
            .select_from(Post)
            .join(Content, Post.content_id == Content.id)
            .where(
                Content.container_id == page.container_id,
                Content.deleted_at.is_(None),
                Content.content_type == ContentType.POST,
            )
        )
        or 0
    )


def serialize(db: Session, viewer: User | None, pages: list[Page]) -> list[PageOut]:
    out: list[PageOut] = []
    for page in pages:
        role = role_of(db, page, viewer)
        out.append(
            PageOut(
                id=page.id,
                slug=page.slug,
                name=page.name,
                category=page.category,
                about=page.about,
                website=page.website,
                location=page.location,
                accent=page.accent,
                privacy=page.privacy,
                created_at=page.created_at,
                follower_count=_follower_count(db, page),
                post_count=_post_count(db, page),
                my_role=role,
                is_following=role is not None,
                can_manage=role in {ContainerRole.OWNER, ContainerRole.ADMIN},
                can_post=role in POSTING_ROLES,
                avatar=media_service.media_out(db, page.avatar_id),
                cover=media_service.media_out(db, page.cover_id),
            )
        )
    return out


def create_page(
    db: Session,
    owner: User,
    *,
    name: str,
    slug: str | None,
    category: PageCategory,
    about: str | None,
    website: str | None,
    location: str | None,
    accent: str | None,
) -> Page:
    cleaned_name = name.strip()
    if not 2 <= len(cleaned_name) <= MAX_NAME:
        raise ValidationError(f"A page name needs 2 to {MAX_NAME} characters")
    from app.services import banned_words as word_service

    word_service.enforce(db, actor=owner, text=cleaned_name, field="page name")
    word_service.enforce(db, actor=owner, text=about, field="page description")
    if about and len(about) > MAX_ABOUT:
        raise ValidationError(f"About must be {MAX_ABOUT} characters or fewer")
    if website and len(website) > MAX_WEBSITE:
        raise ValidationError(f"A website address must be {MAX_WEBSITE} characters or fewer")
    if location and len(location) > MAX_LOCATION:
        raise ValidationError(f"A location must be {MAX_LOCATION} characters or fewer")

    wanted = validate_slug(slug) if slug else slugify(cleaned_name)
    if db.scalar(select(Page.id).where(Page.slug == wanted)) is not None:
        if slug:
            raise ConflictError("That page address is taken")
        wanted = _unique_slug(db, wanted)

    container = ContentContainer(kind=ContainerKind.PAGE, owner_id=owner.id, display_name=cleaned_name)
    db.add(container)
    db.flush()
    db.add(ContainerMember(container_id=container.id, user_id=owner.id, role=ContainerRole.OWNER))
    db.flush()

    page = Page(
        container_id=container.id,
        slug=wanted,
        name=cleaned_name,
        category=category,
        about=(about or "").strip() or None,
        website=(website or "").strip() or None,
        location=(location or "").strip() or None,
        accent=(accent or DEFAULT_ACCENT).lower(),
    )
    db.add(page)
    db.flush()
    audit.record(db, action="pages.created", actor_id=owner.id, target_type="page", target_id=page.id)
    return page


def get_page(db: Session, page_id: uuid.UUID, viewer: User | None) -> Page:
    page = db.get(Page, page_id)
    if page is None or page.deleted_at is not None:
        raise NotFoundError("Page not found")
    return page


def by_slug(db: Session, slug: str) -> Page:
    page = db.scalar(select(Page).where(Page.slug == slug.strip().lower()))
    if page is None or page.deleted_at is not None:
        raise NotFoundError("Page not found")
    return page


def discover(
    db: Session, viewer: User | None, *, q: str | None = None, category: PageCategory | None = None,
    limit: int = 20, offset: int = 0,
) -> tuple[list[Page], int]:
    limit = max(1, min(limit, MAX_PAGE))
    stmt = select(Page).where(Page.deleted_at.is_(None))
    if q:
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(Page.name.ilike(pattern), Page.slug.ilike(pattern), Page.about.ilike(pattern))
        )
    if category is not None:
        stmt = stmt.where(Page.category == category)
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = list(db.scalars(stmt.order_by(Page.created_at.desc()).limit(limit).offset(offset)))
    return rows, int(total)


def _image_id(db: Session, user: User, media_id) -> uuid.UUID | None:
    """Only the uploader's own image may become a page picture."""
    if media_id is None:
        return None
    media = db.get(MediaFile, media_id)
    if media is None or media.deleted_at is not None or media.owner_id != user.id:
        raise ValidationError("You can only use an image you uploaded")
    if not (media.mime_type or "").startswith("image/"):
        raise ValidationError("A page picture has to be an image")
    return media.id


def update_page(db: Session, user: User, page: Page, fields: dict) -> Page:
    role = role_of(db, page, user)
    if role not in {ContainerRole.OWNER, ContainerRole.ADMIN}:
        raise ForbiddenError("Only the page's owner or an admin can change it")
    if fields.get("name") is not None:
        cleaned = fields["name"].strip()
        if not 2 <= len(cleaned) <= MAX_NAME:
            raise ValidationError(f"A page name needs 2 to {MAX_NAME} characters")
        page.name = cleaned
        page.container.display_name = cleaned
    if "about" in fields:
        page.about = (fields["about"] or "").strip() or None
    if "website" in fields:
        page.website = (fields["website"] or "").strip() or None
    if "location" in fields:
        page.location = (fields["location"] or "").strip() or None
    if fields.get("accent"):
        page.accent = fields["accent"].lower()
    if "privacy" in fields:
        page.privacy = fields["privacy"]
    if fields.get("category"):
        if role != ContainerRole.OWNER:
            raise ForbiddenError("Only the owner can change a page's category")
        page.category = fields["category"]
    for field in ("avatar_id", "cover_id"):
        if field in fields:
            setattr(page, field, _image_id(db, user, fields[field]))
    db.flush()
    audit.record(db, action="pages.updated", actor_id=user.id, target_type="page", target_id=page.id,
                 metadata={"fields": sorted(fields)})
    return page


def delete_page(db: Session, user: User, page: Page) -> None:
    if role_of(db, page, user) != ContainerRole.OWNER:
        raise ForbiddenError("Only the owner can delete a page")
    page.deleted_at = now()
    page.container.is_active = False
    db.flush()
    audit.record(db, action="pages.deleted", actor_id=user.id, target_type="page", target_id=page.id)


def follow(db: Session, page: Page, user: User) -> None:
    if page.deleted_at is not None:
        raise NotFoundError("Page not found")
    if user.status != UserStatus.ACTIVE:
        raise ForbiddenError("Your account cannot follow pages")
    if role_of(db, page, user) is not None:
        raise ConflictError("You already follow this page")
    db.add(ContainerMember(container_id=page.container_id, user_id=user.id, role=ContainerRole.MEMBER))
    db.flush()
    audit.record(db, action="pages.followed", actor_id=user.id, target_type="page", target_id=page.id)


def unfollow(db: Session, page: Page, user: User) -> None:
    membership = db.scalar(
        select(ContainerMember).where(
            ContainerMember.container_id == page.container_id, ContainerMember.user_id == user.id
        )
    )
    if membership is None:
        raise NotFoundError("You do not follow that page")
    if membership.role != ContainerRole.MEMBER:
        raise ConflictError("A page manager cannot unfollow; hand the role over or leave the page first")
    db.delete(membership)
    db.flush()
    audit.record(db, action="pages.unfollowed", actor_id=user.id, target_type="page", target_id=page.id)


def followers(db: Session, page: Page, *, limit: int = 50, offset: int = 0) -> tuple[list[User], int]:
    """Who follows the page. Roles are not exposed here: a follower sees fellow followers."""
    rows = list(
        db.scalars(
            select(ContainerMember)
            .where(ContainerMember.container_id == page.container_id)
            .order_by(ContainerMember.created_at.asc())
        )
    )
    people: list[User] = []
    for row in rows:
        user = db.get(User, row.user_id)
        if user is not None and user.status == UserStatus.ACTIVE:
            people.append(user)
    return people[offset : offset + limit], len(people)


def members(db: Session, page: Page, viewer: User) -> list[tuple[User, ContainerRole]]:
    if role_of(db, page, viewer) not in {ContainerRole.OWNER, ContainerRole.ADMIN}:
        raise ForbiddenError("Only the page's owner or an admin can see the team")
    rows = list(
        db.scalars(
            select(ContainerMember)
            .where(ContainerMember.container_id == page.container_id)
            .order_by(ContainerMember.created_at.asc())
        )
    )
    team: list[tuple[User, ContainerRole]] = []
    for row in rows:
        user = db.get(User, row.user_id)
        if user is not None:
            team.append((user, row.role))
    return team


def set_role(db: Session, page: Page, actor: User, member_id: uuid.UUID, role: ContainerRole) -> ContainerMember:
    if role_of(db, page, actor) != ContainerRole.OWNER:
        raise ForbiddenError("Only the owner can change roles")
    if role == ContainerRole.OWNER:
        raise ConflictError("A page has one owner; ownership transfer is not available here")
    membership = db.scalar(
        select(ContainerMember).where(
            ContainerMember.container_id == page.container_id, ContainerMember.user_id == member_id
        )
    )
    if membership is None:
        raise NotFoundError("That person does not follow this page")
    if membership.role == ContainerRole.OWNER:
        raise ConflictError("The owner's role cannot be changed here")
    membership.role = role
    db.flush()
    audit.record(db, action="pages.role_changed", actor_id=actor.id, target_type="page", target_id=page.id)
    return membership


def remove_member(db: Session, page: Page, actor: User, member_id: uuid.UUID) -> None:
    actor_role = role_of(db, page, actor)
    if actor_role not in {ContainerRole.OWNER, ContainerRole.ADMIN}:
        raise ForbiddenError("Only the owner or an admin can remove someone from the page")
    membership = db.scalar(
        select(ContainerMember).where(
            ContainerMember.container_id == page.container_id, ContainerMember.user_id == member_id
        )
    )
    if membership is None:
        raise NotFoundError("That person does not follow this page")
    if membership.role == ContainerRole.OWNER:
        raise ConflictError("The owner cannot be removed")
    if membership.role != ContainerRole.MEMBER and actor_role != ContainerRole.OWNER:
        raise ForbiddenError("Only the owner can remove another manager")
    db.delete(membership)
    db.flush()
    audit.record(db, action="pages.member_removed", actor_id=actor.id, target_type="page", target_id=page.id)


# ------------------------------------------------------------------- page posts
def create_page_post(db: Session, author: User, page: Page, payload: PostCreate) -> Post:
    """Post as the page. Only its owner, admins and editors may speak for it."""
    if page.deleted_at is not None:
        raise NotFoundError("Page not found")
    if role_of(db, page, author) not in POSTING_ROLES:
        raise ForbiddenError("Only the page's team can post as the page")

    media_rows = []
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
        container_id=page.container_id,
        author_id=author.id,
        # A page post carries no audience of its own: the page's audience setting is
        # what narrows it, and the container check decides who may read it.
        visibility=AudienceVisibility.PUBLIC,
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
    audit.record(db, action="pages.post_created", actor_id=author.id, target_type="post", target_id=post.id,
                 metadata={"page_id": str(page.id)})
    return post


def page_posts(db: Session, page: Page, viewer: User | None, *, limit: int = 20) -> list[Post]:
    if page.deleted_at is not None:
        raise NotFoundError("Page not found")
    stmt = (
        select(Post)
        .join(Content, Post.content_id == Content.id)
        .where(Content.container_id == page.container_id, Content.deleted_at.is_(None))
        .order_by(Content.created_at.desc())
        .limit(limit * 4)
    )
    visible = [post for post in db.scalars(stmt) if permissions.can_view_content(db, post.content, viewer)]
    return visible[:limit]


# --------------------------------------------------------------------- analytics
def analytics(db: Session, page: Page, viewer: User) -> dict:
    """Real numbers only: what the page has, and how it moved in the last week."""
    if role_of(db, page, viewer) not in {ContainerRole.OWNER, ContainerRole.ADMIN}:
        raise ForbiddenError("Only the page's owner or an admin can see its numbers")

    since = now() - timedelta(days=7)
    new_followers = int(
        db.scalar(
            select(func.count()).where(
                ContainerMember.container_id == page.container_id, ContainerMember.created_at >= since
            )
        )
        or 0
    )
    posts = _post_count(db, page)
    content_ids = select(Content.id).where(
        Content.container_id == page.container_id, Content.deleted_at.is_(None)
    )
    reactions = int(
        db.scalar(
            select(func.count())
            .select_from(Reaction)
            .where(Reaction.target_type == "content", Reaction.target_id.in_(content_ids))
        )
        or 0
    )
    comments = int(
        db.scalar(
            select(func.count()).select_from(Comment).where(Comment.content_id.in_(content_ids))
        )
        or 0
    )

    rows = list(
        db.execute(
            select(
                Post.id,
                Post.body,
                Content.created_at,
                func.count(func.distinct(Reaction.id)).label("reactions"),
                func.count(func.distinct(Comment.id)).label("comments"),
            )
            .join(Content, Post.content_id == Content.id)
            .outerjoin(
                Reaction,
                and_(Reaction.target_id == Content.id, Reaction.target_type == "content"),
            )
            .outerjoin(Comment, Comment.content_id == Content.id)
            .where(Content.container_id == page.container_id, Content.deleted_at.is_(None))
            .group_by(Post.id, Post.body, Content.created_at)
            .order_by(func.count(func.distinct(Reaction.id)).desc(), Content.created_at.desc())
            .limit(5)
        )
    )
    top_posts = [
        {
            "id": str(row.id),
            "body": (row.body or "")[:140],
            "created_at": row.created_at.isoformat(),
            "reactions": int(row.reactions),
            "comments": int(row.comments),
        }
        for row in rows
    ]

    return {
        "followers": _follower_count(db, page),
        "new_followers_7d": new_followers,
        "posts": posts,
        "reactions": reactions,
        "comments": comments,
        "top_posts": top_posts,
    }


def followed_page_containers(db: Session, viewer: User) -> list[uuid.UUID]:
    """Page containers this viewer follows, for the personal feed."""
    rows = db.execute(
        select(ContentContainer.id)
        .join(ContainerMember, ContainerMember.container_id == ContentContainer.id)
        .join(Page, Page.container_id == ContentContainer.id)
        .where(
            ContainerMember.user_id == viewer.id,
            ContentContainer.kind == ContainerKind.PAGE,
            Page.deleted_at.is_(None),
        )
    )
    return [row[0] for row in rows]


def card_for(db: Session, user: User, viewer: User | None):
    return profile_service.card_for(db, user, viewer)


__all__ = [
    "analytics",
    "by_slug",
    "create_page",
    "create_page_post",
    "delete_page",
    "discover",
    "follow",
    "followed_page_containers",
    "followers",
    "get_page",
    "members",
    "page_posts",
    "remove_member",
    "role_of",
    "serialize",
    "set_role",
    "unfollow",
    "update_page",
]
