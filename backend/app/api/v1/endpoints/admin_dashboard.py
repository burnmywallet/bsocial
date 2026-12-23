"""The admin dashboard: overview, analytics, moderation history, settings, health, jobs.

Every number here is counted from the table that holds the rows. Nothing is cached and
nothing is estimated, so the dashboard cannot drift away from the product.
"""

from __future__ import annotations

import time
from datetime import datetime, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import BaseModel
from sqlalchemy import func, select, text

from app.api.deps import AdminUser, DbSession, PaginationParams
from app.core.config import settings
from app.models import (
    AuditLog,
    Comment,
    Content,
    EmailOutbox,
    Group,
    LoginEvent,
    MediaFile,
    Message,
    ModerationAction,
    Post,
    Reaction,
    Reel,
    Report,
    Story,
    TrendSignal,
    User,
)
from app.models.enums import ReportStatus, UserStatus
from app.models.pages import Page
from app.schemas.admin import (
    Analytics,
    AnalyticsPoint,
    EmailSettingsOut,
    EmailSettingsUpdate,
    EmailTestRequest,
    EmailTestResult,
    HealthOut,
    JobsOut,
    ModerationActionOut,
    Overview,
    SettingOut,
    SettingsOut,
    SettingsUpdate,
    TrendTopOut,
)
from app.schemas.common import Page as PageOf
from app.services import audit, email_settings, platform_settings
from app.services import email as email_service

router = APIRouter(prefix="/admin", tags=["admin"])

STARTED_AT = time.monotonic()
APP_VERSION = "1.0.0"


def _count(db, model, *conditions) -> int:
    stmt = select(func.count()).select_from(model)
    for condition in conditions:
        stmt = stmt.where(condition)
    return int(db.scalar(stmt) or 0)


def _describe_signal(db, signal: TrendSignal) -> TrendTopOut:
    """Name what a weight points at, so the dashboard does not show a bare uuid."""
    label = ""
    if signal.target_type == "hashtag":
        label = f"#{signal.target_key}"
    elif signal.target_type == "user":
        label = db.scalar(select(User.username).where(User.id == signal.target_id)) or ""
        label = f"@{label}" if label else ""
    else:
        body = db.scalar(select(Content.body).join(Post, Post.content_id == Content.id).where(Post.id == signal.target_id))
        label = " ".join((body or "").split())[:60]
    return TrendTopOut(
        target_type=signal.target_type,
        label=label or str(signal.target_id or signal.target_key or ""),
        weight=signal.weight,
        expires_at=signal.expires_at,
    )


@router.get("/overview", response_model=Overview)
def overview(db: DbSession, _: AdminUser) -> Overview:
    now = datetime.now(timezone.utc)
    day_ago = now - timedelta(days=1)
    week_ago = now - timedelta(days=7)
    month_ago = now - timedelta(days=30)

    def active_since(moment: datetime) -> int:
        return int(
            db.scalar(
                select(func.count(func.distinct(LoginEvent.user_id))).where(
                    LoginEvent.success.is_(True), LoginEvent.created_at >= moment
                )
            )
            or 0
        )

    live_signals = list(
        db.scalars(
            select(TrendSignal)
            .where(TrendSignal.expires_at > now)
            .order_by(func.abs(TrendSignal.weight).desc(), TrendSignal.created_at.desc())
            .limit(5)
        ).all()
    )

    return Overview(
        total_users=_count(db, User, User.status != UserStatus.DELETED),
        active_users_30d=active_since(month_ago),
        active_users_24h=active_since(day_ago),
        new_users_24h=_count(db, User, User.created_at >= day_ago),
        new_users_7d=_count(db, User, User.created_at >= week_ago),
        verified_users=_count(db, User, User.email_verified_at.isnot(None)),
        suspended_users=_count(db, User, User.status == UserStatus.SUSPENDED),
        banned_users=_count(db, User, User.status == UserStatus.BANNED),
        total_posts=_count(db, Post, Post.content.has(Content.deleted_at.is_(None))),
        total_comments=_count(db, Comment, Comment.deleted_at.is_(None)),
        total_groups=_count(db, Group, Group.deleted_at.is_(None)),
        total_pages=_count(db, Page, Page.deleted_at.is_(None)),
        total_messages=_count(db, Message, Message.deleted_at.is_(None)),
        total_reels=_count(db, Reel, Reel.content.has(Content.deleted_at.is_(None))),
        total_stories=_count(db, Story, Story.deleted_at.is_(None)),
        reports_open=_count(db, Report, Report.status == ReportStatus.OPEN),
        reports_total=_count(db, Report),
        media_storage_bytes=int(db.scalar(select(func.coalesce(func.sum(MediaFile.byte_size), 0))) or 0),
        media_files=_count(db, MediaFile, MediaFile.deleted_at.is_(None)),
        total_reactions=_count(db, Reaction),
        trend_active=_count(db, TrendSignal, TrendSignal.expires_at > now),
        trend_top=[_describe_signal(db, signal) for signal in live_signals[:5]],
    )


@router.get("/analytics", response_model=Analytics)
def analytics(db: DbSession, _: AdminUser, days: Annotated[int, Query(ge=1, le=90)] = 14) -> Analytics:
    """Daily counts, empty days included so the chart has no gaps."""
    today = datetime.now(timezone.utc).date()
    start = today - timedelta(days=days - 1)
    start_dt = datetime.combine(start, datetime.min.time(), tzinfo=timezone.utc)

    def per_day(model, column) -> dict[str, int]:
        # Dates are bucketed in UTC: the session timezone would shift a late-night row
        # into the next day and leave the chart disagreeing with the overview.
        day = func.date(func.timezone("UTC", column))
        rows = db.execute(select(day, func.count()).where(column >= start_dt).group_by(day)).all()
        return {str(row[0]): int(row[1]) for row in rows}

    users = per_day(User, User.created_at)
    posts = per_day(Post, Post.created_at)
    comments = per_day(Comment, Comment.created_at)
    messages = per_day(Message, Message.created_at)
    reactions = per_day(Reaction, Reaction.created_at)
    reports = per_day(Report, Report.created_at)

    points = []
    for offset in range(days):
        day = (start + timedelta(days=offset)).isoformat()
        points.append(
            AnalyticsPoint(
                day=day,
                users=users.get(day, 0),
                posts=posts.get(day, 0),
                comments=comments.get(day, 0),
                messages=messages.get(day, 0),
                reactions=reactions.get(day, 0),
                reports=reports.get(day, 0),
            )
        )
    return Analytics(days=days, points=points)


@router.get("/moderation-history", response_model=PageOf[ModerationActionOut])
def moderation_history(db: DbSession, _: AdminUser, page: PaginationParams) -> PageOf[ModerationActionOut]:
    total = int(db.scalar(select(func.count()).select_from(ModerationAction)) or 0)
    rows = list(
        db.scalars(
            select(ModerationAction)
            .order_by(ModerationAction.created_at.desc())
            .limit(page.limit)
            .offset(page.offset)
        )
    )
    moderators = {row.moderator_id: db.get(User, row.moderator_id) for row in rows if row.moderator_id}
    items = [
        ModerationActionOut(
            id=row.id,
            moderator_id=row.moderator_id,
            moderator_username=moderators[row.moderator_id].username if moderators.get(row.moderator_id) else None,
            report_id=row.report_id,
            target_type=row.target_type,
            target_id=row.target_id,
            action=row.action,
            note=row.note,
            created_at=row.created_at,
        )
        for row in rows
    ]
    return PageOf(items=items, total=total, limit=page.limit, offset=page.offset,
                  has_more=page.offset + len(items) < total)


def _settings_payload(db) -> SettingsOut:
    current = platform_settings.values(db)
    return SettingsOut(
        items=[
            SettingOut(
                key=entry["key"],
                kind=entry["kind"],
                label=entry["label"],
                help=entry["help"],
                min=entry["min"],
                max=entry["max"],
                value=current[entry["key"]],
            )
            for entry in platform_settings.describe()
        ]
    )


class AuditRetentionOut(BaseModel):
    retention_days: int
    rows: int
    oldest: str | None
    newest: str | None


@router.get("/audit-retention", response_model=AuditRetentionOut)
def audit_retention(db: DbSession, _: AdminUser) -> AuditRetentionOut:
    """How long the trail is kept, and how much of it there is right now."""
    rows = int(db.scalar(select(func.count()).select_from(AuditLog)) or 0)
    oldest = db.scalar(select(func.min(AuditLog.created_at)))
    newest = db.scalar(select(func.max(AuditLog.created_at)))
    return AuditRetentionOut(
        retention_days=int(platform_settings.get(db, "audit_retention_days")),
        rows=rows,
        oldest=oldest.isoformat() if oldest else None,
        newest=newest.isoformat() if newest else None,
    )


@router.post("/audit-purge", response_model=AuditRetentionOut)
def audit_purge(db: DbSession, admin: AdminUser) -> AuditRetentionOut:
    """Drop the rows that have aged out. The database refuses anything newer."""
    audit.purge_expired(db, actor_id=admin.id)
    db.commit()
    return audit_retention(db, admin)


@router.get("/settings", response_model=SettingsOut)
def read_settings(db: DbSession, _: AdminUser) -> SettingsOut:
    return _settings_payload(db)


@router.patch("/settings", response_model=SettingsOut)
def write_settings(payload: SettingsUpdate, db: DbSession, admin: AdminUser) -> SettingsOut:
    platform_settings.update(db, payload.values, actor_id=admin.id)
    audit.record(
        db,
        action="admin.settings_updated",
        actor_id=admin.id,
        target_type="platform",
        target_id=None,
        metadata={"keys": sorted(payload.values)},
    )
    db.commit()
    return _settings_payload(db)


@router.get("/email-settings", response_model=EmailSettingsOut)
def read_email_settings(db: DbSession, _: AdminUser) -> EmailSettingsOut:
    """How mail leaves the server, and where that answer comes from.

    The password is never part of the answer: only whether one is stored.
    """
    return EmailSettingsOut(**email_settings.payload(db))


@router.put("/email-settings", response_model=EmailSettingsOut)
def write_email_settings(
    payload: EmailSettingsUpdate, db: DbSession, admin: AdminUser
) -> EmailSettingsOut:
    changes = payload.model_dump(exclude_none=True)
    applied = email_settings.update(db, changes, actor_id=admin.id)
    audit.record(
        db,
        action="admin.email_settings_updated",
        actor_id=admin.id,
        target_type="platform",
        target_id=None,
        metadata={"fields": applied},
    )
    db.commit()
    return EmailSettingsOut(**email_settings.payload(db))


@router.post("/email-settings/test", response_model=EmailTestResult)
def test_email_settings(
    payload: EmailTestRequest, db: DbSession, admin: AdminUser
) -> EmailTestResult:
    """Send one real message now and report what the server said."""
    recipient = str(payload.to) if payload.to else admin.email
    return EmailTestResult(**email_service.send_test(db, recipient))


@router.get("/health", response_model=HealthOut)
def health(db: DbSession, _: AdminUser) -> HealthOut:
    database = "ok"
    version = None
    try:
        version = db.scalar(text("SELECT version_num FROM alembic_version"))
    except Exception:  # pragma: no cover - only when the database is down
        database = "unreachable"
    return HealthOut(
        status="ok" if database == "ok" else "degraded",
        database=database,
        version=APP_VERSION,
        uptime_seconds=int(time.monotonic() - STARTED_AT),
        environment=settings.environment,
        migrations=version or "unknown",
    )


@router.get("/jobs", response_model=JobsOut)
def jobs(db: DbSession, _: AdminUser) -> JobsOut:
    """The outbound email queue: waiting, sent, failed, and the last ten rows."""
    pending = int(db.scalar(select(func.count()).select_from(EmailOutbox).where(EmailOutbox.sent_at.is_(None))) or 0)
    sent = int(db.scalar(select(func.count()).select_from(EmailOutbox).where(EmailOutbox.sent_at.isnot(None))) or 0)
    failed = int(db.scalar(select(func.count()).select_from(EmailOutbox).where(EmailOutbox.error.isnot(None))) or 0)
    rows = list(db.scalars(select(EmailOutbox).order_by(EmailOutbox.created_at.desc()).limit(10)))
    recent = [
        {
            "id": str(row.id),
            "to": row.to_address,
            "subject": row.subject,
            "sent_at": row.sent_at.isoformat() if row.sent_at else None,
            "error": row.error,
            "created_at": row.created_at.isoformat(),
        }
        for row in rows
    ]
    return JobsOut(email_pending=pending, email_sent=sent, email_failed=failed, recent=recent)


__all__ = ["router"]
