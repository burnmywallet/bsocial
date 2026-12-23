"""Reports and the moderation queue: who may report, who may act, and what it records."""

from __future__ import annotations

from tests.conftest import auth_headers, make_admin, register_user


def _post(client, account, body="something people might report"):
    created = client.post(
        "/api/v1/posts", json={"body": body, "visibility": "public"}, headers=auth_headers(account["access_token"])
    )
    assert created.status_code == 201, created.text
    return created.json()


def _report(client, account, target_type, target_id, reason="spam", details=None):
    return client.post(
        "/api/v1/reports",
        json={"target_type": target_type, "target_id": target_id, "reason": reason, "details": details},
        headers=auth_headers(account["access_token"]),
    )


def _staff(client, db):
    account = register_user(client)
    make_admin(db, account["user"]["id"])
    return account


def test_anyone_can_report_a_post_and_the_excerpt_is_kept(client, user, second_user):
    post = _post(client, user, "buy followers cheap, dm me")
    filed = _report(client, second_user, "post", post["id"], reason="spam", details="It is an advert")
    assert filed.status_code == 201, filed.text
    body = filed.json()
    assert body["status"] == "open"
    assert body["excerpt"] == "buy followers cheap, dm me"
    assert body["target_state"] == "visible"
    assert body["reporter"]["id"] == second_user["user"]["id"]


def test_reporting_the_same_thing_twice_is_a_conflict(client, user, second_user):
    post = _post(client, user)
    assert _report(client, second_user, "post", post["id"]).status_code == 201
    assert _report(client, second_user, "post", post["id"], reason="harassment").status_code == 409


def test_a_report_is_not_a_way_to_read_what_you_cannot_see(client, user, second_user):
    hidden = client.post(
        "/api/v1/posts", json={"body": "private thought", "visibility": "private"}, headers=auth_headers(user["access_token"])
    ).json()
    assert _report(client, second_user, "post", hidden["id"]).status_code == 404
    assert _report(client, user, "post", hidden["id"]).status_code == 404  # nor your own


def test_the_queue_is_staff_only(client, db, user, second_user):
    post = _post(client, user)
    _report(client, second_user, "post", post["id"])
    assert client.get("/api/v1/moderation/reports", headers=auth_headers(second_user["access_token"])).status_code == 403
    staff = _staff(client, db)
    queue = client.get("/api/v1/moderation/reports", headers=auth_headers(staff["access_token"]))
    assert queue.status_code == 200, queue.text
    assert queue.json()["total"] == 1
    summary = client.get("/api/v1/moderation/reports/summary", headers=auth_headers(staff["access_token"])).json()
    assert summary["open_total"] == 1


def test_dismissing_a_report_keeps_the_content(client, db, user, second_user):
    post = _post(client, user)
    report = _report(client, second_user, "post", post["id"]).json()
    staff = _staff(client, db)
    resolved = client.post(
        f"/api/v1/moderation/reports/{report['id']}/resolve",
        json={"action": "none", "note": "not against the rules"},
        headers=auth_headers(staff["access_token"]),
    )
    assert resolved.status_code == 200, resolved.text
    assert resolved.json()["status"] == "dismissed"
    assert client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(second_user["access_token"])).status_code == 200


def test_removing_reported_content_takes_it_down_for_everyone(client, db, user, second_user):
    post = _post(client, user, "content that will be removed")
    report = _report(client, second_user, "post", post["id"]).json()
    staff = _staff(client, db)
    resolved = client.post(
        f"/api/v1/moderation/reports/{report['id']}/resolve",
        json={"action": "remove_content", "note": "spam"},
        headers=auth_headers(staff["access_token"]),
    )
    assert resolved.status_code == 200, resolved.text
    assert resolved.json()["status"] == "resolved"
    assert resolved.json()["target_state"] == "removed"
    assert client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(user["access_token"])).status_code == 404


def test_a_resolved_report_cannot_be_resolved_twice(client, db, user, second_user):
    post = _post(client, user)
    report = _report(client, second_user, "post", post["id"]).json()
    staff = _staff(client, db)
    headers = auth_headers(staff["access_token"])
    assert client.post(f"/api/v1/moderation/reports/{report['id']}/resolve", json={"action": "none"}, headers=headers).status_code == 200
    again = client.post(f"/api/v1/moderation/reports/{report['id']}/resolve", json={"action": "none"}, headers=headers)
    assert again.status_code == 409


def test_suspending_the_author_from_the_queue(client, db, user, second_user):
    post = _post(client, user)
    report = _report(client, second_user, "post", post["id"], reason="harassment").json()
    staff = _staff(client, db)
    resolved = client.post(
        f"/api/v1/moderation/reports/{report['id']}/resolve",
        json={"action": "suspend_user", "note": "repeated abuse"},
        headers=auth_headers(staff["access_token"]),
    )
    assert resolved.status_code == 200, resolved.text
    # a suspended account can no longer sign in
    blocked = client.post(
        "/api/v1/auth/login",
        json={"email": user["user"]["email"], "password": "Str0ngPassw0rd!"},
    )
    assert blocked.status_code in (401, 403), blocked.text


def test_reviewing_a_report_marks_it_and_keeps_it_out_of_the_open_count(client, db, user, second_user):
    post = _post(client, user)
    report = _report(client, second_user, "post", post["id"]).json()
    staff = _staff(client, db)
    started = client.post(
        f"/api/v1/moderation/reports/{report['id']}/review", headers=auth_headers(staff["access_token"])
    )
    assert started.status_code == 200, started.text
    assert started.json()["status"] == "reviewing"
    summary = client.get("/api/v1/moderation/reports/summary", headers=auth_headers(staff["access_token"])).json()
    assert summary["by_status"]["reviewing"] == 1
    assert summary["open_total"] == 0


def test_my_reports_lists_only_mine(client, user, second_user):
    post = _post(client, user)
    _report(client, second_user, "post", post["id"])
    mine = client.get("/api/v1/reports/mine", headers=auth_headers(second_user["access_token"])).json()
    assert mine["total"] == 1
    theirs = client.get("/api/v1/reports/mine", headers=auth_headers(user["access_token"])).json()
    assert theirs["total"] == 0


def test_reporting_a_person_and_a_page_works_and_a_self_report_does_not(client, user, second_user):
    assert _report(client, second_user, "user", user["user"]["id"], reason="impersonation").status_code == 201
    assert _report(client, user, "user", user["user"]["id"]).status_code == 404
    page = client.post(
        "/api/v1/pages", json={"name": "Copycat Roasters"}, headers=auth_headers(user["access_token"])
    ).json()
    assert _report(client, second_user, "page", page["id"], reason="impersonation").status_code == 201


def test_a_deleted_target_still_leaves_a_usable_queue_entry(client, db, user, second_user):
    post = _post(client, user, "the author will delete this")
    report = _report(client, second_user, "post", post["id"]).json()
    client.delete(f"/api/v1/posts/{post['id']}", headers=auth_headers(user["access_token"]))
    staff = _staff(client, db)
    queue = client.get("/api/v1/moderation/reports", headers=auth_headers(staff["access_token"])).json()
    entry = queue["items"][0]
    assert entry["id"] == report["id"]
    assert entry["target_state"] == "removed"
    assert entry["excerpt"] == "the author will delete this"


def test_a_warning_reaches_the_person_and_changes_nothing_else(client, db, user, second_user):
    """A warning is words: the content stays, and the person is told in their notifications."""
    from sqlalchemy import select

    from app.models import Notification

    staff = register_user(client)
    make_admin(db, staff["user"]["id"])
    post = client.post(
        "/api/v1/posts", json={"body": "a post that gets a warning"}, headers=auth_headers(user["access_token"])
    ).json()
    report = client.post(
        "/api/v1/reports",
        json={"target_type": "post", "target_id": post["id"], "reason": "harassment"},
        headers=auth_headers(second_user["access_token"]),
    ).json()

    warned = client.post(
        f"/api/v1/moderation/reports/{report['id']}/resolve",
        json={"action": "warn", "note": "This breaks the rule about personal attacks."},
        headers=auth_headers(staff["access_token"]),
    )

    assert warned.status_code == 200, warned.text
    assert warned.json()["status"] == "resolved"
    # The post is still there: a warning is not a removal.
    still = client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(user["access_token"]))
    assert still.status_code == 200
    rows = list(db.scalars(select(Notification).where(Notification.user_id == user["user"]["id"])).all())
    assert any(row.type.value == "moderation" for row in rows)
    warning = next(row for row in rows if row.type.value == "moderation")
    assert warning.payload["message"].startswith("This breaks the rule")


def test_a_warning_without_words_is_refused(client, db, user, second_user):
    staff = register_user(client)
    make_admin(db, staff["user"]["id"])
    post = client.post(
        "/api/v1/posts", json={"body": "another post"}, headers=auth_headers(user["access_token"])
    ).json()
    report = client.post(
        "/api/v1/reports",
        json={"target_type": "post", "target_id": post["id"], "reason": "spam"},
        headers=auth_headers(second_user["access_token"]),
    ).json()

    response = client.post(
        f"/api/v1/moderation/reports/{report['id']}/resolve",
        json={"action": "warn"},
        headers=auth_headers(staff["access_token"]),
    )

    assert response.status_code == 422
    assert "needs a message" in response.json()["error"]["message"]
