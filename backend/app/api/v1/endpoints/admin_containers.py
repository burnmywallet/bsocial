"""Pages and groups, as the owner sees them: what exists, who runs it, how big it is."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import func, or_, select

from app.api.deps import AdminUser, DbSession
from app.core.errors import NotFoundError
from app.models import ContainerMember, Content, ContentContainer, Group, Post, User
from app.models.pages import Page
from app.schemas.admin import AdminContainerPage, AdminContainerRow
from app.schemas.common import Message
from app.services import audit

router = APIRouter(prefix="/admin", tags=["admin"])


def _page_rows(db, pages: list[Page]) -> list[AdminContainerRow]:
    return _rows(db, pages, "page", {page.container_id for page in pages})


def _rows(db, records, kind: str, container_ids: set[uuid.UUID]) -> list[AdminContainerRow]:
    if not records:
        return []
    containers = {row.id: row for row in db.scalars(select(ContentContainer).where(ContentContainer.id.in_(container_ids)))}
    members = dict(
        db.execute(
            select(ContainerMember.container_id, func.count())
            .where(ContainerMember.container_id.in_(container_ids))
            .group_by(ContainerMember.container_id)
        ).all()
    )
    posts = dict(
        db.execute(
            select(Content.container_id, func.count())
            .select_from(Post)
            .join(Content, Post.content_id == Content.id)
            .where(Content.container_id.in_(container_ids), Content.deleted_at.is_(None))
            .group_by(Content.container_id)
        ).all()
    )
    owner_ids = {row.owner_id for row in containers.values()}
    owners = {row.id: row.username for row in db.scalars(select(User).where(User.id.in_(owner_ids)))} if owner_ids else {}
    return [
        AdminContainerRow(
            id=record.id,
            container_id=record.container_id,
            kind=kind,
            name=record.name,
            slug=record.slug,
            owner_username=owners.get(containers[record.container_id].owner_id, ""),
            members=int(members.get(record.container_id, 0)),
            posts=int(posts.get(record.container_id, 0)),
            removed=record.deleted_at is not None,
            created_at=record.created_at,
        )
        for record in records
    ]


@router.get("/containers", response_model=AdminContainerPage)
def list_containers(
    db: DbSession,
    _: AdminUser,
    kind: Annotated[str, Query(pattern="^(page|group|all)$")] = "all",
    state: Annotated[str, Query(pattern="^(live|removed|all)$")] = "live",
    q: Annotated[str | None, Query(max_length=120)] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> AdminContainerPage:
    needle = f"%{q.strip().lower()}%" if q and q.strip() else None
    rows: list[AdminContainerRow] = []
    total = 0

    def filtered(model):
        stmt = select(model)
        if state == "live":
            stmt = stmt.where(model.deleted_at.is_(None))
        elif state == "removed":
            stmt = stmt.where(model.deleted_at.isnot(None))
        if needle:
            stmt = stmt.where(or_(func.lower(model.name).like(needle), func.lower(model.slug).like(needle)))
        return stmt

    if kind in ("page", "all"):
        stmt = filtered(Page)
        total += int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
        rows += _page_rows(db, list(db.scalars(stmt.order_by(Page.created_at.desc()).limit(limit + offset))))

    if kind in ("group", "all"):
        stmt = filtered(Group)
        total += int(db.scalar(select(func.count()).select_from(stmt.subquery())) or 0)
        rows += _rows(db, list(db.scalars(stmt.order_by(Group.created_at.desc()).limit(limit + offset))), "group",
                      {group.container_id for group in db.scalars(stmt.limit(limit + offset))})

    merged = sorted(rows, key=lambda row: row.created_at, reverse=True)[offset : offset + limit]
    return AdminContainerPage(
        items=merged, total=total, limit=limit, offset=offset, has_more=offset + len(merged) < total
    )


@router.post("/containers/{kind}/{container_id}/remove", response_model=Message)
def remove_container(kind: str, container_id: uuid.UUID, db: DbSession, admin: AdminUser) -> Message:
    """Take a page or a group out of the product, keeping the row and who did it."""
    model = {"page": Page, "group": Group}.get(kind)
    if model is None:
        raise NotFoundError("Unknown container kind")
    row = db.scalar(select(model).where(model.container_id == container_id))
    if row is None:
        raise NotFoundError("That container does not exist")
    if row.deleted_at is None:
        row.deleted_at = datetime.now().astimezone()
    container = db.get(ContentContainer, container_id)
    if container is not None:
        container.is_active = False
    audit.record(db, action=f"admin.{kind}.removed", actor_id=admin.id, target_type=kind, target_id=row.id)
    db.commit()
    return Message(message="Removed")
