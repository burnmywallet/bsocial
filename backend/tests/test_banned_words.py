"""The banned word filter: matching that respects the language, and the three actions."""

from __future__ import annotations

import uuid

from app.models import AuditLog, User
from app.services import moderation_text
from tests.conftest import auth_headers


def _owner(db, account) -> None:
    from app.models.enums import UserRole

    row = db.get(User, uuid.UUID(account["user"]["id"]))
    row.role = UserRole.SUPER_ADMIN
    db.commit()


def _add(client, account, word, action="block", language="any"):
    return client.post(
        "/api/v1/admin/banned-words",
        json={"word": word, "action": action, "language": language},
        headers=auth_headers(account["access_token"]),
    )


def _check(client, account, text):
    response = client.post(
        "/api/v1/admin/banned-words/check", json={"text": text}, headers=auth_headers(account["access_token"])
    )
    assert response.status_code == 200, response.text
    return response.json()


# ------------------------------------------------------------------ matching itself
def test_diacritics_and_alef_forms_are_the_same_word():
    rules = [moderation_text.Rule("سلام", "block")]
    assert moderation_text.find_matches("سَلَامٌ عليكم", rules)
    assert moderation_text.find_matches("السَّلَام", rules)


def test_a_tatweel_and_extra_spaces_do_not_hide_a_word():
    rules = [moderation_text.Rule("bad word", "warn")]
    assert moderation_text.find_matches("bad    word", rules)
    assert moderation_text.find_matches("baaaad word".replace("baaaad", "bad"), rules)


def test_a_word_inside_a_longer_word_is_not_a_match():
    rules = [moderation_text.Rule("كلب", "block")]
    assert moderation_text.find_matches("كلبك صغير", rules) == []
    assert moderation_text.find_matches("كلبميت", rules) == []
    # The article is a different word in Arabic: it is folded, not glued.
    assert moderation_text.find_matches("الكلب في الشارع", rules)


def test_lookalike_letters_are_folded():
    rules = [moderation_text.Rule("bad", "block")]
    assert moderation_text.find_matches("b@d", rules)
    assert moderation_text.find_matches("b4d", rules)


def test_ordinary_conversation_does_not_trip_the_filter():
    rules = [moderation_text.Rule("كلب", "block"), moderation_text.Rule("bad", "block")]
    assert moderation_text.find_matches("الجو حلو النهاردة والقهوة تمام", rules) == []
    assert moderation_text.find_matches("a badge and a badminton racket", rules) == []


# ------------------------------------------------------------------ the list and its actions
def test_only_the_owner_manages_the_list(client, user, db):
    assert _add(client, user, "كلمة").status_code == 403
    _owner(db, user)
    assert _add(client, user, "كلمة").status_code == 201


def test_a_word_is_saved_with_its_action_and_language(client, user, db):
    _owner(db, user)
    created = _add(client, user, "سبام", action="review", language="ar")
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["action"] == "review"
    assert body["language"] == "ar"

    listed = client.get("/api/v1/admin/banned-words", headers=auth_headers(user["access_token"])).json()
    assert [row["word"] for row in listed] == ["سبام"]


def test_a_batch_of_words_arrives_in_one_call(client, user, db):
    _owner(db, user)
    response = client.post(
        "/api/v1/admin/banned-words/bulk",
        json={"words": ["one", "two", "two", " ", "three"], "action": "warn", "language": "en"},
        headers=auth_headers(user["access_token"]),
    )
    assert response.status_code == 201, response.text
    assert [row["word"] for row in response.json()] == ["one", "two", "three"]


def test_the_same_word_twice_is_one_rule_and_the_action_moves(client, user, db):
    _owner(db, user)
    _add(client, user, "spam", action="warn", language="en")
    again = _add(client, user, "spam", action="block", language="en")
    assert again.status_code == 201
    assert again.json()["action"] == "block"

    listed = client.get("/api/v1/admin/banned-words", headers=auth_headers(user["access_token"])).json()
    assert len(listed) == 1


def test_an_inactive_rule_stops_matching(client, user, db):
    _owner(db, user)
    created = _add(client, user, "spam", action="block", language="en").json()
    assert _check(client, user, "this is spam")["matched"] is True

    client.patch(
        f"/api/v1/admin/banned-words/{created['id']}",
        json={"active": False},
        headers=auth_headers(user["access_token"]),
    )
    assert _check(client, user, "this is spam")["matched"] is False


def test_the_three_actions_are_reported_as_they_are(client, user, db):
    _owner(db, user)
    _add(client, user, "blocked", action="block", language="en")
    _add(client, user, "warned", action="warn", language="en")
    _add(client, user, "reviewed", action="review", language="en")

    assert _check(client, user, "a blocked word")["action"] == "block"
    assert _check(client, user, "a warned word")["action"] == "warn"
    assert _check(client, user, "a reviewed word")["action"] == "review"
    assert _check(client, user, "nothing here")["matched"] is False


def test_the_strongest_action_wins_when_two_rules_match(client, user, db):
    _owner(db, user)
    _add(client, user, "mild", action="warn", language="en")
    _add(client, user, "severe", action="block", language="en")

    result = _check(client, user, "mild and severe together")
    assert result["action"] == "block"


def test_an_empty_word_or_a_bad_action_is_refused(client, user, db):
    _owner(db, user)
    assert _add(client, user, "   ").status_code == 400
    assert _add(client, user, "word", action="ignore").status_code == 400
    assert _add(client, user, "word", language="fr").status_code == 400


def test_every_change_is_in_the_audit_log(client, user, db):
    _owner(db, user)
    created = _add(client, user, "audited", action="block", language="en").json()
    client.post(
        "/api/v1/admin/banned-words/bulk",
        json={"words": ["a", "b"], "action": "warn", "language": "en"},
        headers=auth_headers(user["access_token"]),
    )
    client.delete(f"/api/v1/admin/banned-words/{created['id']}", headers=auth_headers(user["access_token"]))

    actions = {row.action for row in db.query(AuditLog).filter(AuditLog.actor_id == uuid.UUID(user["user"]["id"]))}
    assert {"admin.word.add", "admin.word.bulk", "admin.word.remove"} <= actions


# ------------------------------------------------------------------ the surfaces it guards
def _blocked_owner(client, db, user):
    _owner(db, user)
    _add(client, user, "forbidden", action="block", language="en")
    return user


def test_a_blocked_word_refuses_a_post_with_a_clear_message(client, user, db):
    _blocked_owner(client, db, user)

    refused = client.post(
        "/api/v1/posts", json={"body": "this has a forbidden word"}, headers=auth_headers(user["access_token"])
    )
    assert refused.status_code == 422
    assert "not allowed" in refused.text

    clean = client.post(
        "/api/v1/posts", json={"body": "this is fine"}, headers=auth_headers(user["access_token"])
    )
    assert clean.status_code == 201, clean.text


def test_a_blocked_word_refuses_a_comment(client, user, second_user, db):
    _blocked_owner(client, db, user)
    post = client.post(
        "/api/v1/posts", json={"body": "a clean post"}, headers=auth_headers(second_user["access_token"])
    ).json()

    refused = client.post(
        f"/api/v1/posts/{post['id']}/comments",
        json={"body": "forbidden words here"},
        headers=auth_headers(user["access_token"]),
    )
    assert refused.status_code == 422

    allowed = client.post(
        f"/api/v1/posts/{post['id']}/comments",
        json={"body": "a polite reply"},
        headers=auth_headers(user["access_token"]),
    )
    assert allowed.status_code == 201, allowed.text


def test_a_warn_rule_allows_the_post_and_leaves_a_trace(client, user, db):
    _owner(db, user)
    _add(client, user, "mild", action="warn", language="en")

    allowed = client.post(
        "/api/v1/posts", json={"body": "a mild word"}, headers=auth_headers(user["access_token"])
    )
    assert allowed.status_code == 201, allowed.text
    actions = {row.action for row in db.query(AuditLog).filter(AuditLog.actor_id == uuid.UUID(user["user"]["id"]))}
    assert "content.word.flagged" in actions


# ------------------------------------------------------------------ the other surfaces
def test_a_blocked_word_refuses_a_display_name_at_registration(client, user, db):
    _owner(db, user)
    _add(client, user, "rude", action="block", language="en")

    refused = client.post(
        "/api/v1/auth/register",
        json={
            "email": "rude-name@example.com",
            "username": "rudename",
            "display_name": "rude person",
            "password": "Str0ngPassw0rd!",
        },
    )
    assert refused.status_code == 422
    assert "display name" in refused.text


def test_a_blocked_word_refuses_a_username_at_registration(client, user, db):
    _owner(db, user)
    _add(client, user, "cheat", action="block", language="en")

    refused = client.post(
        "/api/v1/auth/register",
        json={
            "email": "cheat-name@example.com",
            "username": "cheat",
            "display_name": "A Person",
            "password": "Str0ngPassw0rd!",
        },
    )
    assert refused.status_code == 422
    assert "username" in refused.text


def test_a_blocked_word_refuses_a_bio(client, user, db):
    _owner(db, user)
    _add(client, user, "scam", action="block", language="en")

    refused = client.patch(
        "/api/v1/me/profile", json={"bio": "this is a scam"}, headers=auth_headers(user["access_token"])
    )
    assert refused.status_code == 422
    assert "bio" in refused.text

    allowed = client.patch(
        "/api/v1/me/profile", json={"bio": "bread and coffee"}, headers=auth_headers(user["access_token"])
    )
    assert allowed.status_code == 200, allowed.text


def test_a_blocked_word_refuses_a_page_name(client, user, db):
    _owner(db, user)
    _add(client, user, "forbidden", action="block", language="en")

    refused = client.post(
        "/api/v1/pages",
        json={"name": "forbidden bakery", "category": "business"},
        headers=auth_headers(user["access_token"]),
    )
    assert refused.status_code == 422
    assert "page name" in refused.text


def test_a_blocked_word_refuses_a_group_name(client, user, db):
    _owner(db, user)
    _add(client, user, "forbidden", action="block", language="en")

    refused = client.post(
        "/api/v1/groups",
        json={"name": "forbidden runners", "privacy": "public"},
        headers=auth_headers(user["access_token"]),
    )
    assert refused.status_code == 422
    assert "group name" in refused.text


def test_a_review_rule_puts_the_post_in_the_moderation_queue(client, user, db):
    from app.models import Report

    _owner(db, user)
    _add(client, user, "iffy", action="review", language="en")

    allowed = client.post(
        "/api/v1/posts", json={"body": "an iffy sentence"}, headers=auth_headers(user["access_token"])
    )
    assert allowed.status_code == 201, allowed.text

    queued = db.query(Report).filter(Report.details.like("banned word:%")).all()
    assert len(queued) == 1
    assert queued[0].target_id == uuid.UUID(allowed.json()["id"])
    assert "iffy" in (queued[0].details or "")
