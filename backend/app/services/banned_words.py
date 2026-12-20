"""The banned word list: keeping it, and asking it about a piece of text."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError, NotFoundError
from app.models import BannedWord, User
from app.services import moderation_text

ACTIONS = ("block", "warn", "review")
LANGUAGES = ("ar", "en", "any")


def rules(db: Session) -> list[moderation_text.Rule]:
    rows = db.scalars(select(BannedWord).where(BannedWord.active.is_(True)))
    return [moderation_text.Rule(word=row.word, action=row.action) for row in rows]


def check(db: Session, text: str) -> moderation_text.Match | None:
    """The worst match in this text, or None when it is clean."""
    matches = moderation_text.find_matches(text, rules(db))
    if not matches:
        return None
    strongest = moderation_text.worst(matches)
    return next(match for match in matches if match.action == strongest)


def add(db: Session, *, actor: User, word: str, action: str = "block", language: str = "any") -> BannedWord:
    word = (word or "").strip()
    if not word:
        raise AppError("a word is required", status_code=400)
    if action not in ACTIONS:
        raise AppError(f"action must be one of {', '.join(ACTIONS)}", status_code=400)
    if language not in LANGUAGES:
        raise AppError(f"language must be one of {', '.join(LANGUAGES)}", status_code=400)
    existing = db.scalar(select(BannedWord).where(BannedWord.word == word, BannedWord.language == language))
    if existing is not None:
        existing.action = action
        existing.active = True
        db.flush()
        return existing
    row = BannedWord(word=word, action=action, language=language, created_by=actor.id)
    db.add(row)
    db.flush()
    return row


def add_many(db: Session, *, actor: User, words: list[str], action: str = "block", language: str = "any") -> list[BannedWord]:
    """One paste, many rules: a list of words, one per line, blanks and duplicates ignored."""
    if not words:
        raise AppError("a list of words is required", status_code=400)
    if len(words) > 2000:
        raise AppError("at most 2000 words at a time", status_code=400)
    added = []
    seen: set[str] = set()
    for raw in words:
        word = (raw or "").strip()
        if not word or word.lower() in seen:
            continue
        seen.add(word.lower())
        added.append(add(db, actor=actor, word=word, action=action, language=language))
    return added


def update(db: Session, word_id: uuid.UUID, *, action: str | None = None, active: bool | None = None) -> BannedWord:
    row = db.get(BannedWord, word_id)
    if row is None:
        raise NotFoundError("Word not found")
    if action is not None:
        if action not in ACTIONS:
            raise AppError(f"action must be one of {', '.join(ACTIONS)}", status_code=400)
        row.action = action
    if active is not None:
        row.active = active
    db.flush()
    return row


def remove(db: Session, word_id: uuid.UUID) -> bool:
    row = db.get(BannedWord, word_id)
    if row is None:
        return False
    db.delete(row)
    db.flush()
    return True


def listing(db: Session, *, language: str | None = None, action: str | None = None, limit: int = 200) -> list[BannedWord]:
    stmt = select(BannedWord).order_by(BannedWord.created_at.desc()).limit(limit)
    if language:
        stmt = stmt.where(BannedWord.language == language)
    if action:
        stmt = stmt.where(BannedWord.action == action)
    return list(db.scalars(stmt))
