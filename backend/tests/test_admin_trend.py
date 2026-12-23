"""The owner's hand on the trend: who may use it, what it does, and who it is recorded."""

from __future__ import annotations

import uuid

from app.models import AuditLog, TrendSignal, User
from tests.conftest import auth_headers


def _promote(db, account, role: str) -> None:
    from app.models.enums import UserRole

    row = db.get(User, uuid.UUID(account["user"]["id"]))
    row.role = UserRole(role)
    db.commit()


def _post(client, account, body: str) -> dict:
    created = client.post("/api/v1/posts", json={"body": body}, headers=auth_headers(account["access_token"]))
    assert created.status_code == 201, created.text
    return created.json()


def _set(client, account, **payload):
    return client.post("/api/v1/admin/trend", json=payload, headers=auth_headers(account["access_token"]))


def test_only_the_owner_can_touch_the_trend(client, user, second_user, db):
    post = _post(client, second_user, "A post")
    body = {"target_type": "post", "target_id": post["id"], "weight": 40, "reason": "launch", "hours": 24}

    assert _set(client, user, **body).status_code == 403

    _promote(db, user, "admin")
    assert _set(client, user, **body).status_code == 403, "an admin is not the owner"

    _promote(db, user, "super_admin")
    assert _set(client, user, **body).status_code == 201


def test_a_weight_is_saved_with_its_reason_and_expiry(client, user, second_user, db):
    _promote(db, user, "super_admin")
    post = _post(client, second_user, "Launch day")

    created = _set(
        client, user, target_type="post", target_id=post["id"], weight=60, reason="launch week", hours=48
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["weight"] == 60
    assert body["reason"] == "launch week"
    assert body["target_type"] == "post"

    listed = client.get("/api/v1/admin/trend", headers=auth_headers(user["access_token"])).json()
    assert [row["id"] for row in listed] == [body["id"]]


def test_a_weight_that_makes_no_sense_is_refused(client, user, second_user, db):
    _promote(db, user, "super_admin")
    post = _post(client, second_user, "x")

    assert _set(client, user, target_type="post", target_id=post["id"], weight=0, reason="r", hours=24).status_code == 400
    assert _set(client, user, target_type="post", target_id=post["id"], weight=500, reason="r", hours=24).status_code == 400
    assert _set(client, user, target_type="post", target_id=post["id"], weight=10, reason="  ", hours=24).status_code == 400
    assert _set(client, user, target_type="post", target_id=post["id"], weight=10, reason="r", hours=0).status_code == 400


def test_a_boosted_post_rises_in_discover(client, user, second_user, db):
    _promote(db, user, "super_admin")
    older = _post(client, second_user, "The older post")
    newer = _post(client, second_user, "The newer post")

    def order() -> list[str]:
        page = client.get("/api/v1/feed", params={"scope": "discover"}, headers=auth_headers(user["access_token"]))
        assert page.status_code == 200, page.text
        return [item["id"] for item in page.json()["items"]]

    assert order().index(newer["id"]) < order().index(older["id"])

    _set(client, user, target_type="post", target_id=older["id"], weight=80, reason="worth reading", hours=24)
    boosted = order()
    assert boosted.index(older["id"]) < boosted.index(newer["id"])

    # The weight can be taken back, and the order goes back with it.
    signal_id = client.get("/api/v1/admin/trend", headers=auth_headers(user["access_token"])).json()[0]["id"]
    cleared = client.delete(f"/api/v1/admin/trend/{signal_id}", headers=auth_headers(user["access_token"]))
    assert cleared.status_code == 200
    assert order().index(newer["id"]) < order().index(older["id"])


def test_a_suppressed_post_falls_without_disappearing(client, user, second_user, db):
    _promote(db, user, "super_admin")
    older = _post(client, second_user, "Older")
    newer = _post(client, second_user, "Newer")

    _set(client, user, target_type="post", target_id=newer["id"], weight=-50, reason="off topic", hours=24)

    page = client.get("/api/v1/feed", params={"scope": "discover"}, headers=auth_headers(user["access_token"])).json()
    ids = [item["id"] for item in page["items"]]
    assert ids.index(older["id"]) < ids.index(newer["id"])
    assert newer["id"] in ids, "a suppressed post is lower, not gone"


def test_a_hashtag_weight_reaches_the_posts_that_use_it(client, user, second_user, db):
    _promote(db, user, "super_admin")
    tagged = _post(client, second_user, "Fresh bread #sourdough")
    plain = _post(client, second_user, "Nothing to see")

    _set(client, user, target_type="hashtag", target_key="sourdough", weight=70, reason="week of bread", hours=24)

    ids = [
        item["id"]
        for item in client.get(
            "/api/v1/feed", params={"scope": "discover"}, headers=auth_headers(user["access_token"])
        ).json()["items"]
    ]
    assert ids.index(tagged["id"]) < ids.index(plain["id"])


def test_every_change_is_written_to_the_audit_log(client, user, second_user, db):
    _promote(db, user, "super_admin")
    post = _post(client, second_user, "Audited")

    created = _set(client, user, target_type="post", target_id=post["id"], weight=30, reason="check", hours=12)
    assert created.status_code == 201
    signal_id = created.json()["id"]
    client.delete(f"/api/v1/admin/trend/{signal_id}", headers=auth_headers(user["access_token"]))

    actions = [
        row.action
        for row in db.query(AuditLog).filter(AuditLog.actor_id == uuid.UUID(user["user"]["id"])).all()
    ]
    assert "admin.trend.set" in actions
    assert "admin.trend.clear" in actions


def test_a_weight_stops_counting_when_it_expires(client, user, second_user, db):
    from datetime import datetime, timedelta, timezone

    _promote(db, user, "super_admin")
    post = _post(client, second_user, "Timed")
    created = _set(client, user, target_type="post", target_id=post["id"], weight=50, reason="brief", hours=1)

    row = db.get(TrendSignal, uuid.UUID(created.json()["id"]))
    row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    db.commit()

    listed = client.get("/api/v1/admin/trend", headers=auth_headers(user["access_token"])).json()
    assert listed == []
