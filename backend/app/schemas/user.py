"""User, profile and settings models."""

from __future__ import annotations

import uuid
from datetime import date, datetime

from pydantic import BaseModel, Field, HttpUrl, field_validator

from app.models.enums import (
    AudienceVisibility,
    Language,
    ProfileVisibility,
    ThemeName,
    UserRole,
    UserStatus,
    VerificationStatus,
)
from app.schemas.common import ORMModel


class MediaOut(ORMModel):
    id: uuid.UUID
    kind: str
    width: int | None
    height: int | None
    url: str
    thumbnail_url: str | None = None


class ProfileOut(BaseModel):
    display_name: str
    bio: str | None = None
    location: str | None = None
    website: str | None = None
    gender: str | None = None
    gender_visibility: AudienceVisibility
    birthday: date | None = None
    birthday_visibility: AudienceVisibility
    visibility: ProfileVisibility
    verification_status: VerificationStatus
    avatar: MediaOut | None = None
    cover: MediaOut | None = None


class UserCard(BaseModel):
    """Compact public representation used in lists."""

    id: uuid.UUID
    username: str
    display_name: str
    avatar_url: str | None = None
    is_following: bool = False
    follows_you: bool = False
    is_private: bool = False


class PublicUser(UserCard):
    bio: str | None = None
    location: str | None = None
    website: str | None = None
    gender: str | None = None
    birthday: date | None = None
    profile: ProfileOut | None = None
    followers_count: int = 0
    following_count: int = 0
    posts_count: int = 0
    friends_count: int = 0
    friend_status: str = "none"
    restricted: bool = False
    follow_status: str | None = None
    is_blocked: bool = False
    joined_at: datetime


class MeOut(BaseModel):
    id: uuid.UUID
    email: str
    username: str
    role: UserRole
    status: UserStatus
    email_verified: bool
    two_factor_enabled: bool
    display_name: str
    avatar_url: str | None = None
    created_at: datetime
    settings: SettingsOut
    profile: ProfileOut


class SettingsOut(ORMModel):
    language: Language
    theme: ThemeName
    reduced_motion: bool
    email_notifications: bool
    who_can_follow: str
    who_can_message: str
    show_activity_status: bool


class SettingsUpdate(BaseModel):
    language: Language | None = None
    theme: ThemeName | None = None
    reduced_motion: bool | None = None
    email_notifications: bool | None = None
    who_can_follow: str | None = Field(default=None, pattern="^(everyone|followers)$")
    who_can_message: str | None = Field(default=None, pattern="^(everyone|followers)$")
    show_activity_status: bool | None = None


class ProfileUpdate(BaseModel):
    display_name: str | None = Field(default=None, min_length=1, max_length=60)
    bio: str | None = Field(default=None, max_length=320)
    location: str | None = Field(default=None, max_length=80)
    website: HttpUrl | None = None
    gender: str | None = Field(default=None, pattern="^(female|male|other|unspecified)$")
    gender_visibility: AudienceVisibility | None = None
    birthday: date | None = None
    birthday_visibility: AudienceVisibility | None = None
    visibility: ProfileVisibility | None = None

    @field_validator("display_name")
    @classmethod
    def _clean_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(value.split())
        if not cleaned:
            raise ValueError("Display name cannot be empty")
        return cleaned

    @field_validator("birthday")
    @classmethod
    def _birthday_not_future(cls, value: date | None) -> date | None:
        if value and value > date.today():
            raise ValueError("Birthday cannot be in the future")
        return value


class DeactivateRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)


class DeleteAccountRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)
    confirm: str = Field(description="Type your username to confirm")


class FollowRequestOut(BaseModel):
    id: uuid.UUID
    user: UserCard
    created_at: datetime


MeOut.model_rebuild()
