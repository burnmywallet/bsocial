"""Public profile directory, follow graph and blocking."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query

from app.api.deps import CurrentUser, DbSession, OptionalUser, PaginationParams
from app.core.errors import ForbiddenError, NotFoundError
from app.models import User
from app.models.enums import UserRole, UserStatus
from app.schemas.common import Message, Page
from app.schemas.user import PublicUser, UserCard
from app.services import auth as auth_service
from app.services import profiles as profile_service

router = APIRouter(prefix="/users", tags=["users"])


def _require(username: str, db: DbSession, viewer: User | None = None) -> User:
    """Resolve a username to an account the viewer is allowed to know about.

    Banned, suspended, deactivated and deleted accounts are indistinguishable from
    accounts that never existed, except to an administrator who must moderate them.
    """
    target = auth_service.get_user_by_username(db, username)
    if target is None:
        raise NotFoundError("Account not found")
    if target.status != UserStatus.ACTIVE and not (viewer is not None and viewer.role == UserRole.ADMIN):
        raise NotFoundError("Account not found")
    return target


@router.get("", response_model=Page[UserCard])
def directory(
    db: DbSession,
    viewer: OptionalUser,
    page: PaginationParams,
    q: Annotated[str | None, Query(max_length=60)] = None,
) -> Page[UserCard]:
    items, total = profile_service.list_directory(db, viewer, q, page.limit, page.offset)
    return Page(items=items, total=total, limit=page.limit, offset=page.offset,
                has_more=page.offset + len(items) < total)


@router.get("/{username}", response_model=PublicUser)
def profile(username: str, db: DbSession, viewer: OptionalUser) -> PublicUser:
    target = _require(username, db, viewer)
    return profile_service.public_user(db, target, viewer)


@router.get("/{username}/followers", response_model=Page[UserCard])
def followers(username: str, db: DbSession, viewer: OptionalUser, page: PaginationParams) -> Page[UserCard]:
    target = _require(username, db, viewer)
    if not profile_service.can_view_profile(db, target, viewer):
        raise ForbiddenError("You do not have access to this list")
    items, total = profile_service.followers_of(db, target, viewer, page.limit, page.offset)
    return Page(items=items, total=total, limit=page.limit, offset=page.offset,
                has_more=page.offset + len(items) < total)


@router.get("/{username}/following", response_model=Page[UserCard])
def following(username: str, db: DbSession, viewer: OptionalUser, page: PaginationParams) -> Page[UserCard]:
    target = _require(username, db, viewer)
    if not profile_service.can_view_profile(db, target, viewer):
        raise ForbiddenError("You do not have access to this list")
    items, total = profile_service.following_of(db, target, viewer, page.limit, page.offset)
    return Page(items=items, total=total, limit=page.limit, offset=page.offset,
                has_more=page.offset + len(items) < total)


@router.post("/{username}/follow", response_model=Message)
def follow(username: str, db: DbSession, user: CurrentUser) -> Message:
    target = _require(username, db, user)
    row = profile_service.follow(db, user, target)
    db.commit()
    return Message(message="Follow request sent" if row.status.value == "pending" else "Following")


@router.delete("/{username}/follow", response_model=Message)
def unfollow(username: str, db: DbSession, user: CurrentUser) -> Message:
    target = _require(username, db, user)
    profile_service.unfollow(db, user, target)
    db.commit()
    return Message(message="Unfollowed")


@router.post("/{username}/block", response_model=Message)
def block(username: str, db: DbSession, user: CurrentUser) -> Message:
    target = _require(username, db, user)
    profile_service.block(db, user, target)
    db.commit()
    return Message(message="Account blocked")


@router.delete("/{username}/block", response_model=Message)
def unblock(username: str, db: DbSession, user: CurrentUser) -> Message:
    target = _require(username, db, user)
    profile_service.unblock(db, user, target)
    db.commit()
    return Message(message="Account unblocked")
