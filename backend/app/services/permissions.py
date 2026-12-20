"""Container-scoped permissions.

Every content decision goes through `can(...)`. The rule is deny by default: an unknown
viewer, an inactive account, a block, or a container the viewer has no role in all
resolve to "no".
"""

from __future__ import annotations

import uuid
from enum import Enum

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.core.errors import ForbiddenError
from app.models import Block, ContainerMember, Content, ContentContainer, Follow, User
from app.models.enums import (
    AudienceVisibility,
    ContainerKind,
    ContainerRole,
    FollowStatus,
    UserRole,
    UserStatus,
)
from app.services import profiles as profile_service


class Capability(str, Enum):
    VIEW = "content.view"
    CREATE = "content.create"
    EDIT = "content.edit"
    DELETE = "content.delete"
    COMMENT = "content.comment"
    MODERATE = "content.moderate"
    MANAGE_CONTAINER = "container.manage"


ROLE_RANK = {
    ContainerRole.MEMBER: 1,
    ContainerRole.MODERATOR: 2,
    ContainerRole.ADMIN: 3,
    ContainerRole.OWNER: 4,
}

CAPABILITY_MIN_ROLE = {
    Capability.VIEW: ContainerRole.MEMBER,
    Capability.CREATE: ContainerRole.MEMBER,
    Capability.COMMENT: ContainerRole.MEMBER,
    Capability.EDIT: ContainerRole.MODERATOR,
    Capability.DELETE: ContainerRole.ADMIN,
    Capability.MODERATE: ContainerRole.MODERATOR,
    Capability.MANAGE_CONTAINER: ContainerRole.OWNER,
}


def user_container(db: Session, user: User) -> ContentContainer:
    """Return (creating if needed) the personal container that owns a user's content."""
    container = db.scalar(
        select(ContentContainer).where(
            ContentContainer.kind == ContainerKind.USER, ContentContainer.owner_id == user.id
        )
    )
    if container is None:
        container = ContentContainer(kind=ContainerKind.USER, owner_id=user.id, display_name=user.username)
        db.add(container)
        db.flush()
        db.add(ContainerMember(container_id=container.id, user_id=user.id, role=ContainerRole.OWNER))
        db.flush()
    return container


def container_role(db: Session, container: ContentContainer, user: User | None) -> ContainerRole | None:
    if user is None:
        return None
    membership = db.scalar(
        select(ContainerMember).where(
            ContainerMember.container_id == container.id, ContainerMember.user_id == user.id
        )
    )
    return membership.role if membership else None


class ViewerContext:
    """Page-scoped lookups for one viewer: containers, authors, roles, follows, blocks.

    A page of content asks the same permission questions once per row, and every fact
    behind those answers depends on the row's author and container rather than on the
    row itself. Fetching them once for the page is what keeps a feed's query count flat;
    `can()` and `can_view_content()` remain the only places the rules live.
    """

    def __init__(self, db: Session, viewer: User | None, contents: object = ()) -> None:
        from app.models import Group, Page

        self.db = db
        self.viewer = viewer
        rows = list(contents)  # type: ignore[call-overload]
        container_ids = {row.container_id for row in rows}
        author_ids = {row.author_id for row in rows}
        # A miss is an answer once the page is preloaded: without these sets a row whose
        # author is a stranger, or a container the viewer has no role in, would fall back
        # to a query per row and the count would grow again.
        self._known_container_ids = container_ids
        self._known_author_ids = author_ids

        self._containers = {
            container.id: container
            for container in db.scalars(
                select(ContentContainer).where(ContentContainer.id.in_(container_ids))
            )
        } if container_ids else {}

        self._authors = {
            author.id: author
            for author in db.scalars(
                select(User).options(selectinload(User.profile)).where(User.id.in_(author_ids))
            )
        } if author_ids else {}

        group_containers = {
            cid for cid, container in self._containers.items() if container.kind == ContainerKind.GROUP
        }
        page_containers = {
            cid for cid, container in self._containers.items() if container.kind == ContainerKind.PAGE
        }
        self._groups = {
            group.container_id: group
            for group in db.scalars(select(Group).where(Group.container_id.in_(group_containers)))
        } if group_containers else {}
        self._pages = {
            page.container_id: page
            for page in db.scalars(select(Page).where(Page.container_id.in_(page_containers)))
        } if page_containers else {}

        self._roles: dict[uuid.UUID, ContainerRole] = {}
        self._out_follows: dict[uuid.UUID, FollowStatus] = {}
        self._in_follows: dict[uuid.UUID, FollowStatus] = {}
        self._blocked: set[uuid.UUID] = set()
        if viewer is None:
            return
        if container_ids:
            self._roles = {
                row[0]: row[1]
                for row in db.execute(
                    select(ContainerMember.container_id, ContainerMember.role).where(
                        ContainerMember.user_id == viewer.id,
                        ContainerMember.container_id.in_(container_ids),
                    )
                ).all()
            }
        if author_ids:
            self._out_follows = {
                row[0]: row[1]
                for row in db.execute(
                    select(Follow.following_id, Follow.status).where(
                        Follow.follower_id == viewer.id, Follow.following_id.in_(author_ids)
                    )
                ).all()
            }
            self._in_follows = {
                row[0]: row[1]
                for row in db.execute(
                    select(Follow.follower_id, Follow.status).where(
                        Follow.follower_id.in_(author_ids), Follow.following_id == viewer.id
                    )
                ).all()
            }
            self._blocked = {
                row[0]
                for row in db.execute(
                    select(Block.blocker_id).where(
                        Block.blocker_id == viewer.id, Block.blocked_id.in_(author_ids)
                    )
                ).all()
            } | {
                row[0]
                for row in db.execute(
                    select(Block.blocked_id).where(
                        Block.blocked_id == viewer.id, Block.blocker_id.in_(author_ids)
                    )
                ).all()
            }

    def container(self, container_id: uuid.UUID) -> ContentContainer | None:
        if container_id in self._known_container_ids:
            return self._containers.get(container_id)
        return self.db.get(ContentContainer, container_id)

    def author(self, author_id: uuid.UUID) -> User | None:
        if author_id in self._known_author_ids:
            return self._authors.get(author_id)
        return self.db.get(User, author_id)

    def group(self, container_id: uuid.UUID):
        if container_id in self._groups or self._containers:
            return self._groups.get(container_id)
        from app.models import Group

        return self.db.scalar(select(Group).where(Group.container_id == container_id))

    def page(self, container_id: uuid.UUID):
        if container_id in self._pages or self._containers:
            return self._pages.get(container_id)
        from app.models import Page

        return self.db.scalar(select(Page).where(Page.container_id == container_id))

    def role(self, container_id: uuid.UUID) -> ContainerRole | None:
        if container_id in self._known_container_ids:
            return self._roles.get(container_id)
        container = self.container(container_id)
        if container is None:
            return None
        return container_role(self.db, container, self.viewer)

    def follow_status(self, follower_id: uuid.UUID, following_id: uuid.UUID) -> FollowStatus | None:
        if self.viewer is not None and follower_id == self.viewer.id and following_id in self._known_author_ids:
            return self._out_follows.get(following_id)
        if self.viewer is not None and following_id == self.viewer.id and follower_id in self._known_author_ids:
            return self._in_follows.get(follower_id)
        row = self.db.scalar(
            select(Follow).where(Follow.follower_id == follower_id, Follow.following_id == following_id)
        )
        return row.status if row is not None else None

    def is_blocked(self, a: uuid.UUID, b: uuid.UUID) -> bool:
        if self.viewer is not None and a == self.viewer.id and b in self._known_author_ids:
            return b in self._blocked
        if self.viewer is not None and b == self.viewer.id and a in self._known_author_ids:
            return a in self._blocked
        return self.db.scalar(
            select(func.count())
            .select_from(Block)
            .where(
                or_(
                    and_(Block.blocker_id == a, Block.blocked_id == b),
                    and_(Block.blocker_id == b, Block.blocked_id == a),
                )
            )
        ) > 0


def _follow_status(db: Session, follower_id: uuid.UUID, following_id: uuid.UUID) -> FollowStatus | None:
    row = db.scalar(
        select(Follow).where(Follow.follower_id == follower_id, Follow.following_id == following_id)
    )
    return row.status if row is not None else None


def _is_accepted_follower(db: Session, follower_id: uuid.UUID, author_id: uuid.UUID) -> bool:
    return _follow_status(db, follower_id, author_id) == FollowStatus.ACCEPTED


def can_view_content(
    db: Session, content: Content, viewer: User | None, ctx: ViewerContext | None = None
) -> bool:
    """Decide whether a viewer may read one piece of content."""
    if content.deleted_at is not None:
        return False
    # The container comes first: content in a deleted or closed group is gone for
    # everyone, its author included.
    if not _can_view_container_content(db, content, viewer, ctx):
        return False
    author = ctx.author(content.author_id) if ctx is not None else db.get(User, content.author_id)
    if author is None:
        return False
    if viewer is not None and viewer.id == author.id:
        return True
    if viewer is not None and viewer.role in {UserRole.ADMIN, UserRole.MODERATOR}:
        return True
    if author.status != UserStatus.ACTIVE:
        return False
    if viewer is not None:
        blocked = (
            ctx.is_blocked(viewer.id, author.id)
            if ctx is not None
            else profile_service.is_blocked_between(db, viewer.id, author.id)
        )
        if blocked:
            return False

    # The author's profile gates their content: a private account's posts are not
    # public just because the post itself was marked public.
    profile_visible = profile_service.can_view_profile(db, author, viewer, ctx=ctx)

    if content.visibility == AudienceVisibility.PRIVATE:
        return False  # the author was handled above
    if content.visibility == AudienceVisibility.FOLLOWERS:
        if viewer is None:
            return False
        status = (
            ctx.follow_status(viewer.id, author.id) if ctx is not None else _follow_status(db, viewer.id, author.id)
        )
        return status == FollowStatus.ACCEPTED
    return profile_visible


def can_view_page(db: Session, page: object, viewer: User | None, ctx: ViewerContext | None = None) -> bool:
    """The one rule for reading what a page publishes.

    A public page is readable by anyone; a followers page only by its team and the people
    who follow it. Posts, reels and stories all end up here, so there is one decision
    rather than three that can drift apart.
    """
    from app.models.enums import PagePrivacy

    if page is None or page.deleted_at is not None:  # type: ignore[attr-defined]
        return False
    if page.privacy == PagePrivacy.PUBLIC:  # type: ignore[attr-defined]
        return True
    if viewer is None:
        return False
    container_id = page.container_id  # type: ignore[attr-defined]
    if ctx is not None:
        return ctx.role(container_id) is not None
    return container_role(db, page.container, viewer) is not None  # type: ignore[attr-defined]


def _can_view_container_content(
    db: Session, content: Content, viewer: User | None, ctx: ViewerContext | None = None
) -> bool:
    """A private group's content is readable by its members only."""
    from app.models import Group, Page
    from app.models.enums import GroupPrivacy

    container = (
        ctx.container(content.container_id)
        if ctx is not None
        else db.get(ContentContainer, content.container_id)
    )
    if container is None:
        return True
    if container.kind == ContainerKind.PAGE:
        # A page's own setting decides: public, or its followers and its team.
        page = (
            ctx.page(container.id)
            if ctx is not None
            else db.scalar(select(Page).where(Page.container_id == container.id))
        )
        return can_view_page(db, page, viewer, ctx)
    if container.kind != ContainerKind.GROUP:
        return True
    group = (
        ctx.group(container.id)
        if ctx is not None
        else db.scalar(select(Group).where(Group.container_id == container.id))
    )
    if group is None or group.deleted_at is not None:
        return False  # a container whose group is gone has no audience
    if group.privacy == GroupPrivacy.PUBLIC:
        return True
    if viewer is None:
        return False
    if ctx is not None:
        return ctx.role(container.id) is not None
    return container_role(db, container, viewer) is not None


def can(
    db: Session,
    user: User | None,
    capability: Capability,
    *,
    content: Content | None = None,
    container: ContentContainer | None = None,
    ctx: ViewerContext | None = None,
) -> bool:
    if user is None or user.status != UserStatus.ACTIVE:
        return False
    if user.role in {UserRole.ADMIN, UserRole.MODERATOR} and capability in {
        Capability.VIEW,
        Capability.EDIT,
        Capability.DELETE,
        Capability.MODERATE,
    }:
        return True

    if content is not None:
        if capability in {Capability.VIEW, Capability.COMMENT}:
            return can_view_content(db, content, user, ctx)
        if content.author_id == user.id and capability in {Capability.EDIT, Capability.DELETE}:
            return True
        container = container or db.get(ContentContainer, content.container_id)

    if container is None:
        return False

    role = ctx.role(container.id) if ctx is not None else container_role(db, container, user)
    if role is None:
        return False
    required = CAPABILITY_MIN_ROLE.get(capability)
    if required is None:
        return False
    return ROLE_RANK[role] >= ROLE_RANK[required]


def require(
    db: Session,
    user: User | None,
    capability: Capability,
    *,
    content: Content | None = None,
    container: ContentContainer | None = None,
    ctx: ViewerContext | None = None,
) -> None:
    if not can(db, user, capability, content=content, container=container, ctx=ctx):
        raise ForbiddenError("You are not allowed to do that")
