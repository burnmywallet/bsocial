"""A second proof of identity in front of the actions that are hardest to undo.

Deleting someone's content, suspending an account, or changing a permission should not ride
on a session that was opened this morning and left unlocked at a desk. For those calls the
person proves who they are again, gets a short-lived token from ``POST /auth/reauth``, and
sends it back in the ``X-Reauth-Token`` header.

The requirement sits behind the ``require_reauth_for_sensitive_actions`` platform setting, so
an operator turns it on when the staff they have are ready for it. When it is off, these
dependencies behave exactly like ``StaffUser``: same role check, same account status.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends, Header

from app.api.deps import AdminUser, DbSession, StaffUser
from app.core.errors import ForbiddenError
from app.core.security import decode_jwt, encode_jwt
from app.models import User
from app.services import platform_settings

# Ten minutes: long enough to finish a moderation session, short enough that a token left in
# a tab is worthless by the time anyone finds it.
REAUTH_TTL_SECONDS = 10 * 60
REAUTH_TYPE = "reauth"
REAUTH_SETTING = "require_reauth_for_sensitive_actions"
REAUTH_HEADER = "X-Reauth-Token"


def issue_reauth_token(user: User) -> str:
    """A token that says only "this account proved its password just now"."""
    return encode_jwt({"sub": str(user.id), "typ": REAUTH_TYPE}, ttl_seconds=REAUTH_TTL_SECONDS)


def reauth_required() -> ForbiddenError:
    return ForbiddenError(
        "Confirm your password to do that",
        code="reauth_required",
    )


def _confirmed(db, user: User, token: str | None) -> User:
    if not platform_settings.get(db, REAUTH_SETTING):
        return user
    if not token:
        raise reauth_required()
    payload = decode_jwt(token, expected_type=REAUTH_TYPE)
    if payload.get("sub") != str(user.id):
        # A token minted for another account is not a confirmation for this one, and
        # copying it here is exactly what a stolen session would try.
        raise reauth_required()
    return user


def require_reauth_staff(
    db: DbSession,
    staff: StaffUser,
    x_reauth_token: Annotated[str | None, Header(alias=REAUTH_HEADER)] = None,
) -> User:
    """A moderator or admin, and (when the platform asks) one who just proved it is them."""
    return _confirmed(db, staff, x_reauth_token)


def require_reauth_admin(
    db: DbSession,
    admin: AdminUser,
    x_reauth_token: Annotated[str | None, Header(alias=REAUTH_HEADER)] = None,
) -> User:
    """An admin, with the same second proof. Kept separate so the role gate never widens."""
    return _confirmed(db, admin, x_reauth_token)


SensitiveStaffUser = Annotated[User, Depends(require_reauth_staff)]
SensitiveAdminUser = Annotated[User, Depends(require_reauth_admin)]

__all__ = [
    "REAUTH_HEADER",
    "REAUTH_SETTING",
    "REAUTH_TTL_SECONDS",
    "SensitiveAdminUser",
    "SensitiveStaffUser",
    "issue_reauth_token",
    "reauth_required",
    "require_reauth_admin",
    "require_reauth_staff",
]
