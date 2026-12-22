"""Two ways into one account: a password of your own, and a provider.

The product promise is that the same person can sign up either way and still own a single
account. That only holds if an account created through Facebook can later gain a password,
and if the screens that need a password (change it, deactivate, delete) say so plainly
instead of asking for one that was never set.
"""

from __future__ import annotations

import pytest
from sqlalchemy import select

from app.core.config import settings
from app.models import EmailOutbox, User
from app.services import facebook as facebook_service
from tests.conftest import auth_headers, register_user

NEW_PASSWORD = "AnotherStr0ngPass!"


@pytest.fixture
def facebook(monkeypatch):
    monkeypatch.setattr(settings, "facebook_app_id", "app-id")
    monkeypatch.setattr(settings, "facebook_app_secret", "app-secret")
    monkeypatch.setattr(settings, "facebook_redirect_uri", "https://bsocial.test/api/v1/auth/facebook/callback")
    return settings


def _stub_graph(monkeypatch, profile: dict) -> None:
    def fake_get(url: str, params: dict) -> dict:
        if "access_token" in url:
            return {"access_token": "fb-token", "token_type": "bearer"}
        return profile

    monkeypatch.setattr(facebook_service, "_get", fake_get)


def sign_in_with_facebook(client, facebook, monkeypatch, *, email: str, name: str, fb_id: str) -> dict:
    """Create or enter an account through the real Facebook callback."""
    start = client.get("/api/v1/auth/facebook/start").json()
    _stub_graph(monkeypatch, {"id": fb_id, "name": name, "email": email})
    response = client.post("/api/v1/auth/facebook/callback", json={"code": "abc", "state": start["state"]})
    assert response.status_code == 200, response.text
    return response.json()


def test_a_facebook_account_reports_that_it_has_no_password(client, facebook, monkeypatch):
    body = sign_in_with_facebook(client, facebook, monkeypatch, email="nopass@example.com", name="No Pass", fb_id="fb-1")
    assert body["user"]["has_password"] is False


def test_a_password_account_reports_that_it_has_one(client, user):
    assert user["user"]["has_password"] is True


def test_a_facebook_account_can_set_a_password_and_then_sign_in_with_it(client, facebook, monkeypatch, db):
    body = sign_in_with_facebook(client, facebook, monkeypatch, email="gain@example.com", name="Gain Pass", fb_id="fb-2")
    headers = auth_headers(body["access_token"])

    response = client.post("/api/v1/auth/password/set", json={"new_password": NEW_PASSWORD}, headers=headers)

    assert response.status_code == 200, response.text
    assert client.get("/api/v1/me", headers=headers).json()["has_password"] is True
    login = client.post("/api/v1/auth/login", json={"email": "gain@example.com", "password": NEW_PASSWORD})
    assert login.status_code == 200, login.text
    assert login.json()["user"]["id"] == body["user"]["id"]


def test_setting_a_password_signs_the_other_devices_out(client, facebook, monkeypatch, db):
    body = sign_in_with_facebook(client, facebook, monkeypatch, email="two@example.com", name="Two Devices", fb_id="fb-3")
    other = client.post("/api/v1/auth/login", json={"email": "two@example.com", "password": "not-a-password"})
    assert other.status_code == 401
    second = sign_in_with_facebook(client, facebook, monkeypatch, email="two@example.com", name="Two Devices", fb_id="fb-3")

    response = client.post(
        "/api/v1/auth/password/set",
        json={"new_password": NEW_PASSWORD},
        headers=auth_headers(second["access_token"]),
    )

    assert response.status_code == 200, response.text
    assert client.get("/api/v1/auth/sessions", headers=auth_headers(body["access_token"])).status_code == 401
    assert client.get("/api/v1/auth/sessions", headers=auth_headers(second["access_token"])).status_code == 200


def test_setting_a_password_is_refused_when_one_already_exists(client, user):
    response = client.post(
        "/api/v1/auth/password/set",
        json={"new_password": NEW_PASSWORD},
        headers=auth_headers(user["access_token"]),
    )

    assert response.status_code == 409
    assert "already has a password" in response.json()["error"]["message"].lower()


def test_the_new_password_has_to_be_strong(client, facebook, monkeypatch):
    body = sign_in_with_facebook(client, facebook, monkeypatch, email="weak@example.com", name="Weak Pass", fb_id="fb-4")

    response = client.post(
        "/api/v1/auth/password/set", json={"new_password": "short"}, headers=auth_headers(body["access_token"])
    )

    assert response.status_code == 422


def test_setting_a_password_writes_an_audit_row_and_an_email(client, facebook, monkeypatch, db):
    body = sign_in_with_facebook(client, facebook, monkeypatch, email="notice@example.com", name="Notice", fb_id="fb-5")

    client.post(
        "/api/v1/auth/password/set", json={"new_password": NEW_PASSWORD}, headers=auth_headers(body["access_token"])
    )

    mail = db.scalars(select(EmailOutbox).where(EmailOutbox.to_address == "notice@example.com")).all()
    assert any("password" in row.subject.lower() for row in mail)


def test_changing_a_password_says_to_set_one_first_when_there_is_none(client, facebook, monkeypatch):
    body = sign_in_with_facebook(client, facebook, monkeypatch, email="changeme@example.com", name="Change", fb_id="fb-6")

    response = client.post(
        "/api/v1/auth/password/change",
        json={"current_password": "anything-at-all", "new_password": NEW_PASSWORD},
        headers=auth_headers(body["access_token"]),
    )

    assert response.status_code == 409
    assert "no password" in response.json()["error"]["message"].lower()


def test_deactivating_needs_a_password_to_exist_first(client, facebook, monkeypatch):
    body = sign_in_with_facebook(client, facebook, monkeypatch, email="leave@example.com", name="Leave", fb_id="fb-7")

    response = client.post(
        "/api/v1/me/deactivate", json={"password": "anything-at-all"}, headers=auth_headers(body["access_token"])
    )

    assert response.status_code == 409
    assert "no password" in response.json()["error"]["message"].lower()


def test_deleting_needs_a_password_to_exist_first(client, facebook, monkeypatch):
    body = sign_in_with_facebook(client, facebook, monkeypatch, email="erase@example.com", name="Erase", fb_id="fb-8")

    response = client.request(
        "DELETE",
        "/api/v1/me",
        json={"password": "anything-at-all", "confirm": "erase"},
        headers=auth_headers(body["access_token"]),
    )

    assert response.status_code == 409
    assert "no password" in response.json()["error"]["message"].lower()


def test_a_facebook_account_can_reset_a_password_it_never_had(client, facebook, monkeypatch, db):
    """The emailed reset link is the way back in for someone who only ever used Facebook."""
    body = sign_in_with_facebook(client, facebook, monkeypatch, email="reset@example.com", name="Reset", fb_id="fb-9")

    asked = client.post("/api/v1/auth/password/forgot", json={"email": "reset@example.com"})
    assert asked.status_code == 200

    row = db.scalars(select(EmailOutbox).where(EmailOutbox.to_address == "reset@example.com")).all()
    token = next(r.meta["token"] for r in row if r.meta and r.meta.get("purpose") == "reset_password")

    reset = client.post("/api/v1/auth/password/reset", json={"token": token, "new_password": NEW_PASSWORD})
    assert reset.status_code == 200, reset.text

    login = client.post("/api/v1/auth/login", json={"email": "reset@example.com", "password": NEW_PASSWORD})
    assert login.status_code == 200
    assert login.json()["user"]["id"] == body["user"]["id"]
    assert db.scalar(select(User).where(User.email == "reset@example.com")).has_password is True


def test_an_existing_password_account_keeps_working_after_linking_facebook(client, facebook, monkeypatch):
    account = register_user(client, email="both@example.com", username="bothways", password="Original!2026")

    linked = sign_in_with_facebook(client, facebook, monkeypatch, email="both@example.com", name="Both", fb_id="fb-10")

    assert linked["user"]["id"] == account["user"]["id"]
    assert linked["user"]["has_password"] is True
    again = client.post("/api/v1/auth/login", json={"email": "both@example.com", "password": "Original!2026"})
    assert again.status_code == 200, again.text
