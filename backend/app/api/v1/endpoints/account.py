"""The signed-in user's own account: profile, settings, media, privacy, lifecycle."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, File, Request, UploadFile
from fastapi.responses import JSONResponse

from app.api.deps import CurrentUser, DbSession, request_meta
from app.core.config import settings
from app.core.errors import ValidationError
from app.core.rate_limit import enforce
from app.models import MediaFile
from app.models.enums import MediaKind
from app.schemas.common import Message
from app.schemas.preferences import PreferencesOut, PreferencesUpdate
from app.schemas.user import (
    DeactivateRequest,
    DeleteAccountRequest,
    FollowRequestOut,
    MeOut,
    ProfileUpdate,
    SettingsOut,
    SettingsUpdate,
    UserCard,
)
from app.services import media as media_service
from app.services import preferences as preference_service
from app.services import profiles as profile_service

router = APIRouter(prefix="/me", tags=["account"])


@router.get("", response_model=MeOut)
def get_me(db: DbSession, user: CurrentUser) -> MeOut:
    return profile_service.me_out(db, user)


@router.patch("/profile", response_model=MeOut)
def update_profile(payload: ProfileUpdate, request: Request, db: DbSession, user: CurrentUser) -> MeOut:
    ip, ua = request_meta(request)
    profile_service.update_profile(db, user, payload.model_dump(exclude_unset=True), ip=ip, user_agent=ua)
    db.commit()
    db.refresh(user)
    return profile_service.me_out(db, user)


@router.patch("/settings", response_model=SettingsOut)
def update_settings(payload: SettingsUpdate, db: DbSession, user: CurrentUser) -> SettingsOut:
    profile_service.update_settings(db, user, payload.model_dump(exclude_unset=True))
    db.commit()
    db.refresh(user.settings)
    return SettingsOut.model_validate(user.settings)


async def _read_upload(file: UploadFile) -> bytes:
    limit = settings.media_max_upload_mb * 1024 * 1024
    data = await file.read(limit + 1)
    if len(data) > limit:
        raise ValidationError(f"Images must be smaller than {settings.media_max_upload_mb} MB")
    return data


def _upload_image(db: DbSession, user: CurrentUser, request: Request, data: bytes,
                  kind: MediaKind, original_name: str | None) -> MeOut:
    enforce(f"upload:{user.id}", limit=settings.rate_limit_upload_per_hour, window_seconds=3600)
    profile = user.profile
    old_id = profile.avatar_media_id if kind == MediaKind.AVATAR else profile.cover_media_id
    media = media_service.store_image(db, user, data, kind, original_name)
    if kind == MediaKind.AVATAR:
        profile.avatar_media_id = media.id
    else:
        profile.cover_media_id = media.id
    if old_id:
        media_service.delete_media(db, db.get(MediaFile, old_id))
    db.commit()
    db.refresh(user)
    return profile_service.me_out(db, user)


@router.post("/avatar", response_model=MeOut)
async def upload_avatar(request: Request, db: DbSession, user: CurrentUser,
                        file: Annotated[UploadFile, File()]) -> MeOut:
    data = await _read_upload(file)
    return _upload_image(db, user, request, data, MediaKind.AVATAR, file.filename)


@router.delete("/avatar", response_model=MeOut)
def delete_avatar(db: DbSession, user: CurrentUser) -> MeOut:
    profile = user.profile
    if profile.avatar_media_id:
        media_service.delete_media(db, db.get(MediaFile, profile.avatar_media_id))
        profile.avatar_media_id = None
        db.commit()
    return profile_service.me_out(db, user)


@router.post("/cover", response_model=MeOut)
async def upload_cover(request: Request, db: DbSession, user: CurrentUser,
                       file: Annotated[UploadFile, File()]) -> MeOut:
    data = await _read_upload(file)
    return _upload_image(db, user, request, data, MediaKind.COVER, file.filename)


@router.delete("/cover", response_model=MeOut)
def delete_cover(db: DbSession, user: CurrentUser) -> MeOut:
    profile = user.profile
    if profile.cover_media_id:
        media_service.delete_media(db, db.get(MediaFile, profile.cover_media_id))
        profile.cover_media_id = None
        db.commit()
    return profile_service.me_out(db, user)


@router.get("/follow-requests", response_model=list[FollowRequestOut])
def follow_requests(db: DbSession, user: CurrentUser) -> list[FollowRequestOut]:
    from app.models import User

    result = []
    for row in profile_service.pending_requests(db, user):
        requester = db.get(User, row.follower_id)
        if requester is None:
            continue
        result.append(
            FollowRequestOut(id=row.id, user=profile_service.card_for(db, requester, user), created_at=row.created_at)
        )
    return result


@router.post("/follow-requests/{request_id}/accept", response_model=Message)
def accept_follow_request(request_id: uuid.UUID, db: DbSession, user: CurrentUser) -> Message:
    profile_service.respond_to_request(db, user, request_id, accept=True)
    db.commit()
    return Message(message="Request accepted")


@router.post("/follow-requests/{request_id}/decline", response_model=Message)
def decline_follow_request(request_id: uuid.UUID, db: DbSession, user: CurrentUser) -> Message:
    profile_service.respond_to_request(db, user, request_id, accept=False)
    db.commit()
    return Message(message="Request declined")


@router.get("/blocks", response_model=list[UserCard])
def blocked_accounts(db: DbSession, user: CurrentUser) -> list[UserCard]:
    return profile_service.blocked_users(db, user)


@router.post("/deactivate", response_model=Message)
def deactivate(payload: DeactivateRequest, db: DbSession, user: CurrentUser) -> Message:
    profile_service.deactivate_account(db, user, payload.password)
    db.commit()
    return Message(message="Account deactivated. Sign in again to reactivate it.")


@router.delete("", response_model=Message)
def delete_account(payload: DeleteAccountRequest, db: DbSession, user: CurrentUser) -> Message:
    profile_service.delete_account(db, user, payload.password, payload.confirm)
    db.commit()
    return Message(message="Account deleted")


@router.get("/export")
def export_account(db: DbSession, user: CurrentUser) -> JSONResponse:
    data = profile_service.export_data(db, user)
    return JSONResponse(
        content=data,
        headers={"content-disposition": f'attachment; filename="bsocial-{user.username}-export.json"'},
    )


@router.get("/preferences", response_model=PreferencesOut)
def my_preferences(db: DbSession, user: CurrentUser) -> PreferencesOut:
    """How this account wants the app drawn: shell, colours, language, density."""
    return PreferencesOut(**preference_service.read(preference_service.settings_of(db, user)))


@router.patch("/preferences", response_model=PreferencesOut)
def set_preferences(payload: PreferencesUpdate, db: DbSession, user: CurrentUser) -> PreferencesOut:
    """Change any subset. What is left out keeps its value."""
    return PreferencesOut(**preference_service.update(db, user, payload.model_dump(exclude_unset=True)))
