"""Story schemas."""

from __future__ import annotations

import uuid
from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.content import PostSource
from app.schemas.user import MediaOut, UserCard


class StoryCreate(BaseModel):
    body: str | None = Field(default=None, max_length=500)
    background: str | None = Field(default=None, max_length=40)
    media_id: uuid.UUID | None = None


class StoryOut(BaseModel):
    id: uuid.UUID
    body: str | None
    background: str | None
    media: MediaOut | None
    created_at: datetime
    expires_at: datetime
    seen: bool
    view_count: int
    is_mine: bool
    # The page a story was published for, when there is one. Attribution only: it never
    # changes who may read the story.
    source: PostSource | None = None
    # Whether this viewer may remove it: the person who published it, the page's team, or
    # a moderator. The server decides, and the interface follows.
    can_delete: bool = False


class PageStoryCard(BaseModel):
    """A page as a tray tile: enough to draw the ring and open its stories."""

    id: uuid.UUID
    slug: str
    name: str
    accent: str
    avatar: MediaOut | None = None


class StoryTrayItem(BaseModel):
    author: UserCard | None = None
    page: PageStoryCard | None = None
    stories: list[StoryOut]
    all_seen: bool


class StoryTray(BaseModel):
    items: list[StoryTrayItem]


class StoryViewerOut(BaseModel):
    user: UserCard
    viewed_at: datetime


class StoryViewers(BaseModel):
    total: int
    items: list[StoryViewerOut]
