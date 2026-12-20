"""Posts, feed, reactions and comments - including the visibility matrix."""

from __future__ import annotations

import uuid

from tests.conftest import auth_headers, png_bytes, register_user


def _post(client, account, **overrides) -> dict:
    payload = {"body": "Hello world", "visibility": "public", **overrides}
    response = client.post("/api/v1/posts", json=payload, headers=auth_headers(account["access_token"]))
    assert response.status_code == 201, response.text
    return response.json()


def _follow(client, follower, target_username: str) -> None:
    response = client.post(
        f"/api/v1/users/{target_username}/follow", headers=auth_headers(follower["access_token"])
    )
    assert response.status_code == 200, response.text


def _set_private_profile(client, db, account) -> None:
    response = client.patch(
        "/api/v1/me/profile",
        json={"visibility": "private"},
        headers=auth_headers(account["access_token"]),
    )
    assert response.status_code == 200, response.text


# ------------------------------------------------------------------------ creating
def test_create_post_requires_authentication(client):
    response = client.post("/api/v1/posts", json={"body": "hi"})
    assert response.status_code == 401


def test_create_post_returns_author_and_body(client, user):
    post = _post(client, user, body="  First post  ")
    assert post["body"] == "First post"
    assert post["author"]["username"] == user["user"]["username"]
    assert post["visibility"] == "public"
    assert post["reaction_count"] == 0
    assert post["comment_count"] == 0
    assert post["can_edit"] is True and post["can_delete"] is True


def test_blank_body_is_rejected(client, user):
    response = client.post(
        "/api/v1/posts", json={"body": "   "}, headers=auth_headers(user["access_token"])
    )
    assert response.status_code == 422


def test_link_must_be_http(client, user):
    response = client.post(
        "/api/v1/posts",
        json={"body": "x", "link_url": "javascript:alert(1)"},
        headers=auth_headers(user["access_token"]),
    )
    assert response.status_code == 422


def test_cannot_attach_someone_elses_media(client, user, second_user):
    upload = client.post(
        "/api/v1/me/avatar",
        files={"file": ("a.png", png_bytes(), "image/png")},
        headers=auth_headers(second_user["access_token"]),
    )
    assert upload.status_code == 200, upload.text
    media_id = upload.json()["profile"]["avatar"]["id"]
    response = client.post(
        "/api/v1/posts",
        json={"body": "x", "media_ids": [media_id]},
        headers=auth_headers(user["access_token"]),
    )
    assert response.status_code == 422


# --------------------------------------------------------------------- visibility
def test_public_post_is_visible_to_anonymous_and_strangers(client, user, second_user):
    post = _post(client, user, visibility="public")
    anonymous = client.get(f"/api/v1/posts/{post['id']}")
    assert anonymous.status_code == 200
    stranger = client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(second_user["access_token"]))
    assert stranger.status_code == 200


def test_followers_only_post_hides_from_strangers_and_shows_to_followers(client, user, second_user):
    _follow(client, second_user, user["user"]["username"])
    post = _post(client, user, visibility="followers")

    stranger = register_user(client, display_name="Stranger")
    assert client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(stranger["access_token"])).status_code == 404
    assert client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(second_user["access_token"])).status_code == 200


def test_private_post_is_only_for_the_author(client, user, second_user):
    _follow(client, second_user, user["user"]["username"])
    post = _post(client, user, visibility="private")
    assert client.get(f"/api/v1/posts/{post['id']}").status_code == 404
    assert client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(second_user["access_token"])).status_code == 404
    assert client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(user["access_token"])).status_code == 200


def test_private_profile_hides_public_posts_from_outsiders(client, db, user, second_user):
    _set_private_profile(client, db, user)
    post = _post(client, user, visibility="public")
    assert client.get(f"/api/v1/posts/{post['id']}").status_code == 404
    assert client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(second_user["access_token"])).status_code == 404


def test_blocked_viewer_cannot_read_public_post(client, user, second_user):
    post = _post(client, user, visibility="public")
    blocked = client.post(
        f"/api/v1/users/{user['user']['username']}/block", headers=auth_headers(second_user["access_token"])
    )
    assert blocked.status_code == 200, blocked.text
    assert client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(second_user["access_token"])).status_code == 404


def test_deleted_post_is_gone_everywhere(client, user):
    post = _post(client, user)
    deleted = client.delete(f"/api/v1/posts/{post['id']}", headers=auth_headers(user["access_token"]))
    assert deleted.status_code == 200
    assert client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(user["access_token"])).status_code == 404
    feed = client.get("/api/v1/feed", headers=auth_headers(user["access_token"]))
    assert feed.status_code == 200
    assert all(item["id"] != post["id"] for item in feed.json()["items"])


# ------------------------------------------------------------------------- editing
def test_author_can_edit_and_edit_is_marked(client, user):
    post = _post(client, user)
    response = client.patch(
        f"/api/v1/posts/{post['id']}", json={"body": "edited"}, headers=auth_headers(user["access_token"])
    )
    assert response.status_code == 200, response.text
    assert response.json()["body"] == "edited"
    assert response.json()["edited_at"] is not None


def test_stranger_cannot_edit_or_delete(client, user, second_user):
    post = _post(client, user)
    headers = auth_headers(second_user["access_token"])
    assert client.patch(f"/api/v1/posts/{post['id']}", json={"body": "no"}, headers=headers).status_code == 403
    assert client.delete(f"/api/v1/posts/{post['id']}", headers=headers).status_code == 403


# ---------------------------------------------------------------------------- feed
def test_following_feed_has_own_and_followed_posts_only(client, user, second_user):
    mine = _post(client, user, body="mine")
    theirs = _post(client, second_user, body="theirs")
    _follow(client, user, second_user["user"]["username"])

    feed = client.get("/api/v1/feed", headers=auth_headers(user["access_token"]))
    assert feed.status_code == 200
    ids = [item["id"] for item in feed.json()["items"]]
    assert mine["id"] in ids and theirs["id"] in ids


def test_following_feed_excludes_unfollowed_authors(client, user, second_user):
    _post(client, second_user, body="not followed")
    feed = client.get("/api/v1/feed", headers=auth_headers(user["access_token"]))
    assert feed.json()["items"] == []


def test_discover_feed_is_public_only(client, user, second_user):
    public = _post(client, second_user, visibility="public")
    hidden = _post(client, second_user, visibility="followers")
    feed = client.get("/api/v1/feed?scope=discover", headers=auth_headers(user["access_token"]))
    ids = [item["id"] for item in feed.json()["items"]]
    assert public["id"] in ids
    assert hidden["id"] not in ids


def test_feed_paginates_with_cursor(client, user):
    created = [_post(client, user, body=f"post {index}") for index in range(3)]
    first = client.get("/api/v1/feed?limit=2", headers=auth_headers(user["access_token"])).json()
    assert len(first["items"]) == 2
    assert first["next_cursor"]
    second = client.get(
        f"/api/v1/feed?limit=2&cursor={first['next_cursor']}", headers=auth_headers(user["access_token"])
    ).json()
    seen = {item["id"] for item in first["items"]} | {item["id"] for item in second["items"]}
    assert {post["id"] for post in created} <= seen


def test_bad_cursor_is_a_validation_error(client, user):
    response = client.get("/api/v1/feed?cursor=not-a-cursor", headers=auth_headers(user["access_token"]))
    assert response.status_code == 422


def test_feed_requires_authentication(client):
    assert client.get("/api/v1/feed").status_code == 401


def test_user_posts_endpoint_respects_visibility(client, user, second_user):
    public = _post(client, user, visibility="public")
    private = _post(client, user, visibility="private")
    response = client.get(
        f"/api/v1/users/{user['user']['username']}/posts", headers=auth_headers(second_user["access_token"])
    )
    ids = [item["id"] for item in response.json()["items"]]
    assert public["id"] in ids and private["id"] not in ids


# ----------------------------------------------------------------------- reactions
def test_reaction_lifecycle(client, user, second_user):
    post = _post(client, user)
    headers = auth_headers(second_user["access_token"])
    added = client.put(f"/api/v1/posts/{post['id']}/reaction", json={"kind": "love"}, headers=headers)
    assert added.status_code == 200, added.text
    assert added.json() == {
        "reaction_count": 1,
        "my_reaction": "love",
        "reaction_counts": {"love": 1},
    }

    changed = client.put(f"/api/v1/posts/{post['id']}/reaction", json={"kind": "like"}, headers=headers)
    assert changed.json() == {
        "reaction_count": 1,
        "my_reaction": "like",
        "reaction_counts": {"like": 1},
    }

    removed = client.delete(f"/api/v1/posts/{post['id']}/reaction", headers=headers)
    assert removed.status_code == 200
    assert removed.json() == {"reaction_count": 0, "my_reaction": None, "reaction_counts": {}}


def test_reactions_are_tallied_per_kind(client, user, second_user):
    post = _post(client, user)
    second = auth_headers(second_user["access_token"])
    third = register_user(client)
    third_headers = auth_headers(third["access_token"])

    client.put(f"/api/v1/posts/{post['id']}/reaction", json={"kind": "love"}, headers=second)
    summary = client.put(
        f"/api/v1/posts/{post['id']}/reaction", json={"kind": "love"}, headers=third_headers
    ).json()
    assert summary["reaction_counts"] == {"love": 2}
    assert summary["reaction_count"] == 2

    # A different kind is its own tally, and changing a reaction moves it.
    summary = client.put(
        f"/api/v1/posts/{post['id']}/reaction", json={"kind": "haha"}, headers=third_headers
    ).json()
    assert summary["reaction_counts"] == {"love": 1, "haha": 1}
    assert summary["reaction_count"] == 2

    # The feed carries the tallies too, so a post renders without a second request.
    feed = client.get("/api/v1/feed?scope=discover", headers=second).json()
    card = next(item for item in feed["items"] if item["id"] == post["id"])
    assert card["reaction_counts"] == {"love": 1, "haha": 1}
    assert card["reaction_count"] == 2
    assert card["my_reaction"] == "love"


def test_removing_a_missing_reaction_is_404(client, user, second_user):
    post = _post(client, user)
    response = client.delete(
        f"/api/v1/posts/{post['id']}/reaction", headers=auth_headers(second_user["access_token"])
    )
    assert response.status_code == 404


def test_cannot_react_to_an_invisible_post(client, user, second_user):
    post = _post(client, user, visibility="private")
    response = client.put(
        f"/api/v1/posts/{post['id']}/reaction",
        json={"kind": "like"},
        headers=auth_headers(second_user["access_token"]),
    )
    assert response.status_code == 404


# ------------------------------------------------------------------------ comments
def test_comment_lifecycle_and_counts(client, user, second_user):
    post = _post(client, user)
    headers = auth_headers(second_user["access_token"])
    created = client.post(f"/api/v1/posts/{post['id']}/comments", json={"body": "nice"}, headers=headers)
    assert created.status_code == 201, created.text
    comment = created.json()
    assert comment["body"] == "nice"
    assert comment["can_edit"] is True

    listing = client.get(f"/api/v1/posts/{post['id']}/comments")
    assert listing.status_code == 200
    assert [item["id"] for item in listing.json()["items"]] == [comment["id"]]

    fetched = client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(user["access_token"]))
    assert fetched.json()["comment_count"] == 1

    edited = client.patch(f"/api/v1/comments/{comment['id']}", json={"body": "nicer"}, headers=headers)
    assert edited.status_code == 200 and edited.json()["edited_at"] is not None

    deleted = client.delete(f"/api/v1/comments/{comment['id']}", headers=headers)
    assert deleted.status_code == 200
    assert client.get(f"/api/v1/posts/{post['id']}/comments").json()["items"] == []


def test_nested_reply_must_belong_to_the_same_post(client, user, second_user):
    first = _post(client, user, body="one")
    second = _post(client, user, body="two")
    headers = auth_headers(second_user["access_token"])
    parent = client.post(f"/api/v1/posts/{first['id']}/comments", json={"body": "parent"}, headers=headers).json()

    ok = client.post(
        f"/api/v1/posts/{first['id']}/comments", json={"body": "reply", "parent_id": parent["id"]}, headers=headers
    )
    assert ok.status_code == 201

    crossed = client.post(
        f"/api/v1/posts/{second['id']}/comments", json={"body": "wrong", "parent_id": parent["id"]}, headers=headers
    )
    assert crossed.status_code == 422


def test_only_author_or_staff_can_edit_a_comment(client, user, second_user):
    post = _post(client, user)
    comment = client.post(
        f"/api/v1/posts/{post['id']}/comments",
        json={"body": "mine"},
        headers=auth_headers(user["access_token"]),
    ).json()
    response = client.patch(
        f"/api/v1/comments/{comment['id']}", json={"body": "hijack"}, headers=auth_headers(second_user["access_token"])
    )
    assert response.status_code == 403


def test_comment_on_invisible_post_is_404(client, user, second_user):
    post = _post(client, user, visibility="private")
    response = client.post(
        f"/api/v1/posts/{post['id']}/comments",
        json={"body": "hello"},
        headers=auth_headers(second_user["access_token"]),
    )
    assert response.status_code == 404


def test_comment_reactions(client, user, second_user):
    post = _post(client, user)
    comment = client.post(
        f"/api/v1/posts/{post['id']}/comments", json={"body": "hey"}, headers=auth_headers(user["access_token"])
    ).json()
    headers = auth_headers(second_user["access_token"])
    added = client.put(f"/api/v1/comments/{comment['id']}/reaction", json={"kind": "like"}, headers=headers)
    assert added.status_code == 200
    assert added.json()["reaction_count"] == 1
    listing = client.get(f"/api/v1/posts/{post['id']}/comments", headers=headers).json()
    assert listing["items"][0]["reaction_count"] == 1
    assert listing["items"][0]["my_reaction"] == "like"


def test_comment_reactions_are_tallied_per_kind(client, user, second_user):
    post = _post(client, user)
    comment = client.post(
        f"/api/v1/posts/{post['id']}/comments", json={"body": "hey"}, headers=auth_headers(user["access_token"])
    ).json()
    second = auth_headers(second_user["access_token"])
    third = register_user(client)
    third_headers = auth_headers(third["access_token"])

    client.put(f"/api/v1/comments/{comment['id']}/reaction", json={"kind": "love"}, headers=second)
    summary = client.put(
        f"/api/v1/comments/{comment['id']}/reaction", json={"kind": "love"}, headers=third_headers
    ).json()
    assert summary["reaction_counts"] == {"love": 2}
    assert summary["reaction_count"] == 2

    # A different kind is its own tally, and changing a reaction moves it.
    summary = client.put(
        f"/api/v1/comments/{comment['id']}/reaction", json={"kind": "haha"}, headers=third_headers
    ).json()
    assert summary["reaction_counts"] == {"love": 1, "haha": 1}
    assert summary["reaction_count"] == 2

    # The comment listing carries the tallies and the viewer's own pick, so a thread
    # renders without a request per comment.
    listing = client.get(f"/api/v1/posts/{post['id']}/comments", headers=second).json()
    card = listing["items"][0]
    assert card["reaction_counts"] == {"love": 1, "haha": 1}
    assert card["reaction_count"] == 2
    assert card["my_reaction"] == "love"

    # Comment reactions are their own target: the post's tallies stay untouched.
    feed = client.get("/api/v1/feed?scope=discover", headers=second).json()
    post_card = next(item for item in feed["items"] if item["id"] == post["id"])
    assert post_card["reaction_counts"] == {}
    assert post_card["reaction_count"] == 0
    assert post_card["my_reaction"] is None


# -------------------------------------------------------------------- save / hide
def test_save_and_unsave(client, user, second_user):
    post = _post(client, user, visibility="public")
    headers = auth_headers(second_user["access_token"])
    assert client.post(f"/api/v1/posts/{post['id']}/save", headers=headers).status_code == 201
    assert client.post(f"/api/v1/posts/{post['id']}/save", headers=headers).status_code == 409
    saved = client.get("/api/v1/feed/saved", headers=headers).json()
    assert [item["id"] for item in saved["items"]] == [post["id"]]
    assert client.delete(f"/api/v1/posts/{post['id']}/save", headers=headers).status_code == 200
    assert client.get("/api/v1/feed/saved", headers=headers).json()["items"] == []


def test_hidden_post_leaves_the_feed(client, user, second_user):
    post = _post(client, second_user, visibility="public")
    headers = auth_headers(user["access_token"])
    assert post["id"] in [item["id"] for item in client.get("/api/v1/feed?scope=discover", headers=headers).json()["items"]]
    assert client.post(f"/api/v1/posts/{post['id']}/hide", headers=headers).status_code == 201
    assert post["id"] not in [
        item["id"] for item in client.get("/api/v1/feed?scope=discover", headers=headers).json()["items"]
    ]


def test_unknown_post_is_404(client, user):
    response = client.get(f"/api/v1/posts/{uuid.uuid4()}", headers=auth_headers(user["access_token"]))
    assert response.status_code == 404


# ------------------------------------------------------------------- profile count
def test_profile_post_count_follows_visibility(client, user, second_user):
    _post(client, user, visibility="public")
    _post(client, user, visibility="public")
    _post(client, user, visibility="private")
    _post(client, user, visibility="followers")

    own = client.get(f"/api/v1/users/{user['user']['username']}", headers=auth_headers(user["access_token"]))
    assert own.json()["posts_count"] == 4

    stranger = client.get(f"/api/v1/users/{user['user']['username']}", headers=auth_headers(second_user["access_token"]))
    assert stranger.json()["posts_count"] == 2

    _follow(client, second_user, user["user"]["username"])
    follower = client.get(f"/api/v1/users/{user['user']['username']}", headers=auth_headers(second_user["access_token"]))
    assert follower.json()["posts_count"] == 3


def test_private_profile_reports_no_posts_to_outsiders(client, db, user, second_user):
    _post(client, user, visibility="public")
    _set_private_profile(client, db, user)
    outsider = client.get(f"/api/v1/users/{user['user']['username']}", headers=auth_headers(second_user["access_token"]))
    assert outsider.json()["posts_count"] == 0


# ------------------------------------------------------------------ post media
def _upload(client, account, data: bytes, name: str = "photo.png", mime: str = "image/png"):
    return client.post(
        "/api/v1/media/attachments",
        files={"file": (name, data, mime)},
        headers=auth_headers(account["access_token"]),
    )


def test_attachment_upload_and_attach_to_post(client, user):
    upload = _upload(client, user, png_bytes())
    assert upload.status_code == 201, upload.text
    media = upload.json()
    assert media["kind"] == "attachment"
    assert media["url"].startswith("/api/v1/media/")

    post = _post(client, user, media_ids=[media["id"]])
    assert [item["id"] for item in post["media"]] == [media["id"]]

    feed = client.get("/api/v1/feed", headers=auth_headers(user["access_token"])).json()
    assert feed["items"][0]["media"][0]["id"] == media["id"]


def test_attachment_rejects_a_non_media_file(client, user):
    response = _upload(client, user, b"%PDF-1.7\nnot really a pdf", "notes.pdf", "application/pdf")
    assert response.status_code == 422


def test_attachment_rejects_a_fake_image_extension(client, user):
    response = _upload(client, user, b"just text pretending to be a picture", "evil.png", "image/png")
    assert response.status_code == 422


def test_attachment_upload_requires_authentication(client):
    response = client.post(
        "/api/v1/media/attachments",
        files={"file": ("photo.png", png_bytes(), "image/png")},
    )
    assert response.status_code == 401


def test_video_attachment_is_stored_by_signature(client, user):
    fake_mp4 = b"\x00\x00\x00\x18ftypmp42" + b"\x00" * 64
    response = _upload(client, user, fake_mp4, "clip.mp4", "video/mp4")
    assert response.status_code == 201, response.text
    assert response.json()["kind"] == "attachment"


def test_attachment_from_another_account_cannot_be_deleted(client, user, second_user):
    media = _upload(client, second_user, png_bytes()).json()
    response = client.delete(f"/api/v1/media/attachments/{media['id']}", headers=auth_headers(user["access_token"]))
    assert response.status_code == 404


def test_attached_file_cannot_be_deleted_while_the_post_exists(client, user):
    media = _upload(client, user, png_bytes()).json()
    _post(client, user, media_ids=[media["id"]])
    response = client.delete(f"/api/v1/media/attachments/{media['id']}", headers=auth_headers(user["access_token"]))
    assert response.status_code == 409


def test_attachment_of_a_private_post_is_not_served_to_outsiders(client, user, second_user):
    media = _upload(client, user, png_bytes()).json()
    _post(client, user, visibility="private", media_ids=[media["id"]])
    assert client.get(media["url"]).status_code == 404
    owner_view = client.get(media["url"], headers=auth_headers(user["access_token"]))
    assert owner_view.status_code == 200


def test_attachment_of_a_public_post_is_served(client, user, second_user):
    media = _upload(client, user, png_bytes()).json()
    _post(client, user, visibility="public", media_ids=[media["id"]])
    assert client.get(media["url"]).status_code == 200
