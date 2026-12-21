"""The banned word list: keeping it, and asking it about a piece of text."""

from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import AppError, NotFoundError, ValidationError
from app.models import BannedWord, User
from app.services import audit, moderation_text

ACTIONS = ("block", "warn", "review")
LANGUAGES = ("ar", "en", "any")


def enforce(
    db: Session,
    *,
    actor: User | None,
    text: str | None,
    field: str,
    target_type: str | None = None,
    target_id: uuid.UUID | None = None,
) -> None:
    """Run one field through the list and apply its rule.

    block refuses the write with a sentence about that field. review lets it through and
    puts it in the moderation queue, so a person decides rather than a list. warn lets it
    through and records what matched - the person is not told yet, which is the one part of
    the warn rule that is still missing.
    """
    from app.models import Report
    from app.models.enums import ReportReason, ReportStatus

    if not text:
        return
    match = check(db, text)
    if match is None:
        return
    if match.action == "block":
        raise ValidationError(f"Your {field} contains a word that is not allowed here")
    audit.record(
        db,
        action="content.word.flagged",
        actor_id=actor.id if actor is not None else None,
        target_type=target_type or field,
        target_id=target_id,
        metadata={"word": match.word, "action": match.action, "field": field},
    )
    # A queue entry has to point at something that exists. The caller passes the row once it
    # has one; a write that never produced a row (a refused registration) leaves the match
    # in the audit trail only.
    if match.action == "review" and actor is not None and target_id is not None:
        db.add(
            Report(
                reporter_id=actor.id,
                target_type=target_type or "user",
                target_id=target_id,
                reason=ReportReason.OTHER,
                details=f"banned word: {match.word}",
                excerpt=text[:500],
                status=ReportStatus.OPEN,
            )
        )
        db.flush()


def queue_for_review(
    db: Session,
    *,
    actor: User,
    text: str,
    target_type: str,
    target_id: uuid.UUID,
) -> None:
    """Put a row that already exists in the queue when the list asked for a look."""
    enforce(db, actor=actor, text=text, field="text", target_type=target_type, target_id=target_id)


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
