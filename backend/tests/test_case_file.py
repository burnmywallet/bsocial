"""The printed case file: what it carries, who may read it, and what it must never carry."""

from __future__ import annotations

from tests.conftest import auth_headers, make_admin, register_user


def _post(client, account, body="something people might report"):
    created = client.post(
        "/api/v1/posts", json={"body": body, "visibility": "public"}, headers=auth_headers(account["access_token"])
    )
    assert created.status_code == 201, created.text
    return created.json()


def _report(client, account, target_type, target_id, reason="spam", details=None):
    response = client.post(
        "/api/v1/reports",
        json={"target_type": target_type, "target_id": target_id, "reason": reason, "details": details},
        headers=auth_headers(account["access_token"]),
    )
    assert response.status_code == 201, response.text
    return response.json()


def _staff(client, db):
    account = register_user(client)
    make_admin(db, account["user"]["id"])
    return account


def test_the_case_file_carries_the_report_both_people_and_the_trail(client, db, user, second_user):
    post = _post(client, user, "buy followers cheap")
    report = _report(client, second_user, "post", post["id"], details="It is an advert")
    staff = _staff(client, db)

    response = client.get(
        f"/api/v1/moderation/reports/{report['id']}/case-file", headers=auth_headers(staff["access_token"])
    )
    assert response.status_code == 200, response.text
    body = response.json()

    assert body["reference"].startswith("BS-")
    assert len(body["reference"]) == 11
    assert body["generated_at"]
    assert body["report"]["reason"] == "spam"
    assert body["report"]["details"] == "It is an advert"
    assert body["report"]["excerpt"] == "buy followers cheap"
    assert body["target"]["type"] == "post"
    assert body["target"]["state"] == "visible"
    assert body["target"]["text"] == "buy followers cheap"
    assert body["reporter"]["username"] == second_user["user"]["username"]
    assert body["author"]["username"] == user["user"]["username"]
    assert [step["step"] for step in body["timeline"]] == ["filed"]


def test_a_closed_case_shows_the_decision_and_when_it_was_made(client, db, user, second_user):
    post = _post(client, user)
    report = _report(client, second_user, "post", post["id"])
    staff = _staff(client, db)
    headers = auth_headers(staff["access_token"])
    resolved = client.post(
        f"/api/v1/moderation/reports/{report['id']}/resolve",
        json={"action": "remove_content", "note": "spam network"},
        headers=headers,
    )
    assert resolved.status_code == 200, resolved.text

    body = client.get(f"/api/v1/moderation/reports/{report['id']}/case-file", headers=headers).json()
    assert [step["step"] for step in body["timeline"]] == ["filed", "decided"]
    assert body["timeline"][1]["by"] == staff["user"]["username"]
    assert body["decisions"][0]["action"] == "remove_content"
    assert body["decisions"][0]["note"] == "spam network"
    assert body["decisions"][0]["moderator"] == staff["user"]["username"]
    assert body["target"]["state"] == "removed"
    assert body["report"]["status"] == "resolved"


def test_what_was_decided_on_the_account_before_travels_with_the_case(client, db, user, second_user):
    post = _post(client, user, "a post that stays up")
    report = _report(client, second_user, "post", post["id"])
    staff = _staff(client, db)
    headers = auth_headers(staff["access_token"])
    suspended = client.post(
        f"/api/v1/admin/users/{user['user']['id']}/suspend",
        json={"reason": "third warning", "days": 5},
        headers=headers,
    )
    assert suspended.status_code == 200, suspended.text

    body = client.get(f"/api/v1/moderation/reports/{report['id']}/case-file", headers=headers).json()

    assert body["author"]["username"] == user["user"]["username"]
    assert body["author"]["status"] == "suspended"
    assert body["author"]["suspended_until"] is not None
    assert body["history"][0]["action"] == "admin.user_suspended"
    assert body["history"][0]["note"] == "third warning"
    assert body["history"][0]["moderator"] == staff["user"]["username"]


def test_an_account_with_nothing_before_prints_an_empty_history(client, db, user, second_user):
    post = _post(client, user)
    report = _report(client, second_user, "post", post["id"])
    staff = _staff(client, db)
    body = client.get(
        f"/api/v1/moderation/reports/{report['id']}/case-file", headers=auth_headers(staff["access_token"])
    ).json()
    assert body["history"] == []
    assert body["author"]["status"] == "active"


def test_the_case_file_carries_no_contact_details(client, db, user, second_user):
    post = _post(client, user)
    report = _report(client, second_user, "post", post["id"])
    staff = _staff(client, db)
    body = client.get(
        f"/api/v1/moderation/reports/{report['id']}/case-file", headers=auth_headers(staff["access_token"])
    ).json()
    printed = str(body)
    assert user["user"]["email"] not in printed
    assert second_user["user"]["email"] not in printed
    assert "@" not in str(body["reporter"]) and "@" not in str(body["author"])


def test_only_staff_can_open_a_case_file(client, db, user, second_user):
    post = _post(client, user)
    report = _report(client, second_user, "post", post["id"])
    refused = client.get(
        f"/api/v1/moderation/reports/{report['id']}/case-file", headers=auth_headers(user["access_token"])
    )
    assert refused.status_code == 403, refused.text


def test_an_unknown_case_is_a_404(client, db):
    staff = _staff(client, db)
    missing = "11111111-1111-1111-1111-111111111111"
    response = client.get(
        f"/api/v1/moderation/reports/{missing}/case-file", headers=auth_headers(staff["access_token"])
    )
    assert response.status_code == 404, response.text
