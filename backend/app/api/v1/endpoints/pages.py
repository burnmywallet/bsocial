"""Pages: create, discover, follow, run the team, post as the page, and read numbers."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, status

from app.api.deps import CurrentUser, DbSession, OptionalUser
from app.models import User
from app.models.enums import PageCategory
from app.schemas.common import Message
from app.schemas.content import FeedPage, PostCreate
from app.schemas.pages import (
    PageAnalytics,
    PageCreate,
    PageMemberOut,
    PageMemberPage,
    PageOut,
    PageRoleUpdate,
    PageUpdate,
)
from app.schemas.reels import ReelCreate, ReelOut
from app.schemas.stories import StoryCreate, StoryOut
from app.services import content as content_service
from app.services import pages as page_service
from app.services import profiles as profile_service
from app.services import reels as reel_service
from app.services import stories as story_service

router = APIRouter(prefix="/pages", tags=["pages"])


def _out(db, page, viewer) -> PageOut:
    return page_service.serialize(db, viewer, [page])[0]


@router.post("", response_model=PageOut, status_code=status.HTTP_201_CREATED)
def create_page(payload: PageCreate, db: DbSession, user: CurrentUser) -> PageOut:
    page = page_service.create_page(
        db,
        user,
        name=payload.name,
        slug=payload.slug,
        category=payload.category,
        about=payload.about,
        website=payload.website,
        location=payload.location,
        accent=payload.accent,
    )
    return _out(db, page, user)


@router.get("")
def list_pages(
    db: DbSession,
    viewer: OptionalUser,
    q: str | None = None,
    category: PageCategory | None = None,
    limit: Annotated[int, Query(ge=1, le=30)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict:
    rows, total = page_service.discover(db, viewer, q=q, category=category, limit=limit, offset=offset)
    return {
        "items": page_service.serialize(db, viewer, rows),
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@router.get("/by-slug/{slug}", response_model=PageOut)
def page_by_slug(slug: str, db: DbSession, viewer: OptionalUser) -> PageOut:
    return _out(db, page_service.by_slug(db, slug), viewer)


@router.get("/{page_id}", response_model=PageOut)
def get_page(page_id: uuid.UUID, db: DbSession, viewer: OptionalUser) -> PageOut:
    return _out(db, page_service.get_page(db, page_id, viewer), viewer)


@router.patch("/{page_id}", response_model=PageOut)
def update_page(page_id: uuid.UUID, payload: PageUpdate, db: DbSession, user: CurrentUser) -> PageOut:
    page = page_service.get_page(db, page_id, user)
    page_service.update_page(db, user, page, payload.model_dump(exclude_unset=True))
    return _out(db, page, user)


@router.delete("/{page_id}", response_model=Message)
def delete_page(page_id: uuid.UUID, db: DbSession, user: CurrentUser) -> Message:
    page_service.delete_page(db, user, page_service.get_page(db, page_id, user))
    return Message(message="Page deleted")


@router.post("/{page_id}/follow", response_model=PageOut)
def follow_page(page_id: uuid.UUID, db: DbSession, user: CurrentUser) -> PageOut:
    page = page_service.get_page(db, page_id, user)
    page_service.follow(db, page, user)
    return _out(db, page, user)


@router.delete("/{page_id}/follow", response_model=PageOut)
def unfollow_page(page_id: uuid.UUID, db: DbSession, user: CurrentUser) -> PageOut:
    page = page_service.get_page(db, page_id, user)
    page_service.unfollow(db, page, user)
    return _out(db, page, user)


@router.get("/{page_id}/followers")
def page_followers(
    page_id: uuid.UUID,
    db: DbSession,
    viewer: OptionalUser,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict:
    page = page_service.get_page(db, page_id, viewer)
    people, total = page_service.followers(db, page, limit=limit, offset=offset)
    return {
        "items": [profile_service.card_for(db, person, viewer) for person in people],
        "total": total,
    }


@router.get("/{page_id}/team", response_model=PageMemberPage)
def page_team(page_id: uuid.UUID, db: DbSession, user: CurrentUser) -> PageMemberPage:
    page = page_service.get_page(db, page_id, user)
    team = page_service.members(db, page, user)
    return PageMemberPage(
        items=[
            PageMemberOut(user=profile_service.card_for(db, person, user), role=role)
            for person, role in team
        ],
        total=len(team),
    )


@router.patch("/{page_id}/team/{member_id}", response_model=PageMemberOut)
def set_page_role(
    page_id: uuid.UUID, member_id: uuid.UUID, payload: PageRoleUpdate, db: DbSession, user: CurrentUser
) -> PageMemberOut:
    page = page_service.get_page(db, page_id, user)
    membership = page_service.set_role(db, page, user, member_id, payload.role)
    person = db.get(User, member_id)
    return PageMemberOut(user=profile_service.card_for(db, person, user), role=membership.role)


@router.delete("/{page_id}/team/{member_id}", response_model=Message)
def remove_page_member(page_id: uuid.UUID, member_id: uuid.UUID, db: DbSession, user: CurrentUser) -> Message:
    page = page_service.get_page(db, page_id, user)
    page_service.remove_member(db, page, user, member_id)
    return Message(message="Removed from the page")


@router.get("/{page_id}/posts", response_model=FeedPage)
def page_posts(page_id: uuid.UUID, db: DbSession, viewer: OptionalUser) -> FeedPage:
    page = page_service.get_page(db, page_id, viewer)
    posts = page_service.page_posts(db, page, viewer)
    return FeedPage(items=content_service.serialize_posts(db, viewer, posts), next_cursor=None, scope="page")


@router.post("/{page_id}/posts", response_model=FeedPage, status_code=status.HTTP_201_CREATED)
def create_page_post(page_id: uuid.UUID, payload: PostCreate, db: DbSession, user: CurrentUser) -> FeedPage:
    page = page_service.get_page(db, page_id, user)
    post = page_service.create_page_post(db, user, page, payload)
    return FeedPage(items=content_service.serialize_posts(db, user, [post]), next_cursor=None, scope="page")


@router.get("/{page_id}/reels")
def page_reels(
    page_id: uuid.UUID,
    db: DbSession,
    viewer: OptionalUser,
    limit: Annotated[int, Query(ge=1, le=30)] = 20,
) -> dict:
    page = page_service.get_page(db, page_id, viewer)
    reels = reel_service.page_reels(db, page, viewer, limit=limit)
    return {"items": reel_service.serialize(db, viewer, reels), "total": len(reels)}


@router.post("/{page_id}/reels", response_model=ReelOut, status_code=status.HTTP_201_CREATED)
def create_page_reel(page_id: uuid.UUID, payload: ReelCreate, db: DbSession, user: CurrentUser) -> ReelOut:
    """Publish a reel as the page. The page's team only, and public like the page."""
    page = page_service.get_page(db, page_id, user)
    reel = reel_service.create_reel(
        db,
        user,
        media_id=payload.media_id,
        caption=payload.caption,
        visibility=payload.visibility,
        page=page,
    )
    return reel_service.serialize(db, user, [reel])[0]


@router.get("/{page_id}/stories")
def page_stories(page_id: uuid.UUID, db: DbSession, viewer: OptionalUser) -> dict:
    page = page_service.get_page(db, page_id, viewer)
    stories = story_service.page_stories(db, page, viewer)
    return {"items": story_service.serialize(db, viewer, stories), "total": len(stories)}


@router.post("/{page_id}/stories", response_model=StoryOut, status_code=status.HTTP_201_CREATED)
def create_page_story(page_id: uuid.UUID, payload: StoryCreate, db: DbSession, user: CurrentUser) -> StoryOut:
    """Publish a story as the page. It expires after 24 hours like any other story."""
    page = page_service.get_page(db, page_id, user)
    story = story_service.create_story(
        db, user, media_id=payload.media_id, body=payload.body, background=payload.background, page=page
    )
    return story_service.story_out(db, story, user, seen=True, view_count=0)


@router.get("/{page_id}/analytics", response_model=PageAnalytics)
def page_analytics(page_id: uuid.UUID, db: DbSession, user: CurrentUser) -> PageAnalytics:
    page = page_service.get_page(db, page_id, user)
    return PageAnalytics(**page_service.analytics(db, page, user))


__all__ = ["router"]
