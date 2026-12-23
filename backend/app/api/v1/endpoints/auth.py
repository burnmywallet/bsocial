"""Authentication, session management and account security endpoints."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Request, Response, status
from pydantic import BaseModel, Field

from app.api.deps import CurrentSession, CurrentUser, DbSession, request_meta
from app.core.config import settings
from app.core.errors import NotFoundError, UnauthorizedError
from app.core.rate_limit import enforce
from app.models import Session as UserSession
from app.schemas.auth import (
    BackupCodesResponse,
    EmailRequest,
    LoginEventOut,
    LoginRequest,
    PasswordChangeRequest,
    PasswordResetRequest,
    PasswordSetRequest,
    RefreshResponse,
    RegisterRequest,
    SessionOut,
    TokenResponse,
    TwoFactorDisableRequest,
    TwoFactorEnableRequest,
    TwoFactorSetupResponse,
    VerifyEmailRequest,
)
from app.schemas.common import Message
from app.services import auth as auth_service
from app.services import profiles as profile_service

router = APIRouter(prefix="/auth", tags=["auth"])


class RefreshRequest(BaseModel):
    refresh_token: str | None = Field(default=None, max_length=200)


def _set_refresh_cookie(response: Response, token: str, max_age: int) -> None:
    response.set_cookie(
        key=settings.refresh_cookie_name,
        value=token,
        max_age=max_age,
        httponly=True,
        secure=settings.refresh_cookie_secure,
        samesite="lax",
        path=f"{settings.api_v1_prefix}/auth",
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(settings.refresh_cookie_name, path=f"{settings.api_v1_prefix}/auth")


def _refresh_token_from(request: Request, body: RefreshRequest | None) -> str:
    cookie_token = request.cookies.get(settings.refresh_cookie_name)
    if cookie_token:
        if request.headers.get("x-csrf") != "1":
            raise UnauthorizedError("Missing CSRF header")
        return cookie_token
    if body and body.refresh_token:
        return body.refresh_token
    raise UnauthorizedError("Refresh token missing")


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, response: Response, db: DbSession) -> TokenResponse:
    ip, ua = request_meta(request)
    enforce(f"register:{ip}", limit=settings.rate_limit_register_per_hour, window_seconds=3600)
    user = auth_service.register(
        db,
        email_address=payload.email,
        username=payload.username,
        display_name=payload.display_name,
        password=payload.password,
        ip=ip,
        user_agent=ua,
    )
    result = auth_service.start_session(db, user, ip=ip, user_agent=ua)
    db.commit()
    _set_refresh_cookie(response, result.refresh_token, result.refresh_expires_in)
    return TokenResponse(
        access_token=result.access_token,
        expires_in=result.expires_in,
        user=profile_service.me_out(db, result.user),
    )


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, response: Response, db: DbSession) -> TokenResponse:
    ip, ua = request_meta(request)
    enforce(f"login:{ip}", limit=settings.rate_limit_login_per_minute, window_seconds=60)
    user = auth_service.authenticate(
        db, email_address=payload.email, password=payload.password, totp_code=payload.totp_code, ip=ip, user_agent=ua
    )
    result = auth_service.start_session(db, user, ip=ip, user_agent=ua)
    db.commit()
    _set_refresh_cookie(response, result.refresh_token, result.refresh_expires_in)
    return TokenResponse(
        access_token=result.access_token,
        expires_in=result.expires_in,
        user=profile_service.me_out(db, result.user),
    )


@router.post("/refresh", response_model=RefreshResponse)
def refresh(request: Request, response: Response, db: DbSession, body: RefreshRequest | None = None) -> RefreshResponse:
    ip, ua = request_meta(request)
    raw = _refresh_token_from(request, body)
    result = auth_service.rotate_refresh(db, raw, ip=ip, user_agent=ua)
    db.commit()
    _set_refresh_cookie(response, result.refresh_token, result.refresh_expires_in)
    return RefreshResponse(access_token=result.access_token, expires_in=result.expires_in)


@router.post("/logout", response_model=Message)
def logout(request: Request, response: Response, db: DbSession, session: CurrentSession) -> Message:
    auth_service.revoke_session(db, session, reason="logout")
    db.commit()
    _clear_refresh_cookie(response)
    return Message(message="Signed out")


@router.post("/logout-all", response_model=Message)
def logout_all(db: DbSession, user: CurrentUser, response: Response) -> Message:
    count = auth_service.revoke_all_sessions(db, user, reason="logout_all")
    db.commit()
    _clear_refresh_cookie(response)
    return Message(message=f"Signed out of {count} session(s)")


@router.get("/sessions", response_model=list[SessionOut])
def list_sessions(db: DbSession, user: CurrentUser, session: CurrentSession) -> list[SessionOut]:
    rows = auth_service.list_sessions(db, user)
    return [
        SessionOut.model_validate(row).model_copy(update={"current": row.id == session.id}) for row in rows
    ]


@router.delete("/sessions/{session_id}", response_model=Message)
def revoke_session(session_id: uuid.UUID, db: DbSession, user: CurrentUser) -> Message:
    row = db.get(UserSession, session_id)
    if row is None or row.user_id != user.id:
        raise NotFoundError("Session not found")
    auth_service.revoke_session(db, row, reason="revoked_by_user")
    db.commit()
    return Message(message="Session revoked")


@router.get("/login-history", response_model=list[LoginEventOut])
def login_history(db: DbSession, user: CurrentUser) -> list[LoginEventOut]:
    return [LoginEventOut.model_validate(row) for row in auth_service.login_history(db, user)]


@router.post("/email/verify-request", response_model=Message)
def request_verification(request: Request, db: DbSession, user: CurrentUser) -> Message:
    ip, ua = request_meta(request)
    enforce(f"verify:{ip}", limit=settings.rate_limit_password_reset_per_hour, window_seconds=3600)
    if user.email_verified:
        return Message(message="Email is already verified")
    from app.models.enums import EmailTokenPurpose
    from app.services import email as email_service
    from app.services import tokens as token_service

    raw = token_service.issue(db, user, EmailTokenPurpose.VERIFY_EMAIL, settings.email_token_ttl_minutes)
    subject, body = email_service.verification_email(
        user.profile.display_name, f"{settings.public_base_url}/verify-email?token={raw}"
    )
    email_service.send_email(db, to=user.email, subject=subject, body=body,
                             meta={"purpose": "verify_email", "token": raw})
    db.commit()
    return Message(message="Verification email sent")


@router.post("/email/verify", response_model=Message)
def verify_email(payload: VerifyEmailRequest, db: DbSession) -> Message:
    auth_service.verify_email(db, payload.token)
    db.commit()
    return Message(message="Email verified")


@router.post("/password/forgot", response_model=Message)
def forgot_password(payload: EmailRequest, request: Request, db: DbSession) -> Message:
    ip, ua = request_meta(request)
    enforce(f"forgot:{ip}", limit=settings.rate_limit_password_reset_per_hour, window_seconds=3600)
    auth_service.request_password_reset(db, payload.email, ip, ua)
    db.commit()
    return Message(message="If that email has an account, a reset link is on its way")


@router.post("/password/reset", response_model=Message)
def reset_password(payload: PasswordResetRequest, request: Request, db: DbSession) -> Message:
    ip, ua = request_meta(request)
    enforce(f"reset:{ip}", limit=settings.rate_limit_password_reset_per_hour, window_seconds=3600)
    auth_service.reset_password(db, payload.token, payload.new_password, ip=ip, user_agent=ua)
    db.commit()
    return Message(message="Password updated. Sign in with your new password.")


@router.post("/password/set", response_model=Message)
def set_password(payload: PasswordSetRequest, request: Request, db: DbSession,
                 user: CurrentUser, session: CurrentSession) -> Message:
    ip, ua = request_meta(request)
    auth_service.set_password(db, user, payload.new_password, keep_session_id=session.id, ip=ip, user_agent=ua)
    db.commit()
    return Message(message="Password set. You can now sign in with your email and password.")


@router.post("/password/change", response_model=Message)
def change_password(payload: PasswordChangeRequest, request: Request, db: DbSession,
                    user: CurrentUser, session: CurrentSession) -> Message:
    ip, ua = request_meta(request)
    auth_service.change_password(
        db, user, payload.current_password, payload.new_password,
        keep_session_id=session.id, ip=ip, user_agent=ua,
    )
    db.commit()
    return Message(message="Password updated")


class ReauthRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)
    totp_code: str | None = Field(default=None, max_length=32)


class ReauthResponse(BaseModel):
    reauth_token: str
    expires_in: int


@router.post("/reauth", response_model=ReauthResponse)
def reauth(payload: ReauthRequest, request: Request, db: DbSession, user: CurrentUser) -> ReauthResponse:
    """Prove it is still you, and get the token the sensitive staff calls ask for."""
    from app.api.deps_sensitive import REAUTH_TTL_SECONDS, issue_reauth_token

    ip, user_agent = request_meta(request)
    enforce(f"reauth:{user.id}", limit=settings.rate_limit_login_per_minute * 3, window_seconds=300)
    auth_service.confirm_identity(
        db, user, payload.password, payload.totp_code, ip=ip, user_agent=user_agent
    )
    db.commit()
    return ReauthResponse(reauth_token=issue_reauth_token(user), expires_in=REAUTH_TTL_SECONDS)


@router.post("/2fa/setup", response_model=TwoFactorSetupResponse)
def setup_two_factor(db: DbSession, user: CurrentUser) -> TwoFactorSetupResponse:
    secret, url = auth_service.setup_two_factor(user)
    db.commit()
    return TwoFactorSetupResponse(secret=secret, otpauth_url=url)


@router.post("/2fa/enable", response_model=BackupCodesResponse)
def enable_two_factor(payload: TwoFactorEnableRequest, db: DbSession, user: CurrentUser) -> BackupCodesResponse:
    codes = auth_service.enable_two_factor(db, user, payload.code)
    db.commit()
    return BackupCodesResponse(codes=codes)


@router.post("/2fa/disable", response_model=Message)
def disable_two_factor(payload: TwoFactorDisableRequest, db: DbSession, user: CurrentUser) -> Message:
    auth_service.disable_two_factor(db, user, payload.password, payload.code)
    db.commit()
    return Message(message="Two-factor authentication disabled")


@router.post("/2fa/backup-codes", response_model=BackupCodesResponse)
def regenerate_backup_codes(db: DbSession, user: CurrentUser) -> BackupCodesResponse:
    codes = auth_service.regenerate_backup_codes(db, user)
    db.commit()
    return BackupCodesResponse(codes=codes)
