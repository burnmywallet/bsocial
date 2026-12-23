"""Admin dashboard schemas."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, EmailStr, Field

from app.models.enums import ModerationActionKind, ReportTarget, UserRole, UserStatus


class AdminUserOut(BaseModel):
    id: uuid.UUID
    username: str
    email: str
    display_name: str
    role: UserRole
    status: UserStatus
    email_verified: bool
    created_at: datetime
    last_login_at: datetime | None = None
    suspended_until: datetime | None = None
    moderation_reason: str | None = None


class AdminLoginRow(BaseModel):
    success: bool
    method: str
    ip_address: str | None = None
    failure_reason: str | None = None
    created_at: datetime


class AdminUserDetail(AdminUserOut):
    """One account, with the numbers an owner needs before deciding anything about it."""

    has_password: bool
    posts: int
    comments: int
    reports_against: int
    reports_filed: int
    reactions_given: int
    active_sessions: int
    recent_logins: list[AdminLoginRow]
    recent_actions: list[ModerationActionOut]


class AdminContentRow(BaseModel):
    """One post or comment as the console lists it, removed or not."""

    id: uuid.UUID
    kind: str
    excerpt: str
    author_id: uuid.UUID
    author_username: str
    created_at: datetime
    removed: bool
    removed_at: datetime | None = None
    report_count: int = 0


class AdminContentPage(BaseModel):
    items: list[AdminContentRow]
    total: int
    limit: int
    offset: int
    has_more: bool


class AdminContainerRow(BaseModel):
    id: uuid.UUID
    container_id: uuid.UUID
    kind: str
    name: str
    slug: str
    owner_username: str
    members: int
    posts: int
    removed: bool
    created_at: datetime


class AdminContainerPage(BaseModel):
    items: list[AdminContainerRow]
    total: int
    limit: int
    offset: int
    has_more: bool


class AdminTitleGrant(BaseModel):
    key: str
    year: int
    ar: str
    en: str
    holders: int


class AdminTitlePerson(BaseModel):
    username: str
    display_name: str
    titles: list[dict]


class AdminTitlesOut(BaseModel):
    catalogue_size: int
    granted_total: int
    holders: int
    catalogue: list[AdminTitleGrant]
    recent: list[dict]
    person: AdminTitlePerson | None = None


class AdminStats(BaseModel):
    total_users: int
    active_users_30d: int
    new_users_7d: int
    verified_users: int
    suspended_users: int
    pending_reports: int = 0
    media_storage_bytes: int


class TrendTopOut(BaseModel):
    """One live weight, described well enough to read without opening anything else."""

    target_type: str
    label: str
    weight: int
    expires_at: datetime


class Overview(BaseModel):
    """Everything the dashboard's front page shows, in one request."""

    total_users: int
    active_users_30d: int
    active_users_24h: int
    new_users_24h: int
    new_users_7d: int
    verified_users: int
    suspended_users: int
    banned_users: int
    total_posts: int
    total_comments: int
    total_groups: int
    total_pages: int
    total_messages: int
    total_reels: int
    total_stories: int
    reports_open: int
    reports_total: int
    media_storage_bytes: int
    media_files: int
    total_reactions: int
    trend_active: int
    trend_top: list[TrendTopOut]


class AnalyticsPoint(BaseModel):
    day: str
    users: int
    posts: int
    comments: int
    messages: int
    reactions: int
    reports: int


class Analytics(BaseModel):
    days: int
    points: list[AnalyticsPoint]


class ModerationActionOut(BaseModel):
    id: uuid.UUID
    moderator_id: uuid.UUID | None
    moderator_username: str | None
    report_id: uuid.UUID | None
    target_type: ReportTarget
    target_id: uuid.UUID
    action: ModerationActionKind
    note: str | None
    created_at: datetime


class SettingOut(BaseModel):
    key: str
    kind: str
    label: str
    help: str
    value: Any
    min: int | None = None
    max: int | None = None


class SettingsOut(BaseModel):
    items: list[SettingOut]


class SettingsUpdate(BaseModel):
    values: dict[str, Any] = Field(min_length=1)


class EmailSettingsOut(BaseModel):
    """The mail configuration as the dashboard sees it: never the password itself."""

    host: str
    port: int
    username: str
    password_set: bool
    encryption: Literal["starttls", "ssl", "none"]
    from_name: str
    from_address: str
    source: Literal["dashboard", "environment", "console"]
    configured: bool
    env_available: bool


class EmailSettingsUpdate(BaseModel):
    """Every field optional: an omitted or empty field keeps what is stored."""

    host: str | None = Field(default=None, max_length=255)
    port: int | None = Field(default=None, ge=1, le=65535)
    username: str | None = Field(default=None, max_length=255)
    password: str | None = Field(default=None, max_length=256)
    encryption: Literal["starttls", "ssl", "none"] | None = None
    from_name: str | None = Field(default=None, max_length=120)
    from_address: EmailStr | None = None


class EmailTestRequest(BaseModel):
    to: EmailStr | None = None


class EmailTestResult(BaseModel):
    ok: bool
    detail: str
    error: str | None = None
    source: Literal["dashboard", "environment", "console"]


class HealthOut(BaseModel):
    status: str
    database: str
    version: str
    uptime_seconds: int
    environment: str
    migrations: str


class JobsOut(BaseModel):
    email_pending: int
    email_sent: int
    email_failed: int
    recent: list[dict]


class SuspendRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=255)
    days: int | None = Field(default=None, ge=1, le=365)


class BanRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=255)


class AuditLogOut(BaseModel):
    id: uuid.UUID
    actor_id: uuid.UUID | None
    action: str
    target_type: str | None
    target_id: str | None
    metadata: dict | None = None
    ip_address: str | None
    created_at: datetime
