"""Shared request dependencies: database session, current user, roles, pagination."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Annotated

from fastapi import Depends, Header, Query, Request
from sqlalchemy.orm import Session

from app.core.errors import ForbiddenError, UnauthorizedError
from app.core.security import decode_jwt
from app.db.session import get_db
from app.models import Session as UserSession
from app.models import User
from app.models.enums import UserRole, UserStatus
from app.services import auth as auth_service

DbSession = Annotated[Session, Depends(get_db)]


@dataclass
class AuthContext:
    user: User
    session: UserSession
    token_payload: dict


def _bearer(request: Request) -> str | None:
    header = request.headers.get("authorization")
    if not header:
        return None
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        return None
    return token.strip()


def get_auth_context(request: Request, db: DbSession) -> AuthContext:
    token = _bearer(request)
    if token is None:
        raise UnauthorizedError("Authentication required")
    payload = decode_jwt(token, expected_type="access")
    user = db.get(User, uuid.UUID(payload["sub"]))
    if user is None:
        raise UnauthorizedError("Account not found")
    session = db.get(UserSession, uuid.UUID(payload["sid"]))
    if session is None or session.revoked_at is not None:
        raise UnauthorizedError("Session has been revoked")
    if user.status in {UserStatus.BANNED, UserStatus.SUSPENDED, UserStatus.DELETED, UserStatus.DEACTIVATED}:
        raise ForbiddenError("This account is not active")
    touch_activity(db, user)
    return AuthContext(user=user, session=session, token_payload=payload)


ACTIVITY_WRITE_INTERVAL = timedelta(minutes=5)


def touch_activity(db: Session, user: User) -> None:
    """Record that an account was here, at most once every few minutes.

    One write per account per interval keeps the activity status honest without turning
    every request into a write. A failure here must never fail the request: the status is
    a nicety, not part of what the caller asked for.
    """
    now = datetime.now(timezone.utc)
    last = user.last_active_at
    if last is not None and now - last < ACTIVITY_WRITE_INTERVAL:
        return
    try:
        user.last_active_at = now
        db.commit()
    except Exception:  # noqa: BLE001 - never break a request over a timestamp
        db.rollback()


def get_current_user(ctx: Annotated[AuthContext, Depends(get_auth_context)]) -> User:
    return ctx.user


def get_current_session(ctx: Annotated[AuthContext, Depends(get_auth_context)]) -> UserSession:
    return ctx.session


def get_optional_user(request: Request, db: DbSession) -> User | None:
    token = _bearer(request)
    if token is None:
        return None
    try:
        payload = decode_jwt(token, expected_type="access")
        user = db.get(User, uuid.UUID(payload["sub"]))
        sid = payload.get("sid")
        session = db.get(UserSession, uuid.UUID(sid)) if sid else None
    except Exception:  # noqa: BLE001 - optional auth never raises
        return None
    if user is None or user.status != UserStatus.ACTIVE:
        return None
    # A revoked session is not a viewer: same rule as get_auth_context (D2).
    if session is None or session.revoked_at is not None:
        return None
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]
CurrentSession = Annotated[UserSession, Depends(get_current_session)]
OptionalUser = Annotated[User | None, Depends(get_optional_user)]


def require_roles(*roles: UserRole):
    allowed = set(roles)
    # A super admin holds every permission an admin holds, without listing both everywhere.
    if UserRole.ADMIN in allowed:
        allowed.add(UserRole.SUPER_ADMIN)

    def _dependency(user: CurrentUser) -> User:
        if user.role not in allowed:
            raise ForbiddenError("You do not have permission to do that")
        return user

    return _dependency


AdminUser = Annotated[User, Depends(require_roles(UserRole.ADMIN))]
SuperAdminUser = Annotated[User, Depends(require_roles(UserRole.SUPER_ADMIN))]
# The platform owner outranks an admin, so every staff surface is open to them too.
StaffUser = Annotated[User, Depends(require_roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.MODERATOR))]


@dataclass
class Pagination:
    limit: int
    offset: int

    @property
    def has_more(self) -> bool:
        return True  # overwritten by callers that know the total


def pagination(limit: int = Query(default=20, ge=1, le=100), offset: int = Query(default=0, ge=0, le=10000)) -> Pagination:
    return Pagination(limit=limit, offset=offset)


PaginationParams = Annotated[Pagination, Depends(pagination)]


def request_meta(request: Request) -> tuple[str | None, str | None]:
    from app.core.middleware import client_ip

    return client_ip(request), request.headers.get("user-agent")


def user_agent_header(user_agent: str | None = Header(default=None)) -> str | None:
    return user_agent


__all__ = [
    "AdminUser",
    "SuperAdminUser",
    "AuthContext",
    "CurrentSession",
    "CurrentUser",
    "DbSession",
    "OptionalUser",
    "PaginationParams",
    "StaffUser",
    "auth_service",
    "get_auth_context",
    "get_optional_user",
    "request_meta",
    "require_roles",
]
