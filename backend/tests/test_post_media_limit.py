"""One number decides how many attachments a post may carry, for the API and the composer."""

from __future__ import annotations

from tests.conftest import auth_headers, make_admin, png_bytes, register_user


def _upload(client, account) -> str:
    response = client.post(
        "/api/v1/media/attachments",
        files={"file": ("shot.png", png_bytes(), "image/png")},
        headers=auth_headers(account["access_token"]),
    )
    assert response.status_code in (200, 201), response.text
    return response.json()["id"]


def _post(client, account, media_ids: list[str]):
    return client.post(
        "/api/v1/posts",
        json={"body": "a post with pictures", "visibility": "public", "media_ids": media_ids},
        headers=auth_headers(account["access_token"]),
    )


def test_the_default_ceiling_is_ten_and_it_is_published(client, user):
    config = client.get("/api/v1/config")
    assert config.status_code == 200, config.text
    assert config.json()["post_media_limit"] == 10


def test_a_post_over_the_ceiling_is_refused(client, db, user):
    staff = register_user(client)
    make_admin(db, staff["user"]["id"])
    client.patch(
        "/api/v1/admin/settings",
        json={"values": {"post_media_limit": 2}},
        headers=auth_headers(staff["access_token"]),
    )
    ids = [_upload(client, user) for _ in range(3)]

    refused = _post(client, user, ids)
    assert refused.status_code == 422
    assert "2 attachments" in refused.json()["error"]["message"]

    allowed = _post(client, user, ids[:2])
    assert allowed.status_code == 201, allowed.text


def test_the_ceiling_reaches_the_client_that_asks_for_it(client, db, user):
    staff = register_user(client)
    make_admin(db, staff["user"]["id"])
    client.patch(
        "/api/v1/admin/settings",
        json={"values": {"post_media_limit": 3}},
        headers=auth_headers(staff["access_token"]),
    )

    assert client.get("/api/v1/config").json()["post_media_limit"] == 3


def test_the_ceiling_cannot_be_set_above_what_the_database_shape_allows(client, db, user):
    staff = register_user(client)
    make_admin(db, staff["user"]["id"])
    response = client.patch(
        "/api/v1/admin/settings",
        json={"values": {"post_media_limit": 40}},
        headers=auth_headers(staff["access_token"]),
    )
    assert response.status_code == 422
