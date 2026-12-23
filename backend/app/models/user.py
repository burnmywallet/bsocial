"""User identity, profile and settings."""

from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, Enum, ForeignKey, Index, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.models.enums import (
    AudienceVisibility,
    Language,
    ProfileVisibility,
    StrEnum,
    ThemeName,
    UserRole,
    UserStatus,
    VerificationStatus,
)

# What an account created through a provider carries instead of a hash: a value no password
# can ever match. It keeps the column non-null and makes "this account has no password of
# its own" a fact the rest of the product can read.
UNUSABLE_PASSWORD = "!"


def enum_column(enum_cls: type[StrEnum], name: str) -> Enum:
    """Portable enum column: VARCHAR + CHECK constraint instead of a PG type."""
    return Enum(enum_cls, name=name, native_enum=False, length=32, validate_strings=True)


class User(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "users"

    email: Mapped[str] = mapped_column(String(255), nullable=False, unique=True, index=True)
    username: Mapped[str] = mapped_column(String(32), nullable=False, unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role: Mapped[UserRole] = mapped_column(enum_column(UserRole, "user_role"), default=UserRole.USER, nullable=False)
    status: Mapped[UserStatus] = mapped_column(
        enum_column(UserStatus, "user_status"), default=UserStatus.ACTIVE, nullable=False
    )

    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Written at most once every few minutes per account by the auth dependency, and only
    # ever shown to others when the account keeps its activity status switched on.
    last_active_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    password_changed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    failed_login_count: Mapped[int] = mapped_column(default=0, nullable=False)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    suspended_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    moderation_reason: Mapped[str | None] = mapped_column(String(255))

    totp_secret_encrypted: Mapped[str | None] = mapped_column(String(512))
    totp_enabled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    profile: Mapped[Profile] = relationship(back_populates="user", uselist=False, cascade="all, delete-orphan")
    settings: Mapped[UserSettings] = relationship(
        back_populates="user", uselist=False, cascade="all, delete-orphan"
    )

    @property
    def is_active(self) -> bool:
        return self.status == UserStatus.ACTIVE

    @property
    def email_verified(self) -> bool:
        return self.email_verified_at is not None

    @property
    def two_factor_enabled(self) -> bool:
        return self.totp_enabled_at is not None

    @property
    def is_staff(self) -> bool:
        """Whether this account works the product: a moderator, an admin, or the owner."""
        return self.role in {UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.MODERATOR}

    @property
    def has_password(self) -> bool:
        """Whether the person can sign in with an email and a password of their own."""
        return bool(self.password_hash) and self.password_hash != UNUSABLE_PASSWORD

    def __repr__(self) -> str:  # pragma: no cover
        return f"<User {self.username}>"


class Profile(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "profiles"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    display_name: Mapped[str] = mapped_column(String(60), nullable=False)
    bio: Mapped[str | None] = mapped_column(String(320))
    location: Mapped[str | None] = mapped_column(String(80))
    website: Mapped[str | None] = mapped_column(String(200))
    gender: Mapped[str | None] = mapped_column(String(20))
    gender_visibility: Mapped[AudienceVisibility] = mapped_column(
        enum_column(AudienceVisibility, "audience_visibility"),
        default=AudienceVisibility.PUBLIC,
        nullable=False,
    )
    birthday: Mapped[date | None] = mapped_column(Date)
    birthday_visibility: Mapped[AudienceVisibility] = mapped_column(
        enum_column(AudienceVisibility, "audience_visibility"),
        default=AudienceVisibility.FOLLOWERS,
        nullable=False,
    )
    visibility: Mapped[ProfileVisibility] = mapped_column(
        enum_column(ProfileVisibility, "profile_visibility"),
        default=ProfileVisibility.PUBLIC,
        nullable=False,
    )
    avatar_media_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("media_files.id", ondelete="SET NULL")
    )
    cover_media_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("media_files.id", ondelete="SET NULL")
    )
    verification_status: Mapped[VerificationStatus] = mapped_column(
        enum_column(VerificationStatus, "verification_status"),
        default=VerificationStatus.NONE,
        nullable=False,
    )
    verification_note: Mapped[str | None] = mapped_column(Text)

    user: Mapped[User] = relationship(back_populates="profile")

    __table_args__ = (Index("ix_profiles_display_name", "display_name"),)


class UserSettings(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "user_settings"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    language: Mapped[Language] = mapped_column(enum_column(Language, "language"), default=Language.EN, nullable=False)
    theme: Mapped[ThemeName] = mapped_column(
        enum_column(ThemeName, "theme_name"), default=ThemeName.BSOCIAL_DARK, nullable=False
    )
    # The look of the shell, kept on the account so it follows the person to any device:
    # auto follows the platform, material and ios are explicit choices.
    platform_theme: Mapped[str] = mapped_column(String(16), default="auto", nullable=False)
    # comfortable | compact: how much room each row and card takes.
    density: Mapped[str] = mapped_column(String(16), default="comfortable", nullable=False)
    reduced_motion: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    email_notifications: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    who_can_follow: Mapped[str] = mapped_column(String(20), default="everyone", nullable=False)
    who_can_message: Mapped[str] = mapped_column(String(20), default="everyone", nullable=False)
    show_activity_status: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # who_can_comment: everyone | followers | nobody
    who_can_comment: Mapped[str] = mapped_column(String(20), default="everyone", nullable=False)
    # who_can_see_friends: everyone | friends | only_me
    who_can_see_friends: Mapped[str] = mapped_column(String(20), default="everyone", nullable=False)
    # discoverable: appear in people search for accounts that are not yours
    discoverable: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    user: Mapped[User] = relationship(back_populates="settings")


class TwoFactorBackupCode(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    __tablename__ = "two_factor_backup_codes"

    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    code_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (Index("ix_backup_codes_user", "user_id"),)
