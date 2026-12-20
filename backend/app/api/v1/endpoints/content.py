"""Posts, feed, reactions and comments."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from app.api.deps import CurrentUser, DbSession, OptionalUser
from app.core.errors import NotFoundError
from app.models import Post
from app.schemas.common import Message
from app.schemas.content import (
    CommentCreate,
    CommentOut,
    CommentPage,
    CommentUpdate,
    FeedPage,
    PostCreate,
    PostOut,
    PostUpdate,
    ReactionRequest,
    ReactionSummary,
)
from app.services import auth as auth_service
from app.services import content as content_service
from app.services import permissions
from app.services import reposts as repost_service

router = APIRouter(tags=["content"])


# ----------------------------------------------------------------------------- feed
@router.get("/feed", response_model=FeedPage)
def feed(
    db: DbSession,
    viewer: CurrentUser,
    scope: Annotated[str, Query(pattern="^(following|discover)$")] = "following",
    limit: Annotated[int, Query(ge=1, le=content_service.MAX_PAGE)] = 20,
    cursor: Annotated[str | None, Query(max_length=200)] = None,
) -> FeedPage:
    posts, next_cursor = content_service.feed(db, viewer, scope=scope, limit=limit, cursor=cursor)
    return FeedPage(
        items=content_service.serialize_posts(db, viewer, posts), next_cursor=next_cursor, scope=scope
    )


@router.get("/feed/saved", response_model=FeedPage)
def saved(db: DbSession, viewer: CurrentUser, limit: Annotated[int, Query(ge=1, le=50)] = 20) -> FeedPage:
    posts = content_service.saved_posts(db, viewer, limit=limit)
    return FeedPage(items=content_service.serialize_posts(db, viewer, posts), next_cursor=None, scope="saved")


# ---------------------------------------------------------------------------- posts
@router.post("/posts", response_model=PostOut, status_code=status.HTTP_201_CREATED)
def create_post(payload: PostCreate, db: DbSession, user: CurrentUser) -> PostOut:
    post = content_service.create_post(db, user, payload)
    return content_service.serialize_posts(db, user, [post])[0]


@router.get("/posts/{post_id}", response_model=PostOut)
def get_post(post_id: uuid.UUID, db: DbSession, viewer: OptionalUser) -> PostOut:
    post = content_service.get_post(db, post_id, viewer)
    return content_service.serialize_posts(db, viewer, [post])[0]


@router.patch("/posts/{post_id}", response_model=PostOut)
def update_post(post_id: uuid.UUID, payload: PostUpdate, db: DbSession, user: CurrentUser) -> PostOut:
    post = content_service.get_post(db, post_id, user)
    content_service.update_post(db, user, post, payload)
    return content_service.serialize_posts(db, user, [post])[0]


@router.delete("/posts/{post_id}", response_model=Message)
def delete_post(post_id: uuid.UUID, db: DbSession, user: CurrentUser) -> Message:
    post = content_service.get_post(db, post_id, user)
    content_service.delete_post(db, user, post)
    return Message(message="Post deleted")


@router.get("/users/{username}/posts", response_model=FeedPage)
def user_posts(
    username: str,
    db: DbSession,
    viewer: OptionalUser,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> FeedPage:
    author = auth_service.get_user_by_username(db, username)
    if author is None:
        raise NotFoundError("Account not found")
    # One list, not two: what they wrote and what they carried, in the order each arrived.
    return FeedPage(items=content_service.profile_timeline(db, author, viewer, limit=limit), next_cursor=None, scope="author")


# ------------------------------------------------------------------------ reactions
@router.put("/posts/{post_id}/reaction", response_model=ReactionSummary)
def react_to_post(
    post_id: uuid.UUID, payload: ReactionRequest, db: DbSession, user: CurrentUser
) -> ReactionSummary:
    post = content_service.get_post(db, post_id, user)
    content_service.set_reaction(
        db, user, target_type="content", target_id=post.content_id, kind=payload.kind, content=post.content
    )
    db.flush()
    return content_service.reaction_summary(db, user, target_type="content", target_id=post.content_id)


@router.delete("/posts/{post_id}/reaction", response_model=ReactionSummary)
def unreact_to_post(post_id: uuid.UUID, db: DbSession, user: CurrentUser) -> ReactionSummary:
    post = content_service.get_post(db, post_id, user)
    content_service.remove_reaction(db, user, target_type="content", target_id=post.content_id)
    return content_service.reaction_summary(db, user, target_type="content", target_id=post.content_id)


# ------------------------------------------------------------------------- comments
@router.post("/posts/{post_id}/repost", response_model=PostOut, status_code=status.HTTP_201_CREATED)
def repost(post_id: uuid.UUID, db: DbSession, user: CurrentUser) -> PostOut:
    """Put this post on my profile. Reposting twice is the same as reposting once."""
    post = content_service.get_post(db, post_id, user)
    permissions.require(db, user, permissions.Capability.VIEW, content=post.content)
    repost_service.add(db, user, post)
    return content_service.serialize_posts(db, user, [post])[0]


@router.delete("/posts/{post_id}/repost", response_model=PostOut)
def unrepost(post_id: uuid.UUID, db: DbSession, user: CurrentUser) -> PostOut:
    """Take the post off my profile. The original is untouched.

    A deleted original can still be taken off: the card that says "this was removed" is
    mine to clear, and needing to see content that no longer exists to remove it would
    leave the tombstone on the profile for good.
    """
    post = db.get(Post, post_id)
    if post is None:
        raise NotFoundError("Post not found")
    repost_service.remove(db, user, post)
    return content_service.serialize_posts(db, user, [post])[0]


@router.get("/posts/{post_id}/comments", response_model=CommentPage)
def list_comments(
    post_id: uuid.UUID,
    db: DbSession,
    viewer: OptionalUser,
    limit: Annotated[int, Query(ge=1, le=content_service.MAX_PAGE)] = 20,
    cursor: Annotated[str | None, Query(max_length=200)] = None,
) -> CommentPage:
    post = content_service.get_post(db, post_id, viewer)
    comments, next_cursor = content_service.list_comments(db, post, viewer, limit=limit, cursor=cursor)
    return CommentPage(
        items=content_service.serialize_comments(db, viewer, comments), next_cursor=next_cursor
    )


@router.post("/posts/{post_id}/comments", response_model=CommentOut, status_code=status.HTTP_201_CREATED)
def create_comment(
    post_id: uuid.UUID, payload: CommentCreate, db: DbSession, user: CurrentUser
) -> CommentOut:
    post = content_service.get_post(db, post_id, user)
    comment = content_service.add_comment(db, user, post, payload.body, payload.parent_id)
    return content_service.serialize_comments(db, user, [comment])[0]


@router.patch("/comments/{comment_id}", response_model=CommentOut)
def update_comment(comment_id: uuid.UUID, payload: CommentUpdate, db: DbSession, user: CurrentUser) -> CommentOut:
    comment = content_service.get_comment(db, comment_id, user)
    content_service.update_comment(db, user, comment, payload.body)
    return content_service.serialize_comments(db, user, [comment])[0]


@router.delete("/comments/{comment_id}", response_model=Message)
def delete_comment(comment_id: uuid.UUID, db: DbSession, user: CurrentUser) -> Message:
    comment = content_service.get_comment(db, comment_id, user)
    content_service.delete_comment(db, user, comment)
    return Message(message="Comment deleted")


@router.put("/comments/{comment_id}/reaction", response_model=ReactionSummary)
def react_to_comment(
    comment_id: uuid.UUID, payload: ReactionRequest, db: DbSession, user: CurrentUser
) -> ReactionSummary:
    comment = content_service.get_comment(db, comment_id, user)
    content = content_service.content_of_comment(db, comment)
    content_service.set_reaction(
        db, user, target_type="comment", target_id=comment.id, kind=payload.kind, content=content
    )
    db.flush()
    return content_service.reaction_summary(db, user, target_type="comment", target_id=comment.id)


@router.delete("/comments/{comment_id}/reaction", response_model=ReactionSummary)
def unreact_to_comment(comment_id: uuid.UUID, db: DbSession, user: CurrentUser) -> ReactionSummary:
    comment = content_service.get_comment(db, comment_id, user)
    content_service.remove_reaction(db, user, target_type="comment", target_id=comment.id)
    return content_service.reaction_summary(db, user, target_type="comment", target_id=comment.id)


# -------------------------------------------------------------------- save / hide
@router.post("/posts/{post_id}/save", response_model=Message, status_code=status.HTTP_201_CREATED)
def save_post(post_id: uuid.UUID, db: DbSession, user: CurrentUser) -> Message:
    post = content_service.get_post(db, post_id, user)
    content_service.save_post(db, user, post)
    return Message(message="Post saved")


@router.delete("/posts/{post_id}/save", response_model=Message)
def unsave_post(post_id: uuid.UUID, db: DbSession, user: CurrentUser, response: Response) -> Message:
    post = content_service.get_post(db, post_id, user)
    content_service.unsave_post(db, user, post)
    response.status_code = status.HTTP_200_OK
    return Message(message="Post removed from saved")


@router.post("/posts/{post_id}/hide", response_model=Message, status_code=status.HTTP_201_CREATED)
def hide_post(post_id: uuid.UUID, db: DbSession, user: CurrentUser) -> Message:
    post = content_service.get_post(db, post_id, user)
    content_service.hide_post(db, user, post)
    return Message(message="Post hidden")


__all__ = ["router"]
