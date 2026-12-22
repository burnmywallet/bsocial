"""Authentication: registration, verification, login, sessions, refresh, passwords, 2FA."""

from __future__ import annotations

import pyotp
from sqlalchemy import select

from app.models import EmailOutbox
from app.models import Session as UserSession
from tests.conftest import USER_AGENT, auth_headers, register_user


def test_register_creates_account_and_session(client, db):
    body = register_user(client, email="Nadia@Example.com ", username="nadia")
    assert body["user"]["username"] == "nadia"
    assert body["user"]["email"] == "nadia@example.com"
    assert body["user"]["email_verified"] is False
    assert body["user"]["profile"]["display_name"] == "Test Person"
    assert body["access_token"]
    assert body["expires_in"] > 0

    me = client.get("/api/v1/me", headers=auth_headers(body["access_token"]))
    assert me.status_code == 200
    assert me.json()["username"] == "nadia"
    # Nothing that could be a secret, and no key that means "the password" itself. The
    # boolean that says whether one exists is fine to publish; its value is.
    assert "password" not in me.json()
    assert "password_hash" not in me.text
    assert me.json()["has_password"] is True


def test_register_rejects_duplicate_email(client, db):
    first = register_user(client, email="dup@example.com", username="dupone")
    assert first["user"]["id"]
    response = client.post(
        "/api/v1/auth/register",
        json={"email": "DUP@example.com", "username": "duptwo", "display_name": "Dup", "password": "Str0ngPassw0rd!"},
    )
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "conflict"


def test_register_rejects_duplicate_username(client):
    register_user(client, username="taken")
    response = client.post(
        "/api/v1/auth/register",
        json={"email": "other@example.com", "username": "taken", "display_name": "Other", "password": "Str0ngPassw0rd!"},
    )
    assert response.status_code == 409


def test_register_rejects_weak_password(client):
    response = client.post(
        "/api/v1/auth/register",
        json={"email": "weak@example.com", "username": "weakuser", "display_name": "Weak", "password": "password"},
    )
    assert response.status_code == 422
    assert "at least 10" in response.text or "mix" in response.text


def test_register_rejects_invalid_username(client):
    response = client.post(
        "/api/v1/auth/register",
        json={"email": "bad@example.com", "username": "Bad Name!", "display_name": "Bad", "password": "Str0ngPassw0rd!"},
    )
    assert response.status_code == 422


def test_register_queues_verification_email(client, db):
    body = register_user(client, email="verify@example.com", username="verifyme")
    db.expire_all()
    mails = list(db.scalars(select(EmailOutbox)))
    assert len(mails) == 1
    assert mails[0].to_address == "verify@example.com"
    assert "Confirm your Bsocial email" in mails[0].subject
    token = mails[0].meta["token"]
    assert token in mails[0].body

    verified = client.post("/api/v1/auth/email/verify", json={"token": token})
    assert verified.status_code == 200
    again = client.post("/api/v1/auth/email/verify", json={"token": token})
    assert again.status_code == 422

    me = client.get("/api/v1/me", headers=auth_headers(body["access_token"]))
    assert me.json()["email_verified"] is True


def test_login_success_and_me(client):
    account = register_user(client, email="login@example.com", username="loginuser")
    response = client.post(
        "/api/v1/auth/login",
        json={"email": "login@example.com", "password": account["password"]},
        headers={"user-agent": USER_AGENT},
    )
    assert response.status_code == 200
    token = response.json()["access_token"]
    assert client.get("/api/v1/me", headers=auth_headers(token)).status_code == 200


def test_login_wrong_password_returns_generic_error(client):
    register_user(client, email="wrong@example.com", username="wronguser")
    response = client.post(
        "/api/v1/auth/login", json={"email": "wrong@example.com", "password": "NotThePassword1!"}
    )
    assert response.status_code == 401
    assert response.json()["error"]["message"] == "Invalid email or password"


def test_login_locks_after_repeated_failures(client, db):
    register_user(client, email="lock@example.com", username="lockuser")
    for _ in range(5):
        client.post("/api/v1/auth/login", json={"email": "lock@example.com", "password": "Nope123456!"})
    response = client.post("/api/v1/auth/login", json={"email": "lock@example.com", "password": "Str0ngPassw0rd!"})
    assert response.status_code == 403
    assert "locked" in response.json()["error"]["message"].lower()


def test_login_history_records_attempts(client):
    account = register_user(client, email="history@example.com", username="historyuser")
    client.post("/api/v1/auth/login", json={"email": "history@example.com", "password": "Bad12345678!"})
    client.post("/api/v1/auth/login", json={"email": "history@example.com", "password": account["password"]})
    history = client.get("/api/v1/auth/login-history", headers=auth_headers(account["access_token"])).json()
    assert len(history) >= 2
    assert history[0]["success"] is True
    assert any(item["success"] is False for item in history)


def test_refresh_rotates_token(client):
    account = register_user(client)
    first = client.post("/api/v1/auth/refresh", json={}, headers={"x-csrf": "1"})
    assert first.status_code == 200
    token = first.json()["access_token"]
    assert token != account["access_token"]
    assert client.get("/api/v1/me", headers=auth_headers(token)).status_code == 200


def test_refresh_reuse_revokes_session(client, db):
    register_user(client)
    cookies = client.cookies.get("bsocial_refresh")
    assert cookies
    rotated = client.post("/api/v1/auth/refresh", json={}, headers={"x-csrf": "1"})
    assert rotated.status_code == 200

    client.cookies.clear()  # replay the rotated-away token explicitly
    replay = client.post(
        "/api/v1/auth/refresh", json={"refresh_token": cookies}, headers={"x-csrf": "1"}
    )
    assert replay.status_code == 401
    db.expire_all()
    sessions = list(db.scalars(select(UserSession)))
    assert sessions and all(session.revoked_at is not None for session in sessions)
    # the rotated access token is dead too, because the session is revoked
    assert client.get("/api/v1/me", headers=auth_headers(rotated.json()["access_token"])).status_code == 401


def test_refresh_cookie_requires_csrf_header(client):
    register_user(client)
    response = client.post("/api/v1/auth/refresh", json={})
    assert response.status_code == 401
    assert response.json()["error"]["message"] == "Missing CSRF header"


def test_logout_revokes_current_session(client):
    account = register_user(client)
    assert client.post("/api/v1/auth/logout", headers=auth_headers(account["access_token"])).status_code == 200
    assert client.get("/api/v1/me", headers=auth_headers(account["access_token"])).status_code == 401


def test_logout_all_revokes_every_session(client):
    account = register_user(client, email="many@example.com", username="manyuser")
    second = client.post(
        "/api/v1/auth/login",
        json={"email": "many@example.com", "password": account["password"]},
        headers={"user-agent": "Mozilla/5.0 (iPhone) Safari"},
    ).json()
    response = client.post("/api/v1/auth/logout-all", headers=auth_headers(second["access_token"]))
    assert response.status_code == 200
    assert client.get("/api/v1/me", headers=auth_headers(account["access_token"])).status_code == 401


def test_session_list_marks_current_and_can_revoke(client):
    account = register_user(client, email="sessions@example.com", username="sessionsuser")
    client.post(
        "/api/v1/auth/login",
        json={"email": "sessions@example.com", "password": account["password"]},
        headers={"user-agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/124.0"},
    )
    sessions = client.get("/api/v1/auth/sessions", headers=auth_headers(account["access_token"])).json()
    assert len(sessions) == 2
    current = [row for row in sessions if row["current"]]
    assert len(current) == 1
    other = next(row for row in sessions if not row["current"])
    assert other["device_name"].startswith("Chrome on Windows")
    revoked = client.delete(f"/api/v1/auth/sessions/{other['id']}", headers=auth_headers(account["access_token"]))
    assert revoked.status_code == 200
    remaining = client.get("/api/v1/auth/sessions", headers=auth_headers(account["access_token"])).json()
    assert len(remaining) == 1


def test_password_reset_flow_revokes_sessions(client, db):
    account = register_user(client, email="reset@example.com", username="resetuser")
    response = client.post("/api/v1/auth/password/forgot", json={"email": "reset@example.com"})
    assert response.status_code == 200
    db.expire_all()
    mail = db.scalars(select(EmailOutbox).order_by(EmailOutbox.created_at.desc())).first()
    token = mail.meta["token"]
    reset = client.post(
        "/api/v1/auth/password/reset", json={"token": token, "new_password": "N3wStrongPass!"}
    )
    assert reset.status_code == 200
    assert client.get("/api/v1/me", headers=auth_headers(account["access_token"])).status_code == 401
    login = client.post(
        "/api/v1/auth/login", json={"email": "reset@example.com", "password": "N3wStrongPass!"}
    )
    assert login.status_code == 200


def test_password_forgot_does_not_disclose_accounts(client, db):
    response = client.post("/api/v1/auth/password/forgot", json={"email": "nobody@example.com"})
    assert response.status_code == 200
    db.expire_all()
    assert db.scalars(select(EmailOutbox)).first() is None


def test_change_password_requires_current_password(client):
    account = register_user(client)
    bad = client.post(
        "/api/v1/auth/password/change",
        json={"current_password": "WrongPass123!", "new_password": "AnotherPass123!"},
        headers=auth_headers(account["access_token"]),
    )
    assert bad.status_code == 401
    good = client.post(
        "/api/v1/auth/password/change",
        json={"current_password": account["password"], "new_password": "AnotherPass123!"},
        headers=auth_headers(account["access_token"]),
    )
    assert good.status_code == 200
    assert client.get("/api/v1/me", headers=auth_headers(account["access_token"])).status_code == 200


def test_two_factor_setup_enable_and_login(client):
    account = register_user(client, email="twofa@example.com", username="twofauser")
    headers = auth_headers(account["access_token"])
    setup = client.post("/api/v1/auth/2fa/setup", headers=headers)
    assert setup.status_code == 200
    secret = setup.json()["secret"]
    code = pyotp.TOTP(secret).now()
    enabled = client.post("/api/v1/auth/2fa/enable", json={"code": code}, headers=headers)
    assert enabled.status_code == 200
    backup_codes = enabled.json()["codes"]
    assert len(backup_codes) == 8

    no_code = client.post("/api/v1/auth/login", json={"email": "twofa@example.com", "password": account["password"]})
    assert no_code.status_code == 401
    assert no_code.json()["error"]["code"] == "totp_required"

    with_code = client.post(
        "/api/v1/auth/login",
        json={"email": "twofa@example.com", "password": account["password"], "totp_code": pyotp.TOTP(secret).now()},
    )
    assert with_code.status_code == 200

    backup_login = client.post(
        "/api/v1/auth/login",
        json={"email": "twofa@example.com", "password": account["password"], "totp_code": backup_codes[0]},
    )
    assert backup_login.status_code == 200
    reused_backup = client.post(
        "/api/v1/auth/login",
        json={"email": "twofa@example.com", "password": account["password"], "totp_code": backup_codes[0]},
    )
    assert reused_backup.status_code == 401


def test_two_factor_disable_requires_password(client):
    account = register_user(client, email="disable2fa@example.com", username="disableuser")
    headers = auth_headers(account["access_token"])
    secret = client.post("/api/v1/auth/2fa/setup", headers=headers).json()["secret"]
    client.post("/api/v1/auth/2fa/enable", json={"code": pyotp.TOTP(secret).now()}, headers=headers)
    wrong = client.post("/api/v1/auth/2fa/disable", json={"password": "Nope12345678!"}, headers=headers)
    assert wrong.status_code == 401
    disabled = client.post(
        "/api/v1/auth/2fa/disable",
        json={"password": account["password"], "code": pyotp.TOTP(secret).now()},
        headers=headers,
    )
    assert disabled.status_code == 200
    me = client.get("/api/v1/me", headers=headers).json()
    assert me["two_factor_enabled"] is False
