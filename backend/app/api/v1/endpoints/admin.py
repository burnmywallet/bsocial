"""Administration: user management, platform statistics and the audit trail."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import func, or_, select

from app.api.deps import AdminUser, DbSession, PaginationParams
from app.api.deps_sensitive import SensitiveAdminUser
from app.core.errors import NotFoundError, ValidationError
from app.models import AuditLog, Comment, Content, LoginEvent, MediaFile, ModerationAction, Post, Reaction, Report, User
from app.models import Session as UserSession
from app.models.enums import UserStatus
from app.schemas.admin import (
    AdminLoginRow,
    AdminStats,
    AdminUserDetail,
    AdminUserOut,
    AuditLogOut,
    BanRequest,
    ModerationActionOut,
    SuspendRequest,
)
from app.schemas.common import Page
from app.services import audit

router = APIRouter(prefix="/admin", tags=["admin"])


def _admin_user_out(user: User) -> AdminUserOut:
    return AdminUserOut(
        id=user.id,
        username=user.username,
        email=user.email,
        display_name=user.profile.display_name,
        role=user.role,
        status=user.status,
        email_verified=user.email_verified,
        created_at=user.created_at,
        last_login_at=user.last_login_at,
        suspended_until=user.suspended_until,
        moderation_reason=user.moderation_reason,
    )


@router.get("/users", response_model=Page[AdminUserOut])
def list_users(
    db: DbSession,
    _: AdminUser,
    page: PaginationParams,
    q: Annotated[str | None, Query(max_length=80)] = None,
    status_filter: Annotated[str | None, Query(alias="status", max_length=20)] = None,
) -> Page[AdminUserOut]:
    stmt = select(User)
    if q:
        needle = f"%{q.strip().lower()}%"
        stmt = stmt.where(or_(func.lower(User.username).like(needle), func.lower(User.email).like(needle)))
    if status_filter:
        stmt = stmt.where(User.status == UserStatus(status_filter))
    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    users = list(db.scalars(stmt.order_by(User.created_at.desc()).limit(page.limit).offset(page.offset)))
    items = [_admin_user_out(user) for user in users]
    return Page(items=items, total=total, limit=page.limit, offset=page.offset,
                has_more=page.offset + len(items) < total)


def _target(db: DbSession, user_id: uuid.UUID) -> User:
    user = db.get(User, user_id)
    if user is None:
        raise NotFoundError("Account not found")
    return user


@router.get("/users/{user_id}", response_model=AdminUserDetail)
def user_detail(user_id: uuid.UUID, db: DbSession, _: AdminUser) -> AdminUserDetail:
    """Everything the console shows about one account, counted where it lives."""
    user = _target(db, user_id)

    def count(stmt) -> int:
        return int(db.scalar(stmt) or 0)

    posts = count(
        select(func.count())
        .select_from(Post)
        .join(Content, Post.content_id == Content.id)
        .where(Content.author_id == user.id, Content.deleted_at.is_(None))
    )
    comments = count(
        select(func.count())
        .select_from(Comment)
        .join(Content, Comment.content_id == Content.id)
        .where(Comment.author_id == user.id, Comment.deleted_at.is_(None), Content.deleted_at.is_(None))
    )
    reports_against = count(
        select(func.count())
        .select_from(Report)
        .where(Report.target_type == "user", Report.target_id == user.id)
    )
    reports_filed = count(select(func.count()).select_from(Report).where(Report.reporter_id == user.id))
    reactions_given = count(select(func.count()).select_from(Reaction).where(Reaction.user_id == user.id))
    active_sessions = count(
        select(func.count())
        .select_from(UserSession)
        .where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None))
    )

    logins = list(
        db.scalars(
            select(LoginEvent).where(LoginEvent.user_id == user.id).order_by(LoginEvent.created_at.desc()).limit(10)
        ).all()
    )
    actions = list(
        db.scalars(
            select(ModerationAction)
            .where(ModerationAction.target_type == "user", ModerationAction.target_id == user.id)
            .order_by(ModerationAction.created_at.desc())
            .limit(10)
        ).all()
    )

    return AdminUserDetail(
        **_admin_user_out(user).model_dump(),
        has_password=user.has_password,
        posts=posts,
        comments=comments,
        reports_against=reports_against,
        reports_filed=reports_filed,
        reactions_given=reactions_given,
        active_sessions=active_sessions,
        recent_logins=[
            AdminLoginRow(
                success=row.success,
                method=row.method,
                ip_address=row.ip_address,
                failure_reason=row.failure_reason,
                created_at=row.created_at,
            )
            for row in logins
        ],
        recent_actions=[
            ModerationActionOut(
                id=row.id,
                moderator_id=row.moderator_id,
                moderator_username=(db.get(User, row.moderator_id).username if row.moderator_id else None),
                report_id=row.report_id,
                target_type=row.target_type,
                target_id=row.target_id,
                action=row.action,
                note=row.note,
                created_at=row.created_at,
            )
            for row in actions
        ],
    )

@router.post("/users/{user_id}/suspend", response_model=AdminUserOut)
def suspend_user(
    user_id: uuid.UUID, payload: SuspendRequest, db: DbSession, admin: SensitiveAdminUser
) -> AdminUserOut:
    user = _target(db, user_id)
    if user.id == admin.id:
        raise ValidationError("You cannot suspend your own account")
    user.status = UserStatus.SUSPENDED
    user.suspended_until = datetime.now(timezone.utc) + timedelta(days=payload.days) if payload.days else None
    user.moderation_reason = payload.reason
    audit.record(db, action="admin.user_suspended", actor_id=admin.id, target_type="user", target_id=user.id,
                 metadata={"reason": payload.reason, "days": payload.days})
    db.commit()
    db.refresh(user)
    return _admin_user_out(user)


@router.post("/users/{user_id}/ban", response_model=AdminUserOut)
def ban_user(
    user_id: uuid.UUID, payload: BanRequest, db: DbSession, admin: SensitiveAdminUser
) -> AdminUserOut:
    user = _target(db, user_id)
    if user.id == admin.id:
        raise ValidationError("You cannot ban your own account")
    user.status = UserStatus.BANNED
    user.moderation_reason = payload.reason
    audit.record(db, action="admin.user_banned", actor_id=admin.id, target_type="user", target_id=user.id,
                 metadata={"reason": payload.reason})
    db.commit()
    db.refresh(user)
    return _admin_user_out(user)


@router.post("/users/{user_id}/reinstate", response_model=AdminUserOut)
def reinstate_user(user_id: uuid.UUID, db: DbSession, admin: AdminUser) -> AdminUserOut:
    user = _target(db, user_id)
    user.status = UserStatus.ACTIVE
    user.suspended_until = None
    user.moderation_reason = None
    audit.record(db, action="admin.user_reinstated", actor_id=admin.id, target_type="user", target_id=user.id)
    db.commit()
    db.refresh(user)
    return _admin_user_out(user)


@router.get("/stats", response_model=AdminStats)
def stats(db: DbSession, _: AdminUser) -> AdminStats:
    now = datetime.now(timezone.utc)
    total = int(db.scalar(select(func.count()).select_from(User).where(User.status != UserStatus.DELETED)) or 0)
    active_30d = int(
        db.scalar(
            select(func.count(func.distinct(LoginEvent.user_id))).where(
                LoginEvent.success.is_(True), LoginEvent.created_at >= now - timedelta(days=30)
            )
        )
        or 0
    )
    new_7d = int(db.scalar(select(func.count()).select_from(User).where(User.created_at >= now - timedelta(days=7))) or 0)
    verified = int(db.scalar(select(func.count()).select_from(User).where(User.email_verified_at.isnot(None))) or 0)
    suspended = int(db.scalar(select(func.count()).select_from(User).where(User.status == UserStatus.SUSPENDED)) or 0)
    storage_bytes = int(db.scalar(select(func.coalesce(func.sum(MediaFile.byte_size), 0))) or 0)
    return AdminStats(
        total_users=total,
        active_users_30d=active_30d,
        new_users_7d=new_7d,
        verified_users=verified,
        suspended_users=suspended,
        pending_reports=0,
        media_storage_bytes=storage_bytes,
    )


@router.get("/audit-logs", response_model=Page[AuditLogOut])
def audit_logs(db: DbSession, _: AdminUser, page: PaginationParams) -> Page[AuditLogOut]:
    total = int(db.scalar(select(func.count()).select_from(AuditLog)) or 0)
    rows = list(db.scalars(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(page.limit).offset(page.offset)))
    items = [
        AuditLogOut(
            id=row.id,
            actor_id=row.actor_id,
            action=row.action,
            target_type=row.target_type,
            target_id=row.target_id,
            metadata=row.metadata_json,
            ip_address=row.ip_address,
            created_at=row.created_at,
        )
        for row in rows
    ]
    return Page(items=items, total=total, limit=page.limit, offset=page.offset,
                has_more=page.offset + len(items) < total)
