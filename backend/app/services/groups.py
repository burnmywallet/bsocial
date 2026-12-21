"""Groups: create, discover, join, leave, moderate members, and group posts.

Membership and roles live on `ContainerMember`, which is the same table the capability
checks already use, so a group cannot invent a second permission rule. Every read is
deny-by-default: a private group that the viewer is not in does not exist for them.
"""

from __future__ import annotations

import hashlib
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from app.models import (
    ContainerMember,
    Content,
    ContentContainer,
    Group,
    GroupInvite,
    GroupJoinRequest,
    MediaFile,
    Post,
    PostMedia,
    User,
)
from app.models.enums import (
    AudienceVisibility,
    ContainerKind,
    ContainerRole,
    GroupJoinStatus,
    GroupPrivacy,
    MediaKind,
    UserRole,
)
from app.schemas.content import PostCreate
from app.schemas.groups import GroupOut
from app.services import audit, permissions
from app.services import media as media_service

MAX_NAME = 120
MAX_DESCRIPTION = 2000
MAX_RULES = 5000
MAX_PAGE = 30
SLUG_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$")
RESERVED_SLUGS = {"new", "create", "admin", "api", "settings", "discover"}


def now() -> datetime:
    return datetime.now(timezone.utc)


def slugify(name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    base = re.sub(r"-{2,}", "-", base)[:60].strip("-")
    return base or "group"


def _unique_slug(db: Session, base: str) -> str:
    candidate = base
    suffix = 1
    while db.scalar(select(Group.id).where(Group.slug == candidate)) is not None:
        suffix += 1
        tail = f"-{suffix}"
        candidate = base[: 60 - len(tail)] + tail
    return candidate


def validate_slug(slug: str) -> str:
    cleaned = slug.strip().lower()
    if not SLUG_RE.match(cleaned):
        raise ValidationError("A group address needs 3-60 characters: a-z, 0-9 and dashes")
    if cleaned in RESERVED_SLUGS:
        raise ValidationError("That group address is reserved")
    return cleaned


def serialize(db: Session, viewer: User | None, groups: list[Group]) -> list[GroupOut]:
    """One shape for a group, wherever it is returned from."""
    out: list[GroupOut] = []
    for group in groups:
        role = role_of(db, group, viewer)
        out.append(
            GroupOut(
                id=group.id,
                slug=group.slug,
                name=group.name,
                description=group.description,
                rules=group.rules,
                privacy=group.privacy,
                created_at=group.created_at,
                member_count=member_count(db, group),
                my_role=role,
                is_member=role is not None,
                can_manage=role in {ContainerRole.OWNER, ContainerRole.ADMIN},
                avatar=media_service.media_out(db, group.avatar_id),
                cover=media_service.media_out(db, group.cover_id),
            )
        )
    return out


def create_group(
    db: Session,
    owner: User,
    *,
    name: str,
    slug: str | None,
    description: str | None,
    privacy: GroupPrivacy,
    rules: str | None,
) -> Group:
    cleaned_name = name.strip()
    if not 2 <= len(cleaned_name) <= MAX_NAME:
        raise ValidationError(f"A group name needs 2 to {MAX_NAME} characters")
    from app.services import banned_words as word_service

    word_service.enforce(db, actor=owner, text=cleaned_name, field="group name")
    word_service.enforce(db, actor=owner, text=description, field="group description")
    if description and len(description) > MAX_DESCRIPTION:
        raise ValidationError(f"Descriptions must be {MAX_DESCRIPTION} characters or fewer")
    if rules and len(rules) > MAX_RULES:
        raise ValidationError(f"Rules must be {MAX_RULES} characters or fewer")

    wanted = validate_slug(slug) if slug else slugify(cleaned_name)
    if db.scalar(select(Group.id).where(Group.slug == wanted)) is not None:
        if slug:
            raise ConflictError("That group address is taken")
        wanted = _unique_slug(db, wanted)

    container = ContentContainer(kind=ContainerKind.GROUP, owner_id=owner.id, display_name=cleaned_name)
    db.add(container)
    db.flush()
    db.add(ContainerMember(container_id=container.id, user_id=owner.id, role=ContainerRole.OWNER))
    db.flush()

    group = Group(
        container_id=container.id,
        slug=wanted,
        name=cleaned_name,
        description=(description or "").strip() or None,
        privacy=privacy,
        rules=(rules or "").strip() or None,
    )
    db.add(group)
    db.flush()
    audit.record(db, action="groups.created", actor_id=owner.id, target_type="group", target_id=group.id)
    return group


def role_of(db: Session, group: Group, user: User | None) -> ContainerRole | None:
    return permissions.container_role(db, group.container, user)


def can_view_group(db: Session, group: Group, viewer: User | None) -> bool:
    if group.deleted_at is not None:
        return False
    if viewer is not None and viewer.role in {UserRole.ADMIN, UserRole.MODERATOR}:
        return True
    if group.privacy == GroupPrivacy.PUBLIC:
        return True
    return viewer is not None and role_of(db, group, viewer) is not None


def get_group(db: Session, group_id: uuid.UUID, viewer: User | None) -> Group:
    group = db.get(Group, group_id)
    if group is None or not can_view_group(db, group, viewer):
        raise NotFoundError("Group not found")
    return group


# ----------------------------------------------------------------------- invites
INVITE_TTL = timedelta(days=14)


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.strip().encode()).hexdigest()


def create_invite(db: Session, group: Group, user: User) -> tuple[GroupInvite, str]:
    """Return the invite row and the one-and-only copy of its token."""
    if role_of(db, group, user) not in {ContainerRole.OWNER, ContainerRole.ADMIN}:
        raise ForbiddenError("Only the owner or an admin can invite people")
    if group.deleted_at is not None:
        raise NotFoundError("Group not found")
    token = secrets.token_urlsafe(32)
    invite = GroupInvite(
        group_id=group.id,
        token_hash=_hash_token(token),
        created_by=user.id,
        expires_at=now() + INVITE_TTL,
    )
    db.add(invite)
    db.flush()
    audit.record(db, action="groups.invite_created", actor_id=user.id, target_type="group", target_id=group.id)
    return invite, token


def revoke_invite(db: Session, group: Group, user: User, invite_id: uuid.UUID) -> None:
    if role_of(db, group, user) not in {ContainerRole.OWNER, ContainerRole.ADMIN}:
        raise ForbiddenError("Only the owner or an admin can revoke an invite")
    invite = db.get(GroupInvite, invite_id)
    if invite is None or invite.group_id != group.id or invite.revoked_at is not None:
        raise NotFoundError("Invite not found")
    invite.revoked_at = now()
    db.flush()
    audit.record(db, action="groups.invite_revoked", actor_id=user.id, target_type="group", target_id=group.id)


def resolve_invite(db: Session, token: str) -> tuple[Group, GroupInvite]:
    """Every failure looks the same: an unknown, expired or revoked token is not found."""
    if not token or len(token) < 20:
        raise NotFoundError("Invite not found")
    invite = db.scalar(select(GroupInvite).where(GroupInvite.token_hash == _hash_token(token)))
    if invite is None or invite.revoked_at is not None or invite.expires_at <= now():
        raise NotFoundError("Invite not found")
    group = db.get(Group, invite.group_id)
    if group is None or group.deleted_at is not None:
        raise NotFoundError("Invite not found")
    return group, invite


def invite_card(db: Session, group: Group, viewer: User | None) -> dict:
    """Only what a person needs to recognise the group and ask to join it.

    No member count, no rules, no members, no posts: a valid invite proves someone
    invited you, it does not make the group readable.
    """
    role = role_of(db, group, viewer)
    pending = False
    if viewer is not None and role is None:
        pending = (
            db.scalar(
                select(GroupJoinRequest.id).where(
                    GroupJoinRequest.group_id == group.id,
                    GroupJoinRequest.user_id == viewer.id,
                    GroupJoinRequest.status == GroupJoinStatus.PENDING,
                )
            )
            is not None
        )
    return {
        "name": group.name,
        "description": group.description,
        "privacy": group.privacy,
        "requires_approval": True,
        "is_member": role is not None,
        "request_pending": pending,
    }


def join_via_invite(db: Session, group: Group, invite: GroupInvite, user: User, message: str | None) -> tuple[str, GroupJoinRequest | None]:
    return join(db, group, user, message)


def join_target(db: Session, group_id: uuid.UUID) -> Group:
    """The group a join request is aimed at.

    A private group is invisible to strangers, but asking to join it must still work, so
    this lookup checks existence and deletion only - never membership.
    """
    group = db.get(Group, group_id)
    if group is None or group.deleted_at is not None:
        raise NotFoundError("Group not found")
    return group


def by_slug(db: Session, slug: str, viewer: User | None) -> Group:
    group = db.scalar(select(Group).where(Group.slug == slug.strip().lower()))
    if group is None or not can_view_group(db, group, viewer):
        raise NotFoundError("Group not found")
    return group


def discover(db: Session, viewer: User | None, *, q: str | None = None, limit: int = 20,
             offset: int = 0) -> tuple[list[Group], int]:
    limit = max(1, min(limit, MAX_PAGE))
    stmt = select(Group).where(Group.deleted_at.is_(None))
    if q:
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(or_(Group.name.ilike(pattern), Group.slug.ilike(pattern)))
    # Private groups are only listed for people who are already inside them.
    mine = select(ContainerMember.container_id).where(ContainerMember.user_id == (viewer.id if viewer else None))
    stmt = stmt.where(or_(Group.privacy == GroupPrivacy.PUBLIC, Group.container_id.in_(mine)))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = list(db.scalars(stmt.order_by(Group.created_at.desc()).limit(limit).offset(offset)))
    return rows, int(total)


def _image_id(db: Session, user: User, media_id) -> uuid.UUID | None:
    """Only the uploader's own image may become a group picture."""
    if media_id is None:
        return None
    media = db.get(MediaFile, media_id)
    if media is None or media.deleted_at is not None or media.owner_id != user.id:
        raise ValidationError("You can only use an image you uploaded")
    if not (media.mime_type or "").startswith("image/"):
        raise ValidationError("A group picture has to be an image")
    return media.id


def update_group(db: Session, user: User, group: Group, fields: dict) -> Group:
    role = role_of(db, group, user)
    if role not in {ContainerRole.OWNER, ContainerRole.ADMIN}:
        raise ForbiddenError("Only the group's owner or an admin can change it")
    if "name" in fields and fields["name"] is not None:
        cleaned = fields["name"].strip()
        if not 2 <= len(cleaned) <= MAX_NAME:
            raise ValidationError(f"A group name needs 2 to {MAX_NAME} characters")
        group.name = cleaned
        group.container.display_name = cleaned
    if "description" in fields:
        group.description = (fields["description"] or "").strip() or None
    if "rules" in fields:
        group.rules = (fields["rules"] or "").strip() or None
    if "privacy" in fields and fields["privacy"] is not None:
        if role != ContainerRole.OWNER:
            raise ForbiddenError("Only the owner can change a group's privacy")
        group.privacy = fields["privacy"]
    for field, column in (("avatar_id", "avatar_id"), ("cover_id", "cover_id")):
        if field in fields:
            setattr(group, column, _image_id(db, user, fields[field]))
    db.flush()
    audit.record(db, action="groups.updated", actor_id=user.id, target_type="group", target_id=group.id,
                 metadata={"fields": sorted(fields)})
    return group


def delete_group(db: Session, user: User, group: Group) -> None:
    if role_of(db, group, user) != ContainerRole.OWNER:
        raise ForbiddenError("Only the owner can delete a group")
    group.deleted_at = now()
    group.container.is_active = False
    db.flush()
    audit.record(db, action="groups.deleted", actor_id=user.id, target_type="group", target_id=group.id)


def join(db: Session, group: Group, user: User, message: str | None) -> tuple[str, GroupJoinRequest | None]:
    """Join a public group at once; ask to join a private one."""
    if group.deleted_at is not None:
        raise NotFoundError("Group not found")
    if role_of(db, group, user) is not None:
        raise ConflictError("You are already a member")
    if group.privacy == GroupPrivacy.PUBLIC:
        db.add(ContainerMember(container_id=group.container_id, user_id=user.id, role=ContainerRole.MEMBER))
        db.flush()
        audit.record(db, action="groups.joined", actor_id=user.id, target_type="group", target_id=group.id)
        return "joined", None

    existing = db.scalar(
        select(GroupJoinRequest).where(GroupJoinRequest.group_id == group.id, GroupJoinRequest.user_id == user.id)
    )
    if existing is not None:
        if existing.status == GroupJoinStatus.PENDING:
            raise ConflictError("Your request is already waiting for an admin")
        # Asking again after a decline is allowed; it reopens the same row.
        existing.status = GroupJoinStatus.PENDING
        existing.message = (message or "").strip()[:500] or None
        existing.decided_at = None
        existing.decided_by = None
        db.flush()
        return "requested", existing

    request = GroupJoinRequest(
        group_id=group.id, user_id=user.id, message=(message or "").strip()[:500] or None
    )
    db.add(request)
    db.flush()
    audit.record(db, action="groups.join_requested", actor_id=user.id, target_type="group", target_id=group.id)
    return "requested", request


def leave(db: Session, group: Group, user: User) -> None:
    membership = db.scalar(
        select(ContainerMember).where(
            ContainerMember.container_id == group.container_id, ContainerMember.user_id == user.id
        )
    )
    if membership is None:
        raise NotFoundError("You are not a member of that group")
    if membership.role == ContainerRole.OWNER:
        raise ConflictError("The owner cannot leave; delete the group or hand it over first")
    db.delete(membership)
    db.flush()
    audit.record(db, action="groups.left", actor_id=user.id, target_type="group", target_id=group.id)


def pending_requests(db: Session, group: Group, user: User) -> list[GroupJoinRequest]:
    if role_of(db, group, user) not in {ContainerRole.OWNER, ContainerRole.ADMIN}:
        raise ForbiddenError("Only the owner or an admin can see join requests")
    return list(
        db.scalars(
            select(GroupJoinRequest)
            .where(GroupJoinRequest.group_id == group.id, GroupJoinRequest.status == GroupJoinStatus.PENDING)
            .order_by(GroupJoinRequest.created_at.asc())
        )
    )


def decide_request(db: Session, group: Group, admin: User, request_id: uuid.UUID, *, approve: bool) -> GroupJoinRequest:
    if role_of(db, group, admin) not in {ContainerRole.OWNER, ContainerRole.ADMIN}:
        raise ForbiddenError("Only the owner or an admin can decide join requests")
    request = db.get(GroupJoinRequest, request_id)
    if request is None or request.group_id != group.id or request.status != GroupJoinStatus.PENDING:
        raise NotFoundError("Join request not found")
    request.status = GroupJoinStatus.APPROVED if approve else GroupJoinStatus.DECLINED
    request.decided_at = now()
    request.decided_by = admin.id
    if approve and role_of(db, group, db.get(User, request.user_id)) is None:
        db.add(ContainerMember(container_id=group.container_id, user_id=request.user_id, role=ContainerRole.MEMBER))
    db.flush()
    audit.record(
        db,
        action="groups.request_approved" if approve else "groups.request_declined",
        actor_id=admin.id,
        target_type="group",
        target_id=group.id,
    )
    return request


def members(db: Session, group: Group, viewer: User | None) -> list[tuple[User, ContainerRole]]:
    if not can_view_group(db, group, viewer):
        raise NotFoundError("Group not found")
    rows = list(
        db.scalars(
            select(ContainerMember)
            .where(ContainerMember.container_id == group.container_id)
            .order_by(ContainerMember.created_at.asc())
        )
    )
    people: list[tuple[User, ContainerRole]] = []
    for row in rows:
        user = db.get(User, row.user_id)
        if user is not None:
            people.append((user, row.role))
    return people


def member_count(db: Session, group: Group) -> int:
    return int(
        db.scalar(select(func.count()).where(ContainerMember.container_id == group.container_id)) or 0
    )


def set_role(db: Session, group: Group, admin: User, member_id: uuid.UUID, role: ContainerRole) -> ContainerMember:
    actor_role = role_of(db, group, admin)
    if actor_role != ContainerRole.OWNER:
        raise ForbiddenError("Only the owner can change roles")
    membership = db.scalar(
        select(ContainerMember).where(
            ContainerMember.container_id == group.container_id, ContainerMember.user_id == member_id
        )
    )
    if membership is None:
        raise NotFoundError("That person is not a member")
    if membership.role == ContainerRole.OWNER:
        raise ConflictError("The owner's role cannot be changed here")
    membership.role = role
    db.flush()
    audit.record(db, action="groups.role_changed", actor_id=admin.id, target_type="group", target_id=group.id)
    return membership


def kick(db: Session, group: Group, admin: User, member_id: uuid.UUID) -> None:
    actor_role = role_of(db, group, admin)
    if actor_role not in {ContainerRole.OWNER, ContainerRole.ADMIN}:
        raise ForbiddenError("Only the owner or an admin can remove a member")
    membership = db.scalar(
        select(ContainerMember).where(
            ContainerMember.container_id == group.container_id, ContainerMember.user_id == member_id
        )
    )
    if membership is None:
        raise NotFoundError("That person is not a member")
    if membership.role == ContainerRole.OWNER:
        raise ConflictError("The owner cannot be removed")
    if membership.role == ContainerRole.ADMIN and actor_role != ContainerRole.OWNER:
        raise ForbiddenError("Only the owner can remove an admin")
    db.delete(membership)
    db.flush()
    audit.record(db, action="groups.member_removed", actor_id=admin.id, target_type="group", target_id=group.id)


# ------------------------------------------------------------------ group posts
def create_group_post(db: Session, author: User, group: Group, payload: PostCreate) -> Post:
    """Post inside a group. Membership is required, and the group's privacy is inherited."""
    if group.deleted_at is not None:
        raise NotFoundError("Group not found")
    permissions.require(db, author, permissions.Capability.CREATE, container=group.container)

    media_rows = []
    for media_id in payload.media_ids:
        media = db.get(MediaFile, media_id)
        if media is None or media.deleted_at is not None or media.owner_id != author.id:
            raise ValidationError("You can only attach your own media")
        if media.kind != MediaKind.ATTACHMENT:
            raise ValidationError("That media cannot be attached to a post")
        media_rows.append(media)

    content = Content(
        container_id=group.container_id,
        author_id=author.id,
        # The group is the audience, not the post: a private group's post carries the
        # ordinary public value and the container check is what keeps it inside the
        # group. Marking it private would hide it from the group's own members.
        visibility=AudienceVisibility.PUBLIC,
    )
    db.add(content)
    db.flush()
    post = Post(
        content_id=content.id,
        body=payload.body,
        background=payload.background,
        link_url=payload.link_url,
        location=payload.location,
    )
    db.add(post)
    db.flush()
    for position, media in enumerate(media_rows):
        db.add(PostMedia(post_id=post.id, media_id=media.id, position=position))
    db.flush()
    audit.record(db, action="groups.post_created", actor_id=author.id, target_type="post", target_id=post.id,
                 metadata={"group_id": str(group.id)})
    return post


def group_posts(db: Session, group: Group, viewer: User | None, *, limit: int = 20) -> list[Post]:
    if not can_view_group(db, group, viewer):
        raise NotFoundError("Group not found")
    stmt = (
        select(Post)
        .join(Content, Post.content_id == Content.id)
        .where(Content.container_id == group.container_id, Content.deleted_at.is_(None))
        .order_by(Content.created_at.desc())
        .limit(limit * 4)
    )
    visible = [post for post in db.scalars(stmt) if permissions.can_view_content(db, post.content, viewer)]
    return visible[:limit]


__all__ = [
    "create_group",
    "create_group_post",
    "decide_request",
    "delete_group",
    "discover",
    "get_group",
    "by_slug",
    "group_posts",
    "join",
    "kick",
    "leave",
    "member_count",
    "members",
    "pending_requests",
    "role_of",
    "set_role",
    "update_group",
]
