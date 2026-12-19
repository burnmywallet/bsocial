"""The sticker catalogue and posts that carry one."""

from __future__ import annotations

from tests.conftest import auth_headers, png_bytes


def _post(client, account, **overrides) -> dict:
    payload = {"body": "Hello world", "visibility": "public", **overrides}
    response = client.post("/api/v1/posts", json=payload, headers=auth_headers(account["access_token"]))
    assert response.status_code == 201, response.text
    return response.json()


def test_catalogue_lists_the_curated_set(client):
    response = client.get("/api/v1/stickers")
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["set"] == "fluent-color/v1"
    assert body["licence"] == "MIT"
    assert "fluentui-emoji" in body["source"]
    items = body["items"]
    assert len(items) == 120
    for item in items:
        assert item["url"] == f"/stickers/{body['set']}/{item['id']}.svg"
        assert item["name"] and item["group"]
    ordered = sorted(items, key=lambda item: (item["group"], item["name"]))
    assert [item["id"] for item in items] == [item["id"] for item in ordered]
    assert len({item["id"] for item in items}) == len(items)


def test_a_post_carries_a_sticker(client, user):
    sticker = client.get("/api/v1/stickers").json()["items"][0]
    post = _post(client, user, body="look", sticker_id=sticker["id"])
    assert post["sticker"] == sticker

    fetched = client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(user["access_token"])).json()
    assert fetched["sticker"]["id"] == sticker["id"]
    assert fetched["sticker"]["url"].endswith(f"{sticker['id']}.svg")

    feed = client.get("/api/v1/feed?scope=discover", headers=auth_headers(user["access_token"])).json()
    card = next(item for item in feed["items"] if item["id"] == post["id"])
    assert card["sticker"]["id"] == sticker["id"]


def test_a_sticker_alone_is_a_post(client, user):
    sticker = client.get("/api/v1/stickers").json()["items"][0]
    post = _post(client, user, body="", sticker_id=sticker["id"])
    assert post["body"] == ""
    assert post["sticker"]["id"] == sticker["id"]


def test_a_post_without_words_or_a_sticker_is_rejected(client, user):
    response = client.post(
        "/api/v1/posts", json={"body": "   ", "visibility": "public"}, headers=auth_headers(user["access_token"])
    )
    assert response.status_code == 422


def test_an_unknown_sticker_is_rejected(client, user):
    response = client.post(
        "/api/v1/posts",
        json={"body": "hi", "visibility": "public", "sticker_id": "not-a-sticker"},
        headers=auth_headers(user["access_token"]),
    )
    assert response.status_code == 422


def test_a_sticker_and_an_attachment_cannot_ride_together(client, user):
    sticker = client.get("/api/v1/stickers").json()["items"][0]
    upload = client.post(
        "/api/v1/media/attachments",
        files={"file": ("photo.png", png_bytes(), "image/png")},
        headers=auth_headers(user["access_token"]),
    )
    assert upload.status_code == 201, upload.text
    response = client.post(
        "/api/v1/posts",
        json={
            "body": "both",
            "visibility": "public",
            "sticker_id": sticker["id"],
            "media_ids": [upload.json()["id"]],
        },
        headers=auth_headers(user["access_token"]),
    )
    assert response.status_code == 422


def test_a_sticker_post_keeps_its_sticker_when_the_body_is_edited(client, user):
    sticker = client.get("/api/v1/stickers").json()["items"][0]
    post = _post(client, user, body="", sticker_id=sticker["id"])
    edited = client.patch(
        f"/api/v1/posts/{post['id']}",
        json={"body": "now with words"},
        headers=auth_headers(user["access_token"]),
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["sticker"]["id"] == sticker["id"]
