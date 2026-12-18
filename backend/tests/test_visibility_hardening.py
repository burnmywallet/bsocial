"""Adversarial checks for the three visibility holes found in review.

Each test describes the behaviour we require, and failed before the fix:

1. Media belonging to a private account must not be served to strangers.
2. Deleting an account must remove its follow and block relationships.
3. Accounts that are not ACTIVE must look like they do not exist.
"""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy import select

from app.models import Block, Follow, MediaFile, User
from tests.conftest import auth_headers, png_bytes, register_user


def _private_account_with_avatar(client, db, username: str = "hidden_acc") -> dict:
    owner = register_user(client, email=f"{username}@example.com", username=username)
    headers = auth_headers(owner["access_token"])
    client.patch("/api/v1/me/profile", json={"visibility": "private", "bio": "private bio"}, headers=headers)
    avatar = client.post(
        "/api/v1/me/avatar", files={"file": ("a.png", png_bytes(), "image/png")}, headers=headers
    ).json()["profile"]["avatar"]
    return {"owner": owner, "headers": headers, "avatar": avatar}


def _accept_follow(client, owner_headers, follower_token):
    client.post("/api/v1/users/hidden_acc/follow", headers=auth_headers(follower_token))
    pending = client.get("/api/v1/me/follow-requests", headers=owner_headers).json()
    client.post(f"/api/v1/me/follow-requests/{pending[0]['id']}/accept", headers=owner_headers)


def test_private_account_media_is_not_public(client, db):
    data = _private_account_with_avatar(client, db)
    url = data["avatar"]["url"]

    assert client.get(url).status_code == 404, "anonymous visitor must not read a private account's avatar"

    stranger = register_user(client, email="stranger2@example.com", username="stranger2")
    assert client.get(url, headers=auth_headers(stranger["access_token"])).status_code == 404

    follower = register_user(client, email="follower2@example.com", username="follower2")
    _accept_follow(client, data["headers"], follower["access_token"])
    assert client.get(url, headers=auth_headers(follower["access_token"])).status_code == 200
    assert client.get(url, headers=data["headers"]).status_code == 200

    # The relationship is what grants access, so ending it must end access too.
    client.delete("/api/v1/users/hidden_acc/follow", headers=auth_headers(follower["access_token"]))
    assert client.get(url, headers=auth_headers(follower["access_token"])).status_code == 404


def test_private_account_media_is_never_shared_cacheable(client, db):
    data = _private_account_with_avatar(client, db)
    response = client.get(data["avatar"]["url"], headers=data["headers"])
    cache_control = response.headers.get("cache-control", "")
    assert "no-store" in cache_control or "private" in cache_control
    assert "public" not in cache_control


def test_public_account_media_stays_cacheable(client):
    owner = register_user(client, email="publicpic@example.com", username="publicpic")
    headers = auth_headers(owner["access_token"])
    avatar = client.post(
        "/api/v1/me/avatar", files={"file": ("a.png", png_bytes(), "image/png")}, headers=headers
    ).json()["profile"]["avatar"]
    response = client.get(avatar["url"])
    assert response.status_code == 200
    assert "immutable" in response.headers.get("cache-control", "")


def test_media_visibility_follows_the_account_setting(client, db):
    data = _private_account_with_avatar(client, db)
    db.expire_all()
    media = db.get(MediaFile, uuid.UUID(data["avatar"]["id"]))
    assert media.visibility.value == "private", "a private account's uploads are stored as private"

    client.patch("/api/v1/me/profile", json={"visibility": "public"}, headers=data["headers"])
    db.expire_all()
    assert db.get(MediaFile, media.id).visibility.value == "public"


def test_delete_account_removes_follow_and_block_relationships(client, db):
    victim = register_user(client, email="victim@example.com", username="victim_acc")
    other = register_user(client, email="other2@example.com", username="other_acc")
    victim_headers = auth_headers(victim["access_token"])

    third = register_user(client, email="third@example.com", username="third_acc")

    client.post("/api/v1/users/other_acc/follow", headers=victim_headers)
    client.post("/api/v1/users/victim_acc/follow", headers=auth_headers(other["access_token"]))
    client.post("/api/v1/users/third_acc/block", headers=victim_headers)

    db.expire_all()
    assert len(db.scalars(select(Follow)).all()) == 2
    assert len(db.scalars(select(Block)).all()) == 1
    assert third["user"]["id"]

    deleted = client.request(
        "DELETE",
        "/api/v1/me",
        json={"password": victim["password"], "confirm": "victim_acc"},
        headers=victim_headers,
    )
    assert deleted.status_code == 200

    db.expire_all()
    victim_id = uuid.UUID(victim["user"]["id"])
    remaining_follows = db.scalars(select(Follow)).all()
    remaining_blocks = db.scalars(select(Block)).all()
    assert all(row.follower_id != victim_id and row.following_id != victim_id for row in remaining_follows)
    assert all(row.blocker_id != victim_id and row.blocked_id != victim_id for row in remaining_blocks)

    third_blocks = client.get("/api/v1/me/blocks", headers=auth_headers(third["access_token"])).json()
    assert third_blocks == []

    profile = client.get("/api/v1/users/other_acc", headers=auth_headers(other["access_token"])).json()
    assert profile["followers_count"] == 0
    assert profile["following_count"] == 0

    other_followers = client.get(
        "/api/v1/users/other_acc/followers", headers=auth_headers(other["access_token"])
    ).json()
    assert other_followers["total"] == 0
    assert all("deleted" not in item["username"] for item in other_followers["items"])


@pytest.mark.parametrize("action", ["ban", "suspend", "deactivate"])
def test_non_active_accounts_are_not_public(client, db, admin, action):
    target = register_user(client, email=f"{action}d@example.com", username=f"{action}d_acc")
    headers = auth_headers(target["access_token"])

    if action == "ban":
        client.post(
            f"/api/v1/admin/users/{target['user']['id']}/ban",
            json={"reason": "Policy"},
            headers=auth_headers(admin["access_token"]),
        )
    elif action == "suspend":
        client.post(
            f"/api/v1/admin/users/{target['user']['id']}/suspend",
            json={"reason": "Policy", "days": 5},
            headers=auth_headers(admin["access_token"]),
        )
    else:
        client.post("/api/v1/me/deactivate", json={"password": target["password"]}, headers=headers)

    assert client.get(f"/api/v1/users/{target['user']['username']}").status_code == 404
    viewer = register_user(client, email=f"viewer{action}@example.com", username=f"viewer{action}")
    assert (
        client.get(
            f"/api/v1/users/{target['user']['username']}", headers=auth_headers(viewer["access_token"])
        ).status_code
        == 404
    )
    assert client.get(f"/api/v1/users/{target['user']['username']}/followers").status_code == 404

    # Administrators still need to see the account to moderate it.
    as_admin = client.get(
        f"/api/v1/users/{target['user']['username']}", headers=auth_headers(admin["access_token"])
    )
    assert as_admin.status_code == 200


def test_banned_account_cannot_be_followed(client, db, admin):
    target = register_user(client, email="banned2@example.com", username="banned2_acc")
    client.post(
        f"/api/v1/admin/users/{target['user']['id']}/ban",
        json={"reason": "Policy"},
        headers=auth_headers(admin["access_token"]),
    )
    follower = register_user(client, email="wannabe@example.com", username="wannabe_acc")
    response = client.post(
        "/api/v1/users/banned2_acc/follow", headers=auth_headers(follower["access_token"])
    )
    assert response.status_code == 404


def test_deleted_account_username_is_not_reusable(client, db):
    account = register_user(client, email="gone2@example.com", username="gone2_acc")
    client.request(
        "DELETE",
        "/api/v1/me",
        json={"password": account["password"], "confirm": "gone2_acc"},
        headers=auth_headers(account["access_token"]),
    )
    db.expire_all()
    row = db.get(User, uuid.UUID(account["user"]["id"]))
    assert row.username.startswith("deleted_")
    assert client.get("/api/v1/users/gone2_acc").status_code == 404
