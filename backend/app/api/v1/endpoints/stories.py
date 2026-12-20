"""Stories: create, tray, view, delete, viewers."""

from __future__ import annotations

import uuid

from fastapi import APIRouter

from app.api.deps import CurrentUser, DbSession, OptionalUser
from app.schemas.common import Message
from app.schemas.stories import (
    StoryCreate,
    StoryOut,
    StoryTray,
    StoryTrayItem,
    StoryViewerOut,
    StoryViewers,
)
from app.services import profiles as profile_service
from app.services import stories as story_service

router = APIRouter(prefix="/stories", tags=["stories"])


@router.post("", response_model=StoryOut, status_code=201)
def create_story(payload: StoryCreate, db: DbSession, user: CurrentUser) -> StoryOut:
    story = story_service.create_story(
        db, user, media_id=payload.media_id, body=payload.body, background=payload.background
    )
    return story_service.story_out(db, story, user, seen=True, view_count=0)


@router.get("", response_model=StoryTray)
def tray(db: DbSession, user: CurrentUser) -> StoryTray:
    """The tray: the viewer's own stories, the people they follow, and the pages they follow."""
    items: list[StoryTrayItem] = []
    for group in story_service.tray(db, user):
        items.append(
            StoryTrayItem(
                author=profile_service.card_for(db, group.user, user) if group.user is not None else None,
                page=story_service.page_card(db, group.page) if group.page is not None else None,
                all_seen=group.all_seen,
                stories=[story_service.story_out(db, story, user) for story in group.stories],
            )
        )
    return StoryTray(items=items)


@router.get("/{story_id}", response_model=StoryOut)
def get_story(story_id: uuid.UUID, db: DbSession, viewer: OptionalUser) -> StoryOut:
    return story_service.story_out(db, story_service.get_story(db, story_id, viewer), viewer)


@router.post("/{story_id}/view", response_model=Message)
def mark_viewed(story_id: uuid.UUID, db: DbSession, user: CurrentUser) -> Message:
    story = story_service.get_story(db, story_id, user)
    story_service.mark_viewed(db, story, user)
    return Message(message="Story viewed")


@router.get("/{story_id}/viewers", response_model=StoryViewers)
def viewers(story_id: uuid.UUID, db: DbSession, user: CurrentUser) -> StoryViewers:
    from app.models import StoryView

    story = story_service.get_story(db, story_id, user)
    people, total = story_service.viewers(db, story, user)
    stamps = {
        row.viewer_id: row.created_at
        for row in db.query(StoryView).filter(StoryView.story_id == story.id).all()
    }
    return StoryViewers(
        total=total,
        items=[
            StoryViewerOut(user=profile_service.card_for(db, person, user), viewed_at=stamps[person.id])
            for person in people
            if person.id in stamps
        ],
    )


@router.delete("/{story_id}", response_model=Message)
def delete_story(story_id: uuid.UUID, db: DbSession, user: CurrentUser) -> Message:
    story = story_service.get_story(db, story_id, user)
    story_service.delete_story(db, story, user)
    return Message(message="Story deleted")


__all__ = ["router"]
