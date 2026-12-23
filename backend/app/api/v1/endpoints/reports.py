"""Reports from anyone, and the moderation queue for staff."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status

from app.api.deps import CurrentUser, DbSession, StaffUser
from app.api.deps_sensitive import SensitiveStaffUser
from app.core.config import settings
from app.core.rate_limit import enforce
from app.models.enums import ReportStatus, ReportTarget
from app.schemas.reports import (
    ModerationSummary,
    ReportCreate,
    ReportOut,
    ReportPage,
    ResolveReport,
)
from app.services import reports as report_service

router = APIRouter(tags=["reports"])


@router.post("/reports", response_model=ReportOut, status_code=status.HTTP_201_CREATED)
def file_report(payload: ReportCreate, db: DbSession, user: CurrentUser) -> ReportOut:
    # A report queue is a shared resource; one account cannot fill it.
    enforce(f"reports:{user.id}", limit=settings.rate_limit_reports_per_hour, window_seconds=3600)
    report = report_service.file_report(
        db,
        user,
        target_type=payload.target_type,
        target_id=payload.target_id,
        reason=payload.reason,
        details=payload.details,
    )
    return ReportOut(**report_service.report_out(db, user, report))


@router.get("/reports/mine", response_model=ReportPage)
def my_reports(
    db: DbSession,
    user: CurrentUser,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ReportPage:
    rows, total = report_service.my_reports(db, user, limit=limit, offset=offset)
    return ReportPage(
        items=[ReportOut(**report_service.report_out(db, user, row)) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/moderation/reports", response_model=ReportPage)
def moderation_queue(
    db: DbSession,
    staff: StaffUser,
    status_filter: Annotated[ReportStatus | None, Query(alias="status")] = None,
    target_type: ReportTarget | None = None,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> ReportPage:
    rows, total = report_service.queue(
        db, staff, status=status_filter, target_type=target_type, limit=limit, offset=offset
    )
    return ReportPage(
        items=[ReportOut(**report_service.report_out(db, staff, row)) for row in rows],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/moderation/reports/summary", response_model=ModerationSummary)
def moderation_summary(db: DbSession, staff: StaffUser) -> ModerationSummary:
    return ModerationSummary(**report_service.summary(db, staff))


@router.get("/moderation/reports/{report_id}/case-file")
def case_file(report_id: uuid.UUID, db: DbSession, staff: StaffUser) -> dict:
    """One report as a printed sheet: what was reported, by whom, against whom, and the trail."""
    report = report_service.get_report(db, staff, report_id)
    return report_service.case_file(db, staff, report)


@router.post("/moderation/reports/{report_id}/review", response_model=ReportOut)
def start_review(report_id: uuid.UUID, db: DbSession, staff: StaffUser) -> ReportOut:
    report = report_service.start_review(db, staff, report_service.get_report(db, staff, report_id))
    return ReportOut(**report_service.report_out(db, staff, report))


@router.post("/moderation/reports/{report_id}/resolve", response_model=ReportOut)
def resolve_report(
    report_id: uuid.UUID, payload: ResolveReport, db: DbSession, staff: SensitiveStaffUser
) -> ReportOut:
    report = report_service.get_report(db, staff, report_id)
    resolved = report_service.resolve(db, staff, report, action=payload.action, note=payload.note)
    return ReportOut(**report_service.report_out(db, staff, resolved))


__all__ = ["router"]
