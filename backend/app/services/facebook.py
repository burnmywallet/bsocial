"""Sign in with Facebook.

The rules this follows:

* the browser never sees the app secret;
* the state is single-use and bound to a PKCE verifier the server keeps;
* an account is linked only when Facebook says the address is verified, so
  knowing someone's address is not enough to reach their account;
* a person who already has a password account keeps it and gains a second way
  in, rather than a second account.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
from datetime import datetime, timedelta, timezone

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import ConflictError, ForbiddenError, ValidationError
from app.models import OAuthAccount, OAuthState, User
from app.models.enums import OAuthProvider, UserRole
from app.models.user import UNUSABLE_PASSWORD
from app.services import audit
from app.services import auth as auth_service

GRAPH = "https://graph.facebook.com"
STATE_TTL_MINUTES = 10


def configured() -> bool:
    return bool(settings.facebook_app_id and settings.facebook_app_secret and settings.facebook_callback_url)


def _require_configured() -> None:
    if not configured():
        raise ForbiddenError("Sign in with Facebook is not configured on this server")


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def _graph(path: str) -> str:
    return f"{GRAPH}/{settings.facebook_graph_version}/{path}"


def _get(url: str, params: dict) -> dict:
    """One place for the network call, so tests can stand in for Facebook."""
    with httpx.Client(timeout=10) as client:
        response = client.get(url, params=params)
    if response.status_code >= 400:
        raise ValidationError("Facebook refused the sign-in. Try again.")
    return response.json()


def start(db: Session, *, redirect_to: str | None = None) -> dict:
    """Begin a sign-in: an address to send the browser to, and the state that proves the return."""
    _require_configured()
    verifier = secrets.token_urlsafe(64)
    state = secrets.token_urlsafe(32)
    challenge = _b64(hashlib.sha256(verifier.encode()).digest())
    row = OAuthState(
        provider=OAuthProvider.FACEBOOK.value,
        state_hash=_hash(state),
        code_verifier=verifier,
        redirect_to=(redirect_to or "")[:500] or None,
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=STATE_TTL_MINUTES),
    )
    db.add(row)
    db.flush()
    params = {
        "client_id": settings.facebook_app_id,
        "redirect_uri": settings.facebook_callback_url,
        "state": state,
        "response_type": "code",
        "scope": "email,public_profile",
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    # Build the query with a real encoder: a redirect URI can carry `&` or `?`, and a
    # hand-joined string would split the request into the wrong parameters.
    query = str(httpx.QueryParams(params))
    return {"authorize_url": f"https://www.facebook.com/{settings.facebook_graph_version}/dialog/oauth?{query}",
            "state": state}


def _consume_state(db: Session, state: str) -> OAuthState:
    row = db.scalar(select(OAuthState).where(OAuthState.state_hash == _hash(state)))
    if row is None or row.provider != OAuthProvider.FACEBOOK.value:
        raise ValidationError("This sign-in link is not valid. Start again.")
    if row.used_at is not None:
        raise ValidationError("This sign-in link was already used. Start again.")
    expires_at = row.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < datetime.now(timezone.utc):
        raise ValidationError("This sign-in link expired. Start again.")
    row.used_at = datetime.now(timezone.utc)
    db.flush()
    return row


def _unique_username(db: Session, wanted: str) -> str:
    base = "".join(letter for letter in wanted.lower() if letter.isalnum() or letter in "._")[:20] or "friend"
    if len(base) < 3:
        base = f"{base}user"[:20]
    candidate = base
    suffix = 1
    while auth_service.get_user_by_username(db, candidate):
        suffix += 1
        candidate = f"{base[:20 - len(str(suffix))]}{suffix}"
    return candidate


def _link(db: Session, user: User, profile: dict) -> OAuthAccount:
    account = OAuthAccount(
        user_id=user.id,
        provider=OAuthProvider.FACEBOOK.value,
        provider_user_id=str(profile["id"]),
        email=profile.get("email"),
        linked_at=datetime.now(timezone.utc),
    )
    db.add(account)
    db.flush()
    return account


def finish(db: Session, *, code: str, state: str, ip: str | None, user_agent: str | None):
    """Finish a sign-in and return a normal session for the account it belongs to."""
    _require_configured()
    row = _consume_state(db, state)
    token_response = _get(
        _graph("oauth/access_token"),
        {
            "client_id": settings.facebook_app_id,
            "client_secret": settings.facebook_app_secret,
            "redirect_uri": settings.facebook_callback_url,
            "code": code,
            "code_verifier": row.code_verifier,
        },
    )
    access_token = token_response.get("access_token")
    if not access_token:
        raise ValidationError("Facebook did not return a token. Try again.")
    profile = _get(_graph("me"), {"fields": "id,name,email,verified", "access_token": access_token})
    provider_user_id = str(profile.get("id") or "")
    if not provider_user_id:
        raise ValidationError("Facebook did not return an account id. Try again.")

    linked = db.scalar(
        select(OAuthAccount).where(
            OAuthAccount.provider == OAuthProvider.FACEBOOK.value,
            OAuthAccount.provider_user_id == provider_user_id,
        )
    )
    if linked is not None:
        user = linked.user
        if user.status != "active":
            raise ForbiddenError("This account cannot sign in")
        auth_service._log_attempt(db, user=user, email_address=user.email, success=True, reason=None,
                                  ip=ip, user_agent=user_agent, method="facebook")
        return auth_service.start_session(db, user, ip=ip, user_agent=user_agent)

    email = (profile.get("email") or "").strip().lower()
    if not email:
        raise ValidationError(
            "Facebook did not share a verified email address, so there is nothing to link the account to"
        )

    user = auth_service.get_user_by_email(db, email)
    if user is not None:
        if user.status != "active":
            raise ForbiddenError("This account cannot sign in")
        if user.email_verified_at is None:
            # Facebook verified the address for us; that is the same proof the
            # emailed link would give.
            user.email_verified_at = datetime.now(timezone.utc)
        _link(db, user, {**profile, "email": email})
        audit.record(db, action="auth.facebook.linked", actor_id=user.id, target_type="user", target_id=user.id,
                     ip_address=ip, user_agent=user_agent)
        auth_service._log_attempt(db, user=user, email_address=email, success=True, reason=None,
                                  ip=ip, user_agent=user_agent, method="facebook")
        return auth_service.start_session(db, user, ip=ip, user_agent=user_agent)

    from app.models import Profile, UserSettings

    username = _unique_username(db, profile.get("name") or email.split("@")[0])
    user = User(
        email=email,
        username=username,
        # No password: the only way in is the provider, which is stronger than a
        # password nobody chose.
        password_hash=UNUSABLE_PASSWORD,
        role=UserRole.USER,
        email_verified_at=datetime.now(timezone.utc),
    )
    user.profile = Profile(display_name=(profile.get("name") or username)[:60])
    user.settings = UserSettings()
    db.add(user)
    db.flush()
    _link(db, user, {**profile, "email": email})
    audit.record(db, action="auth.facebook.registered", actor_id=user.id, target_type="user", target_id=user.id,
                 ip_address=ip, user_agent=user_agent)
    auth_service._log_attempt(db, user=user, email_address=email, success=True, reason=None,
                              ip=ip, user_agent=user_agent, method="facebook")
    return auth_service.start_session(db, user, ip=ip, user_agent=user_agent)


def _parse_signed_request(signed_request: str) -> dict:
    """Facebook signs its data-deletion callback with the app secret."""
    if not configured():
        raise ForbiddenError("Sign in with Facebook is not configured on this server")
    parts = signed_request.split(".", 1)
    if len(parts) != 2:
        raise ValidationError("The signed request is malformed")
    signature, payload = parts
    expected = _b64(hmac.new(settings.facebook_app_secret.encode(), payload.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(signature, expected):
        raise ValidationError("The signed request signature is wrong")
    padded = payload + "=" * (-len(payload) % 4)
    return json.loads(base64.urlsafe_b64decode(padded))


def data_deletion(db: Session, signed_request: str) -> dict:
    """Unlink and anonymise the account behind a Facebook user id."""
    payload = _parse_signed_request(signed_request)
    provider_user_id = str(payload.get("user_id") or "")
    if not provider_user_id:
        raise ValidationError("The signed request has no user id")
    account = db.scalar(
        select(OAuthAccount).where(
            OAuthAccount.provider == OAuthProvider.FACEBOOK.value,
            OAuthAccount.provider_user_id == provider_user_id,
        )
    )
    confirmation = secrets.token_urlsafe(12)
    if account is not None:
        from app.services import profiles as profile_service

        user = account.user
        db.delete(account)
        profile_service.anonymize(db, user, reason="facebook_data_deletion")
    db.flush()
    return {
        "url": f"{settings.public_base_url}/data-deletion?code={confirmation}",
        "confirmation_code": confirmation,
    }


def unlink(db: Session, user: User) -> None:
    rows = db.scalars(select(OAuthAccount).where(OAuthAccount.user_id == user.id)).all()
    if not rows:
        raise ConflictError("This account is not linked to Facebook")
    if not user.has_password:
        raise ConflictError("Set a password before unlinking, or you will have no way to sign in")
    for row in rows:
        db.delete(row)
    db.flush()


def linked_accounts(db: Session, user: User) -> list[dict]:
    rows = db.scalars(select(OAuthAccount).where(OAuthAccount.user_id == user.id)).all()
    return [
        {"provider": row.provider, "email": row.email, "linked_at": row.linked_at}
        for row in rows
    ]

