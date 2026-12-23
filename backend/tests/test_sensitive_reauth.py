"""The second password check in front of the actions staff cannot take back."""

from __future__ import annotations

import uuid

from tests.conftest import auth_headers, make_admin, register_user

SETTING = "require_reauth_for_sensitive_actions"


def _enable(db, actor_id) -> None:
    from app.services import platform_settings

    platform_settings.update(db, {SETTING: True}, actor_id=uuid.UUID(str(actor_id)))
    db.commit()


def _reauth_headers(client, account, **extra) -> dict[str, str]:
    response = client.post(
        "/api/v1/auth/reauth",
        json={"password": account["password"]},
        headers=auth_headers(account["access_token"]),
    )
    assert response.status_code == 200, response.text
    return {**auth_headers(account["access_token"]), "x-reauth-token": response.json()["reauth_token"], **extra}


def _report_to_resolve(client, user, reporter):
    post = client.post(
        "/api/v1/posts",
        json={"body": "content that will be removed", "visibility": "public"},
        headers=auth_headers(user["access_token"]),
    ).json()
    report = client.post(
        "/api/v1/reports",
        json={"target_type": "post", "target_id": post["id"], "reason": "spam"},
        headers=auth_headers(reporter["access_token"]),
    ).json()
    return post, report


def test_the_gate_is_off_until_an_admin_turns_it_on(client, db, user, second_user):
    post, report = _report_to_resolve(client, user, second_user)
    staff = register_user(client)
    make_admin(db, staff["user"]["id"])
    resolved = client.post(
        f"/api/v1/moderation/reports/{report['id']}/resolve",
        json={"action": "remove_content"},
        headers=auth_headers(staff["access_token"]),
    )
    assert resolved.status_code == 200, resolved.text
    assert resolved.json()["target_state"] == "removed"


def test_with_the_gate_on_a_sensitive_action_without_a_confirmation_is_refused(
    client, db, user, second_user
):
    staff = register_user(client)
    make_admin(db, staff["user"]["id"])
    _enable(db, staff["user"]["id"])
    post, report = _report_to_resolve(client, user, second_user)

    refused = client.post(
        f"/api/v1/moderation/reports/{report['id']}/resolve",
        json={"action": "remove_content"},
        headers=auth_headers(staff["access_token"]),
    )
    assert refused.status_code == 403, refused.text
    assert refused.json()["error"]["code"] == "reauth_required"
    # and nothing happened: the post is still there for its author
    assert client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(user["access_token"])).status_code == 200


def test_the_confirmation_lets_the_action_through(client, db, user, second_user):
    staff = register_user(client)
    make_admin(db, staff["user"]["id"])
    _enable(db, staff["user"]["id"])
    post, report = _report_to_resolve(client, user, second_user)

    resolved = client.post(
        f"/api/v1/moderation/reports/{report['id']}/resolve",
        json={"action": "remove_content"},
        headers=_reauth_headers(client, staff),
    )
    assert resolved.status_code == 200, resolved.text
    assert resolved.json()["target_state"] == "removed"
    assert client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(user["access_token"])).status_code == 404


def test_a_wrong_password_earns_no_confirmation(client, user):
    wrong = client.post(
        "/api/v1/auth/reauth",
        json={"password": "not-the-password"},
        headers=auth_headers(user["access_token"]),
    )
    assert wrong.status_code == 401, wrong.text
    assert "reauth_token" not in wrong.text


def test_suspending_an_account_asks_for_the_password_too(client, db, user):
    staff = register_user(client)
    make_admin(db, staff["user"]["id"])
    _enable(db, staff["user"]["id"])

    refused = client.post(
        f"/api/v1/admin/users/{user['user']['id']}/suspend",
        json={"reason": "abuse", "days": 3},
        headers=auth_headers(staff["access_token"]),
    )
    assert refused.status_code == 403, refused.text
    assert refused.json()["error"]["code"] == "reauth_required"

    allowed = client.post(
        f"/api/v1/admin/users/{user['user']['id']}/suspend",
        json={"reason": "abuse", "days": 3},
        headers=_reauth_headers(client, staff),
    )
    assert allowed.status_code == 200, allowed.text
    assert allowed.json()["status"] == "suspended"


def test_a_confirmation_minted_for_one_account_does_not_work_for_another(client, db, user, second_user):
    staff = register_user(client)
    make_admin(db, staff["user"]["id"])
    _enable(db, staff["user"]["id"])
    other_staff = register_user(client)
    make_admin(db, other_staff["user"]["id"])
    stolen = _reauth_headers(client, other_staff)

    refused = client.post(
        f"/api/v1/admin/users/{user['user']['id']}/ban",
        json={"reason": "abuse"},
        headers={**auth_headers(staff["access_token"]), "x-reauth-token": stolen["x-reauth-token"]},
    )
    assert refused.status_code == 403, refused.text
    assert refused.json()["error"]["code"] == "reauth_required"


def test_an_expired_confirmation_is_refused(client, db, user):
    from app.api.deps_sensitive import REAUTH_TYPE
    from app.core.security import encode_jwt

    staff = register_user(client)
    make_admin(db, staff["user"]["id"])
    _enable(db, staff["user"]["id"])
    expired = encode_jwt({"sub": staff["user"]["id"], "typ": REAUTH_TYPE}, ttl_seconds=-30)

    refused = client.post(
        f"/api/v1/admin/users/{user['user']['id']}/ban",
        json={"reason": "abuse"},
        headers={**auth_headers(staff["access_token"]), "x-reauth-token": expired},
    )
    assert refused.status_code == 401, refused.text


def test_a_confirmation_is_not_a_session_token(client, user):
    confirmed = client.post(
        "/api/v1/auth/reauth",
        json={"password": user["password"]},
        headers=auth_headers(user["access_token"]),
    ).json()["reauth_token"]
    # The reauth token says "proved just now"; it must not open the API on its own.
    assert client.get("/api/v1/me", headers=auth_headers(confirmed)).status_code == 401


def test_the_confirmation_does_not_widen_a_moderators_role(client, db, user):
    from app.models import User
    from app.models.enums import UserRole

    moderator = register_user(client)
    row = db.get(User, uuid.UUID(moderator["user"]["id"]))
    row.role = UserRole.MODERATOR
    db.commit()
    _enable(db, moderator["user"]["id"])

    refused = client.post(
        f"/api/v1/admin/users/{user['user']['id']}/suspend",
        json={"reason": "abuse"},
        headers=_reauth_headers(client, moderator),
    )
    # a moderator still cannot suspend an account, password or no password
    assert refused.status_code == 403, refused.text
    assert refused.json()["error"]["code"] == "forbidden"


def test_a_confirmation_is_recorded_in_the_audit_log(client, db, user):
    from sqlalchemy import select

    from app.models import AuditLog

    client.post(
        "/api/v1/auth/reauth",
        json={"password": user["password"]},
        headers=auth_headers(user["access_token"]),
    )
    actions = db.scalars(
        select(AuditLog.action).where(AuditLog.actor_id == uuid.UUID(user["user"]["id"]))
    ).all()
    assert "auth.reauthenticated" in actions


def test_the_setting_is_listed_for_the_dashboard(client, db, user):
    staff = register_user(client)
    make_admin(db, staff["user"]["id"])
    listed = client.get("/api/v1/admin/settings", headers=auth_headers(staff["access_token"]))
    assert listed.status_code == 200, listed.text
    keys = {item["key"] for item in listed.json()["items"]}
    assert SETTING in keys
