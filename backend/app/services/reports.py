"""Reports: file one, read your own, and run the queue as staff.

The reporter's words are kept, and so is a short excerpt of what they saw, because the
author may edit or delete it before anyone looks. That excerpt is the only copy of the
target a moderator sees when the target itself is not visible to them: the queue must not
become a way to read a private profile, a private group's post or a deleted comment.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.errors import ConflictError, ForbiddenError, NotFoundError, ValidationError
from app.models import (
    AuditLog,
    Comment,
    Group,
    ModerationAction,
    Page,
    Post,
    Reel,
    Report,
    Story,
    User,
)
from app.models.enums import (
    ModerationActionKind,
    NotificationType,
    ReportReason,
    ReportStatus,
    ReportTarget,
    UserStatus,
)
from app.services import audit, permissions
from app.services import profiles as profile_service

MAX_DETAILS = 2000
MAX_EXCERPT = 400
MAX_PAGE = 50
SUSPENSION = 7  # days, when a moderator suspends an account from the queue


def now() -> datetime:
    return datetime.now(timezone.utc)


def _excerpt(text: str | None) -> str | None:
    if not text:
        return None
    cleaned = " ".join(text.split())
    return cleaned[:MAX_EXCERPT] or None


def _target_row(db: Session, target_type: ReportTarget, target_id: uuid.UUID):
    match target_type:
        case ReportTarget.POST:
            return db.get(Post, target_id)
        case ReportTarget.COMMENT:
            return db.get(Comment, target_id)
        case ReportTarget.USER:
            return db.get(User, target_id)
        case ReportTarget.GROUP:
            return db.get(Group, target_id)
        case ReportTarget.PAGE:
            return db.get(Page, target_id)
        case ReportTarget.REEL:
            return db.get(Reel, target_id)
        case ReportTarget.STORY:
            return db.get(Story, target_id)
    return None


def _target_author(db: Session, target_type: ReportTarget, row) -> uuid.UUID | None:
    if target_type == ReportTarget.USER:
        return row.id
    if target_type in {ReportTarget.GROUP, ReportTarget.PAGE}:
        return row.container.owner_id if row.container is not None else None
    if target_type == ReportTarget.COMMENT:
        return row.author_id
    # posts, reels and stories keep their author on the shared content envelope
    content = getattr(row, "content", None)
    return content.author_id if content is not None else None


def _target_text(db: Session, target_type: ReportTarget, row) -> str | None:
    if target_type == ReportTarget.POST:
        return row.body
    if target_type == ReportTarget.COMMENT:
        return row.body
    if target_type == ReportTarget.REEL:
        return row.caption
    if target_type == ReportTarget.STORY:
        return row.body
    if target_type == ReportTarget.USER:
        return row.profile.display_name if row.profile is not None else row.username
    if target_type in {ReportTarget.GROUP, ReportTarget.PAGE}:
        return row.name
    return None


def _can_report(db: Session, viewer: User, target_type: ReportTarget, row) -> bool:
    """You may report what you can see, and never your own content."""
    if target_type == ReportTarget.USER:
        if row.id == viewer.id:
            return False
        from app.services import profiles as profile_service

        return profile_service.can_view_profile(db, row, viewer)
    if target_type == ReportTarget.GROUP:
        from app.services import groups as group_service

        return group_service.can_view_group(db, row, viewer)
    if target_type == ReportTarget.PAGE:
        return row.deleted_at is None
    if target_type == ReportTarget.POST:
        if row.content.author_id == viewer.id:
            return False
        return permissions.can_view_content(db, row.content, viewer)
    if target_type == ReportTarget.COMMENT:
        return permissions.can_view_content(db, row.content, viewer)
    if target_type in {ReportTarget.REEL, ReportTarget.STORY}:
        return permissions.can_view_content(db, row.content, viewer)
    return False


def file_report(
    db: Session,
    reporter: User,
    *,
    target_type: ReportTarget,
    target_id: uuid.UUID,
    reason: ReportReason,
    details: str | None,
) -> Report:
    if details and len(details) > MAX_DETAILS:
        raise ValidationError(f"Details must be {MAX_DETAILS} characters or fewer")
    row = _target_row(db, target_type, target_id)
    if row is None:
        raise NotFoundError("That content was not found")
    if not _can_report(db, reporter, target_type, row):
        # Same answer for "gone" and "not yours to see": a report is not a probe.
        raise NotFoundError("That content was not found")

    existing = db.scalar(
        select(Report).where(
            Report.reporter_id == reporter.id,
            Report.target_type == target_type,
            Report.target_id == target_id,
        )
    )
    if existing is not None:
        raise ConflictError("You already reported that")

    report = Report(
        reporter_id=reporter.id,
        target_type=target_type,
        target_id=target_id,
        reason=reason,
        details=(details or "").strip() or None,
        excerpt=_excerpt(_target_text(db, target_type, row)),
    )
    db.add(report)
    db.flush()
    audit.record(
        db,
        action="reports.created",
        actor_id=reporter.id,
        target_type=target_type.value,
        target_id=target_id,
        metadata={"reason": reason.value},
    )
    return report


def my_reports(db: Session, reporter: User, *, limit: int = 20, offset: int = 0) -> tuple[list[Report], int]:
    stmt = select(Report).where(Report.reporter_id == reporter.id).order_by(Report.created_at.desc())
    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    return list(db.scalars(stmt.limit(max(1, min(limit, MAX_PAGE))).offset(offset))), total


def is_staff(user: User) -> bool:
    return user.is_staff


def queue(
    db: Session,
    staff: User,
    *,
    status: ReportStatus | None = None,
    target_type: ReportTarget | None = None,
    limit: int = 20,
    offset: int = 0,
) -> tuple[list[Report], int]:
    if not is_staff(staff):
        raise ForbiddenError("Only staff can read the moderation queue")
    stmt = select(Report)
    if status is not None:
        stmt = stmt.where(Report.status == status)
    if target_type is not None:
        stmt = stmt.where(Report.target_type == target_type)
    stmt = stmt.order_by(Report.created_at.asc())
    total = int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
    return list(db.scalars(stmt.limit(max(1, min(limit, MAX_PAGE))).offset(offset))), total


def get_report(db: Session, staff: User, report_id: uuid.UUID) -> Report:
    if not is_staff(staff):
        raise ForbiddenError("Only staff can read reports")
    report = db.get(Report, report_id)
    if report is None:
        raise NotFoundError("Report not found")
    return report


def summary(db: Session, staff: User) -> dict:
    if not is_staff(staff):
        raise ForbiddenError("Only staff can read the moderation queue")
    rows = db.execute(select(Report.status, func.count()).group_by(Report.status)).all()
    counts = {status.value: 0 for status in ReportStatus}
    for status, count in rows:
        counts[status.value if hasattr(status, "value") else str(status)] = int(count)
    return {"by_status": counts, "open_total": counts[ReportStatus.OPEN.value]}


def start_review(db: Session, staff: User, report: Report) -> Report:
    if not is_staff(staff):
        raise ForbiddenError("Only staff can review reports")
    if report.status != ReportStatus.OPEN:
        raise ConflictError("That report is already being handled")
    report.status = ReportStatus.REVIEWING
    report.reviewed_by = staff.id
    db.flush()
    audit.record(db, action="reports.reviewing", actor_id=staff.id, target_type="report", target_id=report.id)
    return report


def resolve(
    db: Session,
    staff: User,
    report: Report,
    *,
    action: ModerationActionKind,
    note: str | None,
) -> Report:
    if not is_staff(staff):
        raise ForbiddenError("Only staff can resolve reports")
    if report.status in {ReportStatus.RESOLVED, ReportStatus.DISMISSED}:
        raise ConflictError("That report is already closed")
    if note and len(note) > MAX_DETAILS:
        raise ValidationError(f"A note must be {MAX_DETAILS} characters or fewer")

    target_removed = False
    suspended = False
    if action == ModerationActionKind.REMOVE_CONTENT:
        target_removed = _remove_target(db, report)
        if not target_removed:
            raise NotFoundError("That content is already gone")
    elif action == ModerationActionKind.SUSPEND_USER:
        suspended = _suspend_target(db, report, staff)
        if not suspended:
            raise NotFoundError("That account could not be suspended from here")
    elif action == ModerationActionKind.WARN:
        # A warning is words. Without them the person is told nothing, so a note is the
        # whole of the decision and the action is refused without one.
        if not (note or "").strip():
            raise ValidationError("A warning needs a message for the person")
        _warn_author(db, report, staff, note.strip())

    report.status = ReportStatus.RESOLVED if action != ModerationActionKind.NONE else ReportStatus.DISMISSED
    report.reviewed_by = staff.id
    report.reviewed_at = now()
    report.resolution_note = (note or "").strip() or None
    db.add(
        ModerationAction(
            moderator_id=staff.id,
            report_id=report.id,
            target_type=report.target_type,
            target_id=report.target_id,
            action=action,
            note=report.resolution_note,
        )
    )
    db.flush()
    audit.record(
        db,
        action="reports.resolved",
        actor_id=staff.id,
        target_type="report",
        target_id=report.id,
        metadata={"action": action.value},
    )
    return report


def _remove_target(db: Session, report: Report) -> bool:
    """Take the reported thing down, through the same soft-delete the app uses."""
    row = _target_row(db, report.target_type, report.target_id)
    if row is None:
        return False
    if report.target_type == ReportTarget.POST:
        if row.content.deleted_at is not None:
            return False
        row.content.deleted_at = now()
    elif report.target_type == ReportTarget.COMMENT:
        if row.deleted_at is not None:
            return False
        row.deleted_at = now()
    elif report.target_type == ReportTarget.REEL:
        if row.content.deleted_at is not None:
            return False
        row.content.deleted_at = now()
    elif report.target_type == ReportTarget.STORY:
        if row.content.deleted_at is not None:
            return False
        row.content.deleted_at = now()
    elif report.target_type == ReportTarget.GROUP:
        if row.deleted_at is not None:
            return False
        row.deleted_at = now()
        row.container.is_active = False
    elif report.target_type == ReportTarget.PAGE:
        if row.deleted_at is not None:
            return False
        row.deleted_at = now()
        row.container.is_active = False
    else:
        # Accounts are suspended, not deleted, and that is a different decision.
        return False
    db.flush()
    return True


def _warn_author(db: Session, report: Report, staff: User, message: str) -> None:
    """Tell the person what a moderator decided, and leave the words in their notifications."""
    from app.services import notifications as notification_service

    row = _target_row(db, report.target_type, report.target_id)
    if row is None:
        return
    author_id = _target_author(db, report.target_type, row)
    if author_id is None or author_id == staff.id:
        return
    notification_service.notify(
        db,
        recipient_id=author_id,
        kind=NotificationType.MODERATION,
        actor_id=staff.id,
        target_type=report.target_type,
        target_id=report.target_id,
        payload={"message": message, "report_id": str(report.id)},
    )


def _suspend_target(db: Session, report: Report, staff: User) -> bool:
    from datetime import timedelta

    author_id = None
    row = _target_row(db, report.target_type, report.target_id)
    if row is not None:
        author_id = _target_author(db, report.target_type, row)
    if author_id is None:
        return False
    user = db.get(User, author_id)
    if user is None or user.is_staff:
        return False
    user.status = UserStatus.SUSPENDED
    user.suspended_until = now() + timedelta(days=SUSPENSION)
    user.moderation_reason = "Suspended from the moderation queue"
    db.flush()
    audit.record(
        db,
        action="reports.user_suspended",
        actor_id=staff.id,
        target_type="user",
        target_id=user.id,
        metadata={"report_id": str(report.id)},
    )
    return True


def report_out(db: Session, staff: User, report: Report) -> dict:
    """One queue entry: the reporter's words, the excerpt, and the target as staff may see it."""
    reporter = db.get(User, report.reporter_id)
    target_state = "gone"
    target_text = None
    row = _target_row(db, report.target_type, report.target_id)
    if row is not None:
        if report.target_type == ReportTarget.USER:
            target_state = "visible"
            target_text = _target_text(db, report.target_type, row)
        elif report.target_type == ReportTarget.POST:
            if row.content.deleted_at is None and permissions.can_view_content(db, row.content, staff):
                target_state = "visible"
                target_text = row.body
            elif row.content.deleted_at is not None:
                target_state = "removed"
        elif report.target_type == ReportTarget.COMMENT:
            if row.deleted_at is None and permissions.can_view_content(db, row.content, staff):
                target_state = "visible"
                target_text = row.body
            elif row.deleted_at is not None:
                target_state = "removed"
        elif report.target_type in {ReportTarget.REEL, ReportTarget.STORY}:
            if row.content.deleted_at is None and permissions.can_view_content(db, row.content, staff):
                target_state = "visible"
                target_text = _target_text(db, report.target_type, row)
            elif row.content.deleted_at is not None:
                target_state = "removed"
        elif report.target_type == ReportTarget.GROUP:
            from app.services import groups as group_service

            if row.deleted_at is not None:
                target_state = "removed"
            elif group_service.can_view_group(db, row, staff):
                target_state = "visible"
                target_text = row.name
        elif report.target_type == ReportTarget.PAGE:
            if row.deleted_at is not None:
                target_state = "removed"
            else:
                target_state = "visible"
                target_text = row.name

    return {
        "id": report.id,
        "target_type": report.target_type,
        "target_id": report.target_id,
        "reason": report.reason,
        "details": report.details,
        "excerpt": report.excerpt,
        "status": report.status,
        "created_at": report.created_at,
        "reviewed_at": report.reviewed_at,
        "resolution_note": report.resolution_note,
        "reporter": profile_service.card_for(db, reporter, staff) if reporter is not None else None,
        "target_state": target_state,
        "target_text": target_text,
    }


def case_file(db: Session, staff: User, report: Report) -> dict:
    """Everything a printed case file shows: the report, both people, and the trail behind it.

    It is the same material the queue shows, plus the decisions already taken on the author's
    account, so a printed sheet can stand on its own outside the app. It carries no email
    address and no private profile field: staff read this file, they do not need the person's
    contact details to judge a report.
    """
    if not is_staff(staff):
        raise ForbiddenError("Only staff can open a case file")

    reporter = db.get(User, report.reporter_id)
    target = report_out(db, staff, report)

    author_id = None
    row = _target_row(db, report.target_type, report.target_id)
    if row is not None:
        author_id = _target_author(db, report.target_type, row)
    author = db.get(User, author_id) if author_id is not None else None

    history: list[dict] = []
    if author is not None:
        # What was already decided on this account. The audit trail is the one place that
        # keeps those decisions after the report rows move on, and it is where a suspension
        # or a reinstatement is written down.
        rows = db.scalars(
            select(AuditLog)
            .where(
                AuditLog.target_type == "user",
                AuditLog.target_id == str(author.id),
                # Decisions about the account, not everything that ever happened to it:
                # a signup or a password change says nothing about how they behaved.
                or_(
                    AuditLog.action.like("admin.user_%"),
                    AuditLog.action.like("reports.user_%"),
                ),
            )
            .order_by(AuditLog.created_at.desc())
            .limit(10)
        ).all()
        history = [_account_decision_out(db, row) for row in rows]

    decisions = db.scalars(
        select(ModerationAction)
        .where(ModerationAction.report_id == report.id)
        .order_by(ModerationAction.created_at.asc())
    ).all()

    timeline = [{"step": "filed", "at": report.created_at, "by": _handle(reporter)}]
    if report.reviewed_at is not None:
        reviewer = db.get(User, report.reviewed_by) if report.reviewed_by else None
        timeline.append({"step": "decided", "at": report.reviewed_at, "by": _handle(reviewer)})

    return {
        "reference": f"BS-{report.id.hex[:8].upper()}",
        "generated_at": now(),
        "report": {
            "id": report.id,
            "reason": report.reason,
            "details": report.details,
            "excerpt": report.excerpt,
            "status": report.status,
            "created_at": report.created_at,
            "reviewed_at": report.reviewed_at,
            "resolution_note": report.resolution_note,
        },
        "target": {
            "type": report.target_type,
            "id": report.target_id,
            "state": target["target_state"],
            "text": target["target_text"],
        },
        "reporter": _person_out(reporter),
        "author": _person_out(author),
        "decisions": [_decision_out(db, row) for row in decisions],
        "history": history,
        "timeline": timeline,
    }


def _handle(user: User | None) -> str | None:
    return user.username if user is not None else None


def _person_out(user: User | None) -> dict | None:
    if user is None:
        return None
    return {
        "username": user.username,
        "display_name": user.profile.display_name if user.profile is not None else user.username,
        "status": user.status,
        "created_at": user.created_at,
        "suspended_until": user.suspended_until,
    }


def _account_decision_out(db: Session, row: AuditLog) -> dict:
    moderator = db.get(User, row.actor_id) if row.actor_id else None
    reason = (row.metadata_json or {}).get("reason") if row.metadata_json else None
    return {
        "action": row.action,
        "note": reason,
        "at": row.created_at,
        "moderator": _handle(moderator),
    }


def _decision_out(db: Session, row: ModerationAction) -> dict:
    moderator = db.get(User, row.moderator_id) if row.moderator_id else None
    return {
        "action": row.action,
        "note": row.note,
        "at": row.created_at,
        "moderator": _handle(moderator),
    }


__all__ = [
    "case_file",
    "file_report",
    "get_report",
    "is_staff",
    "my_reports",
    "queue",
    "report_out",
    "resolve",
    "start_review",
    "summary",
]
