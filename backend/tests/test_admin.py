"""Administration endpoints, RBAC and the audit trail."""

from __future__ import annotations

from sqlalchemy import select

from app.models import AuditLog
from tests.conftest import auth_headers, make_admin, register_user


def test_admin_endpoints_require_admin(client, user):
    response = client.get("/api/v1/admin/users", headers=auth_headers(user["access_token"]))
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "forbidden"


def test_admin_endpoints_require_authentication(client):
    assert client.get("/api/v1/admin/users").status_code == 401


def test_admin_lists_users_with_search(client, admin, user):
    response = client.get("/api/v1/admin/users", headers=auth_headers(admin["access_token"]))
    assert response.status_code == 200
    assert response.json()["total"] == 2
    searched = client.get(
        f"/api/v1/admin/users?q={user['user']['username']}", headers=auth_headers(admin["access_token"])
    ).json()
    assert searched["total"] == 1
    assert searched["items"][0]["email"] == user["user"]["email"]


def test_suspend_blocks_login_and_reinstate_restores(client, admin, user):
    target_id = user["user"]["id"]
    suspended = client.post(
        f"/api/v1/admin/users/{target_id}/suspend",
        json={"reason": "Spam reports", "days": 3},
        headers=auth_headers(admin["access_token"]),
    )
    assert suspended.status_code == 200
    assert suspended.json()["status"] == "suspended"

    login = client.post(
        "/api/v1/auth/login", json={"email": user["_payload"]["email"], "password": user["password"]}
    )
    assert login.status_code == 403

    reinstated = client.post(
        f"/api/v1/admin/users/{target_id}/reinstate", headers=auth_headers(admin["access_token"])
    )
    assert reinstated.status_code == 200
    assert reinstated.json()["status"] == "active"
    assert client.post(
        "/api/v1/auth/login", json={"email": user["_payload"]["email"], "password": user["password"]}
    ).status_code == 200


def test_ban_blocks_login_permanently(client, admin, user):
    banned = client.post(
        f"/api/v1/admin/users/{user['user']['id']}/ban",
        json={"reason": "Harassment"},
        headers=auth_headers(admin["access_token"]),
    )
    assert banned.status_code == 200
    assert banned.json()["status"] == "banned"
    login = client.post(
        "/api/v1/auth/login", json={"email": user["_payload"]["email"], "password": user["password"]}
    )
    assert login.status_code == 403
    assert "banned" in login.json()["error"]["message"].lower()


def test_admin_cannot_moderate_self(client, admin):
    response = client.post(
        f"/api/v1/admin/users/{admin['user']['id']}/ban",
        json={"reason": "Testing"},
        headers=auth_headers(admin["access_token"]),
    )
    assert response.status_code == 422


def test_stats_and_audit_logs(client, admin, user, db):
    stats = client.get("/api/v1/admin/stats", headers=auth_headers(admin["access_token"])).json()
    assert stats["total_users"] == 2
    assert stats["new_users_7d"] == 2
    assert stats["active_users_30d"] >= 1
    assert stats["media_storage_bytes"] == 0

    client.post(
        f"/api/v1/admin/users/{user['user']['id']}/suspend",
        json={"reason": "Policy check"},
        headers=auth_headers(admin["access_token"]),
    )
    logs = client.get("/api/v1/admin/audit-logs", headers=auth_headers(admin["access_token"])).json()
    actions = [item["action"] for item in logs["items"]]
    assert "admin.user_suspended" in actions
    assert "auth.register" in actions

    db.expire_all()
    entries = list(db.scalars(select(AuditLog)))
    assert any(entry.action == "admin.user_suspended" and entry.metadata_json["reason"] == "Policy check" for entry in entries)


def test_admin_user_filter_by_status(client, admin, user):
    client.post(
        f"/api/v1/admin/users/{user['user']['id']}/suspend",
        json={"reason": "Spam"},
        headers=auth_headers(admin["access_token"]),
    )
    suspended = client.get(
        "/api/v1/admin/users?status=suspended", headers=auth_headers(admin["access_token"])
    ).json()
    assert suspended["total"] == 1
    assert suspended["items"][0]["id"] == user["user"]["id"]


def test_a_user_detail_counts_what_that_account_did(client, db, user, second_user):
    staff = register_user(client)
    make_admin(db, staff["user"]["id"])
    post = client.post(
        "/api/v1/posts", json={"body": "a post from this account"}, headers=auth_headers(user["access_token"])
    ).json()
    client.post(
        f"/api/v1/posts/{post['id']}/comments",
        json={"body": "and a comment"},
        headers=auth_headers(user["access_token"]),
    )
    client.put(
        f"/api/v1/posts/{post['id']}/reaction",
        json={"kind": "like"},
        headers=auth_headers(second_user["access_token"]),
    )
    client.post(
        "/api/v1/reports",
        json={"target_type": "user", "target_id": user["user"]["id"], "reason": "spam"},
        headers=auth_headers(second_user["access_token"]),
    )

    # A sign-in on record, so the history in the detail is a history and not an empty list.
    client.post("/api/v1/auth/login", json={"email": user["user"]["email"], "password": user["password"]})

    detail = client.get(f"/api/v1/admin/users/{user['user']['id']}", headers=auth_headers(staff["access_token"]))

    assert detail.status_code == 200, detail.text
    body = detail.json()
    assert body["username"] == user["user"]["username"]
    assert body["posts"] == 1
    assert body["comments"] == 1
    assert body["reports_against"] == 1
    assert body["reports_filed"] == 0
    assert body["has_password"] is True
    assert body["active_sessions"] >= 1
    assert body["recent_logins"], "a registered account has at least one sign-in on record"
    assert body["recent_logins"][0]["success"] is True


def test_a_user_detail_is_closed_to_everyone_else(client, user, second_user):
    response = client.get(f"/api/v1/admin/users/{user['user']['id']}", headers=auth_headers(second_user["access_token"]))
    assert response.status_code == 403


def test_an_unknown_account_is_a_404(client, db, user):
    staff = register_user(client)
    make_admin(db, staff["user"]["id"])
    missing = "00000000-0000-0000-0000-000000000000"
    response = client.get(f"/api/v1/admin/users/{missing}", headers=auth_headers(staff["access_token"]))
    assert response.status_code == 404


def test_a_user_detail_lists_the_decisions_taken_on_the_account(client, db, user, second_user):
    """A decision on an account has to be visible on that account, not only in the history."""
    from app.models import ModerationAction
    from app.models.enums import ModerationActionKind, ReportTarget

    staff = register_user(client)
    make_admin(db, staff["user"]["id"])
    db.add(
        ModerationAction(
            moderator_id=staff["user"]["id"],
            report_id=None,
            target_type=ReportTarget.USER,
            target_id=user["user"]["id"],
            action=ModerationActionKind.SUSPEND_USER,
            note="a warning about the display name",
        )
    )
    db.commit()

    detail = client.get(f"/api/v1/admin/users/{user['user']['id']}", headers=auth_headers(staff["access_token"]))

    assert detail.status_code == 200, detail.text
    actions = detail.json()["recent_actions"]
    assert actions and actions[0]["action"] == "suspend_user"
    assert actions[0]["note"] == "a warning about the display name"
    assert actions[0]["moderator_username"] == staff["user"]["username"]
