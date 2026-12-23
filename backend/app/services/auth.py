"""Registration, login, sessions, refresh rotation and two-factor auth."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import pyotp
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import ConflictError, ForbiddenError, UnauthorizedError, ValidationError
from app.core.security import (
    access_token_for,
    decrypt_secret,
    encrypt_secret,
    hash_password,
    random_token,
    token_fingerprint,
    validate_password_strength,
    verify_password,
)
from app.models import LoginEvent, Profile, RefreshToken, TwoFactorBackupCode, User, UserSettings
from app.models import Session as UserSession
from app.models.enums import EmailTokenPurpose, UserRole, UserStatus
from app.services import audit, email, tokens

# Said wherever a screen asks for a password on an account that has none: an account created
# through Facebook, before its owner ever set one.
NO_PASSWORD_MESSAGE = "This account has no password yet. Set one first from your account settings."

MAX_FAILED_LOGINS = 5
LOCKOUT_MINUTES = 15


def normalize_email(value: str) -> str:
    return value.strip().lower()


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _aware(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def get_user_by_email(db: Session, email_address: str) -> User | None:
    return db.scalar(select(User).where(User.email == normalize_email(email_address)))


def get_user_by_username(db: Session, username: str) -> User | None:
    return db.scalar(select(User).where(User.username == username.lower()))


def get_user(db: Session, user_id: uuid.UUID | str) -> User | None:
    return db.get(User, user_id)


def device_label(user_agent: str | None) -> str:
    if not user_agent:
        return "Unknown device"
    ua = user_agent.lower()
    platform = next((name for name, needle in (
        ("iPhone", "iphone"), ("iPad", "ipad"), ("Android", "android"),
        ("Windows", "windows"), ("macOS", "mac os"), ("Linux", "linux"),
    ) if needle in ua), "Unknown platform")
    browser = next((name for name, needle in (
        ("Chrome", "chrome"), ("Firefox", "firefox"), ("Safari", "safari"), ("Edge", "edg"),
    ) if needle in ua), "Browser")
    return f"{browser} on {platform}"


@dataclass
class AuthResult:
    user: User
    access_token: str
    expires_in: int
    refresh_token: str
    refresh_expires_in: int
    session: UserSession


def register(db: Session, *, email_address: str, username: str, display_name: str, password: str,
             ip: str | None = None, user_agent: str | None = None) -> User:
    from app.services import platform_settings

    if not platform_settings.get(db, "registration_open"):
        raise ForbiddenError("Registration is closed right now")
    email_address = normalize_email(email_address)
    username = username.lower()
    if get_user_by_email(db, email_address):
        raise ConflictError("An account with this email already exists")
    if get_user_by_username(db, username):
        raise ConflictError("This username is taken")
    # The name and the handle are words people read, so they answer to the owner's list
    # like anything else that gets published. There is no account yet, so a match is
    # recorded against the attempt rather than against a person.
    from app.services import banned_words as word_service

    word_service.enforce(db, actor=None, text=display_name, field="display name")
    word_service.enforce(db, actor=None, text=username, field="username")
    password_hash = hash_password(password)
    user = User(email=email_address, username=username, password_hash=password_hash, role=UserRole.USER)
    user.profile = Profile(display_name=display_name)
    user.settings = UserSettings()
    db.add(user)
    db.flush()
    raw_token = tokens.issue(db, user, EmailTokenPurpose.VERIFY_EMAIL, settings.email_token_ttl_minutes)
    subject, body = email.verification_email(display_name, f"{settings.public_base_url}/verify-email?token={raw_token}")
    email.send_email(db, to=email_address, subject=subject, body=body,
                     meta={"purpose": "verify_email", "token": raw_token})
    # The first title is granted as the account is created, so a new profile is never
    # without one: year one is theirs from the first second.
    from app.services import titles as title_service

    title_service.ensure_awarded(db, user)
    audit.record(db, action="auth.register", actor_id=user.id, target_type="user", target_id=user.id,
                 ip_address=ip, user_agent=user_agent)
    return user


def _log_attempt(db: Session, *, user: User | None, email_address: str, success: bool,
                 reason: str | None, ip: str | None, user_agent: str | None, method: str = "password") -> None:
    db.add(
        LoginEvent(
            user_id=user.id if user else None,
            email_attempted=normalize_email(email_address),
            success=success,
            method=method,
            failure_reason=reason,
            ip_address=ip,
            user_agent=(user_agent or "")[:400] or None,
        )
    )


def verify_second_factor(user: User, code: str | None, db: Session) -> bool:
    if not user.two_factor_enabled:
        return True
    if not code:
        raise UnauthorizedError("Two-factor code required", code="totp_required", status_code=401)
    secret = decrypt_secret(user.totp_secret_encrypted or "")
    if secret and pyotp.TOTP(secret).verify(code.strip(), valid_window=1):
        return True
    hashed = token_fingerprint(code.strip().upper())
    backup = db.scalar(
        select(TwoFactorBackupCode).where(
            TwoFactorBackupCode.user_id == user.id,
            TwoFactorBackupCode.code_hash == hashed,
            TwoFactorBackupCode.used_at.is_(None),
        )
    )
    if backup is not None:
        backup.used_at = utcnow()
        return True
    raise UnauthorizedError("Invalid two-factor code")


def authenticate(db: Session, *, email_address: str, password: str, totp_code: str | None,
                 ip: str | None, user_agent: str | None) -> User:
    user = get_user_by_email(db, email_address)
    if user is None:
        _log_attempt(db, user=None, email_address=email_address, success=False,
                     reason="unknown_email", ip=ip, user_agent=user_agent)
        db.commit()  # keep the audit trail of failed attempts
        raise UnauthorizedError("Invalid email or password")

    locked_until = _aware(user.locked_until)
    if locked_until and locked_until > utcnow():
        _log_attempt(db, user=user, email_address=email_address, success=False,
                     reason="locked", ip=ip, user_agent=user_agent)
        db.commit()
        raise ForbiddenError("Account temporarily locked after repeated failed sign-ins. Try again later.")

    if not verify_password(password, user.password_hash):
        user.failed_login_count += 1
        if user.failed_login_count >= MAX_FAILED_LOGINS:
            user.locked_until = utcnow() + timedelta(minutes=LOCKOUT_MINUTES)
            user.failed_login_count = 0
        _log_attempt(db, user=user, email_address=email_address, success=False,
                     reason="bad_password", ip=ip, user_agent=user_agent)
        db.commit()
        raise UnauthorizedError("Invalid email or password")

    if user.status == UserStatus.BANNED:
        _log_attempt(db, user=user, email_address=email_address, success=False, reason="banned", ip=ip, user_agent=user_agent)
        db.commit()
        raise ForbiddenError("This account has been banned")
    if user.status == UserStatus.SUSPENDED:
        until = _aware(user.suspended_until)
        if until is None or until > utcnow():
            _log_attempt(db, user=user, email_address=email_address, success=False, reason="suspended", ip=ip, user_agent=user_agent)
            db.commit()
            raise ForbiddenError("This account is suspended")
        user.status = UserStatus.ACTIVE
        user.suspended_until = None
    if user.status == UserStatus.DELETED:
        raise UnauthorizedError("Invalid email or password")

    try:
        verify_second_factor(user, totp_code, db)
    except UnauthorizedError:
        _log_attempt(db, user=user, email_address=email_address, success=False,
                     reason="bad_totp", ip=ip, user_agent=user_agent)
        db.commit()
        raise

    user.failed_login_count = 0
    user.locked_until = None
    user.last_login_at = utcnow()
    if user.status == UserStatus.DEACTIVATED:
        user.status = UserStatus.ACTIVE
    _log_attempt(db, user=user, email_address=email_address, success=True, reason=None, ip=ip, user_agent=user_agent)
    db.flush()
    return user


def _new_refresh_token(db: Session, user: User, session: UserSession) -> tuple[str, int]:
    raw = random_token(40)
    ttl_seconds = settings.refresh_token_ttl_days * 86400
    db.add(
        RefreshToken(
            session_id=session.id,
            user_id=user.id,
            token_hash=token_fingerprint(raw),
            expires_at=utcnow() + timedelta(seconds=ttl_seconds),
        )
    )
    db.flush()
    return raw, ttl_seconds


def start_session(db: Session, user: User, *, ip: str | None, user_agent: str | None) -> AuthResult:
    session = UserSession(
        user_id=user.id,
        device_name=device_label(user_agent),
        user_agent=(user_agent or "")[:400] or None,
        ip_address=ip,
        last_used_at=utcnow(),
        expires_at=utcnow() + timedelta(days=settings.refresh_token_ttl_days),
    )
    db.add(session)
    db.flush()
    access, expires_in = access_token_for(str(user.id), str(session.id), user.role.value)
    refresh, refresh_ttl = _new_refresh_token(db, user, session)
    audit.record(db, action="auth.login", actor_id=user.id, target_type="session", target_id=session.id,
                 ip_address=ip, user_agent=user_agent)
    return AuthResult(user=user, access_token=access, expires_in=expires_in,
                      refresh_token=refresh, refresh_expires_in=refresh_ttl, session=session)


def rotate_refresh(db: Session, raw_refresh: str, *, ip: str | None, user_agent: str | None) -> AuthResult:
    record = db.scalar(select(RefreshToken).where(RefreshToken.token_hash == token_fingerprint(raw_refresh)))
    if record is None:
        raise UnauthorizedError("Invalid refresh token")
    session = db.get(UserSession, record.session_id)
    if session is None or session.revoked_at is not None:
        raise UnauthorizedError("Session is no longer valid")
    if record.used_at is not None:
        # Token replay: revoke the whole session family.
        session.revoked_at = utcnow()
        session.revoked_reason = "refresh_token_reuse"
        for sibling in db.scalars(select(RefreshToken).where(RefreshToken.session_id == session.id)):
            sibling.revoked_at = sibling.revoked_at or utcnow()
        audit.record(db, action="auth.refresh_reuse_detected", actor_id=session.user_id,
                     target_type="session", target_id=session.id, ip_address=ip, user_agent=user_agent)
        db.commit()  # the revocation must survive the error response
        raise UnauthorizedError("Refresh token already used; session revoked")
    expires_at = _aware(record.expires_at)
    if expires_at and expires_at < utcnow():
        raise UnauthorizedError("Refresh token expired")
    user = db.get(User, record.user_id)
    if user is None or user.status in {UserStatus.BANNED, UserStatus.DELETED}:
        raise UnauthorizedError("Account is not available")
    record.used_at = utcnow()
    session.last_used_at = utcnow()
    if ip:
        session.ip_address = ip
    access, expires_in = access_token_for(str(user.id), str(session.id), user.role.value)
    refresh, refresh_ttl = _new_refresh_token(db, user, session)
    db.flush()
    return AuthResult(user=user, access_token=access, expires_in=expires_in,
                      refresh_token=refresh, refresh_expires_in=refresh_ttl, session=session)


def revoke_session(db: Session, session: UserSession, *, reason: str) -> None:
    if session.revoked_at is None:
        session.revoked_at = utcnow()
        session.revoked_reason = reason
        for token in db.scalars(select(RefreshToken).where(RefreshToken.session_id == session.id)):
            token.revoked_at = token.revoked_at or utcnow()
        db.flush()


def revoke_all_sessions(db: Session, user: User, *, reason: str, keep_session_id: uuid.UUID | None = None) -> int:
    count = 0
    for session in db.scalars(select(UserSession).where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None))):
        if keep_session_id and session.id == keep_session_id:
            continue
        revoke_session(db, session, reason=reason)
        count += 1
    return count


def list_sessions(db: Session, user: User) -> list[UserSession]:
    return list(
        db.scalars(
            select(UserSession)
            .where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None))
            .order_by(UserSession.created_at.desc())
        )
    )


def login_history(db: Session, user: User, limit: int = 20) -> list[LoginEvent]:
    return list(
        db.scalars(
            select(LoginEvent).where(LoginEvent.user_id == user.id).order_by(LoginEvent.created_at.desc()).limit(limit)
        )
    )


def verify_email(db: Session, raw_token: str) -> User:
    token = tokens.consume(db, raw_token, EmailTokenPurpose.VERIFY_EMAIL)
    user = db.get(User, token.user_id)
    if user is None:
        raise ValidationError("This link is not valid")
    if user.email_verified_at is None:
        user.email_verified_at = utcnow()
    audit.record(db, action="auth.email_verified", actor_id=user.id, target_type="user", target_id=user.id)
    return user


def request_password_reset(db: Session, email_address: str, ip: str | None, user_agent: str | None) -> None:
    user = get_user_by_email(db, email_address)
    if user is None or user.status == UserStatus.DELETED:
        return  # do not disclose account existence
    raw = tokens.issue(db, user, EmailTokenPurpose.RESET_PASSWORD, settings.password_reset_ttl_minutes)
    subject, body = email.password_reset_email(
        user.profile.display_name, f"{settings.public_base_url}/reset-password?token={raw}"
    )
    email.send_email(db, to=user.email, subject=subject, body=body,
                     meta={"purpose": "reset_password", "token": raw})
    audit.record(db, action="auth.password_reset_requested", actor_id=user.id, target_type="user",
                 target_id=user.id, ip_address=ip, user_agent=user_agent)


def reset_password(db: Session, raw_token: str, new_password: str, *, ip: str | None = None,
                   user_agent: str | None = None) -> User:
    validate_password_strength(new_password)
    token = tokens.consume(db, raw_token, EmailTokenPurpose.RESET_PASSWORD)
    user = db.get(User, token.user_id)
    if user is None:
        raise ValidationError("This link is not valid")
    user.password_hash = hash_password(new_password)
    user.password_changed_at = utcnow()
    revoke_all_sessions(db, user, reason="password_reset")
    audit.record(db, action="auth.password_reset", actor_id=user.id, target_type="user", target_id=user.id,
                 ip_address=ip, user_agent=user_agent)
    return user


def set_password(db: Session, user: User, new_password: str, *, keep_session_id: uuid.UUID | None = None,
                 ip: str | None = None, user_agent: str | None = None) -> None:
    """Give a password to an account that has never had one, such as a Facebook account.

    The person is already signed in, so no current password is asked for; every other
    device is signed out, exactly as a password change would do.
    """
    if user.has_password:
        raise ConflictError("This account already has a password. Change it instead.")
    validate_password_strength(new_password)
    user.password_hash = hash_password(new_password)
    user.password_changed_at = utcnow()
    revoke_all_sessions(db, user, reason="password_set", keep_session_id=keep_session_id)
    audit.record(db, action="auth.password_set", actor_id=user.id, target_type="user", target_id=user.id,
                 ip_address=ip, user_agent=user_agent)
    subject, body = email.password_set_email(user.profile.display_name)
    email.send_email(db, to=user.email, subject=subject, body=body, meta={"purpose": "password_set"})


def confirm_identity(db: Session, user: User, password: str, totp_code: str | None, *,
                     ip: str | None = None, user_agent: str | None = None) -> None:
    """Check the password (and the second factor when it is on) without changing anything."""
    if not verify_password(password, user.password_hash):
        _log_attempt(db, user=user, email_address=user.email, success=False, reason="reauth_failed",
                     ip=ip, user_agent=user_agent)
        raise UnauthorizedError("That password is not correct")
    if not verify_second_factor(user, totp_code, db):
        raise UnauthorizedError("That code is not correct")
    audit.record(db, action="auth.reauthenticated", actor_id=user.id, target_type="user", target_id=user.id,
                 ip_address=ip, user_agent=user_agent)


def change_password(db: Session, user: User, current_password: str, new_password: str, *,
                    keep_session_id: uuid.UUID | None = None, ip: str | None = None,
                    user_agent: str | None = None) -> None:
    if not user.has_password:
        raise ConflictError(NO_PASSWORD_MESSAGE)
    if not verify_password(current_password, user.password_hash):
        raise UnauthorizedError("Current password is incorrect")
    if verify_password(new_password, user.password_hash):
        raise ValidationError("New password must be different from the current one")
    user.password_hash = hash_password(new_password)
    user.password_changed_at = utcnow()
    revoke_all_sessions(db, user, reason="password_change", keep_session_id=keep_session_id)
    audit.record(db, action="auth.password_changed", actor_id=user.id, target_type="user", target_id=user.id,
                 ip_address=ip, user_agent=user_agent)


def setup_two_factor(user: User) -> tuple[str, str]:
    secret = pyotp.random_base32()
    user.totp_secret_encrypted = encrypt_secret(secret)
    url = pyotp.TOTP(secret).provisioning_uri(name=user.email, issuer_name="Bsocial")
    return secret, url


def enable_two_factor(db: Session, user: User, code: str) -> list[str]:
    secret = decrypt_secret(user.totp_secret_encrypted or "")
    if not secret:
        raise ValidationError("Start the two-factor setup first")
    if not pyotp.TOTP(secret).verify(code.strip(), valid_window=1):
        raise ValidationError("That code is not valid")
    user.totp_enabled_at = utcnow()
    codes = _generate_backup_codes(db, user)
    audit.record(db, action="auth.2fa_enabled", actor_id=user.id, target_type="user", target_id=user.id)
    return codes


def _generate_backup_codes(db: Session, user: User) -> list[str]:
    for old in db.scalars(select(TwoFactorBackupCode).where(TwoFactorBackupCode.user_id == user.id)):
        db.delete(old)
    raw_codes = [f"{random_token(5)[:5]}-{random_token(5)[:5]}".upper() for _ in range(8)]
    for raw in raw_codes:
        db.add(TwoFactorBackupCode(user_id=user.id, code_hash=token_fingerprint(raw)))
    db.flush()
    return raw_codes


def regenerate_backup_codes(db: Session, user: User) -> list[str]:
    if not user.two_factor_enabled:
        raise ValidationError("Two-factor authentication is not enabled")
    return _generate_backup_codes(db, user)


def disable_two_factor(db: Session, user: User, password: str, code: str | None) -> None:
    if not verify_password(password, user.password_hash):
        raise UnauthorizedError("Password is incorrect")
    if user.two_factor_enabled:
        verify_second_factor(user, code, db)
    user.totp_enabled_at = None
    user.totp_secret_encrypted = None
    for backup in db.scalars(select(TwoFactorBackupCode).where(TwoFactorBackupCode.user_id == user.id)):
        db.delete(backup)
    audit.record(db, action="auth.2fa_disabled", actor_id=user.id, target_type="user", target_id=user.id)


def count_users(db: Session) -> int:
    return int(db.scalar(select(func.count()).select_from(User)) or 0)
