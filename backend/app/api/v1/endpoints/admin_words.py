"""The banned word list, managed from the console."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

from app.api.deps import DbSession, SuperAdminUser
from app.schemas.common import Message
from app.services import audit
from app.services import banned_words as word_service

router = APIRouter(prefix="/admin/banned-words", tags=["admin"])


class WordOut(BaseModel):
    id: uuid.UUID
    word: str
    language: str
    action: str
    active: bool

    @classmethod
    def of(cls, row) -> WordOut:
        return cls(id=row.id, word=row.word, language=row.language, action=row.action, active=row.active)


class WordCreate(BaseModel):
    word: str = Field(min_length=1, max_length=120)
    action: str = "block"
    language: str = "any"


class WordsBulk(BaseModel):
    """A pasted list: one word per line, or an array."""

    words: list[str]
    action: str = "block"
    language: str = "any"


class WordUpdate(BaseModel):
    action: str | None = None
    active: bool | None = None


class WordCheck(BaseModel):
    text: str


class WordCheckOut(BaseModel):
    matched: bool
    action: str | None = None
    word: str | None = None
    found: str | None = None


@router.get("", response_model=list[WordOut])
def list_words(
    db: DbSession,
    admin: SuperAdminUser,
    language: str | None = Query(default=None),
    action: str | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=500),
) -> list[WordOut]:
    return [WordOut.of(row) for row in word_service.listing(db, language=language, action=action, limit=limit)]


@router.post("", response_model=WordOut, status_code=201)
def add_word(payload: WordCreate, db: DbSession, admin: SuperAdminUser) -> WordOut:
    row = word_service.add(db, actor=admin, word=payload.word, action=payload.action, language=payload.language)
    audit.record(db, action="admin.word.add", actor_id=admin.id, target_type="banned_word",
                 target_id=row.id, metadata={"word": row.word, "action": row.action})
    return WordOut.of(row)


@router.post("/bulk", response_model=list[WordOut], status_code=201)
def add_words(payload: WordsBulk, db: DbSession, admin: SuperAdminUser) -> list[WordOut]:
    rows = word_service.add_many(
        db, actor=admin, words=payload.words, action=payload.action, language=payload.language
    )
    audit.record(db, action="admin.word.bulk", actor_id=admin.id, target_type="banned_word",
                 metadata={"added": len(rows), "action": payload.action})
    return [WordOut.of(row) for row in rows]


@router.post("/check", response_model=WordCheckOut)
def check_text(payload: WordCheck, db: DbSession, admin: SuperAdminUser) -> WordCheckOut:
    """Try a piece of text against the list before publishing anything with it."""
    match = word_service.check(db, payload.text)
    if match is None:
        return WordCheckOut(matched=False)
    return WordCheckOut(matched=True, action=match.action, word=match.word, found=match.found)


@router.patch("/{word_id}", response_model=WordOut)
def update_word(word_id: uuid.UUID, payload: WordUpdate, db: DbSession, admin: SuperAdminUser) -> WordOut:
    row = word_service.update(db, word_id, action=payload.action, active=payload.active)
    audit.record(db, action="admin.word.update", actor_id=admin.id, target_type="banned_word",
                 target_id=row.id, metadata={"action": row.action, "active": row.active})
    return WordOut.of(row)


@router.delete("/{word_id}", response_model=Message)
def remove_word(word_id: uuid.UUID, db: DbSession, admin: SuperAdminUser) -> Message:
    removed = word_service.remove(db, word_id)
    audit.record(db, action="admin.word.remove", actor_id=admin.id, target_type="banned_word",
                 target_id=word_id, metadata={"removed": removed})
    return Message(message="Word removed" if removed else "Word was already gone")
