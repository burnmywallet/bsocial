"""Reels: a video-only format, its stream, its interactions and its privacy.

Every test here goes through the real API and the real PostgreSQL schema.
"""

from __future__ import annotations

from tests.conftest import auth_headers, mp4_bytes, png_bytes, register_user, webm_bytes


def _upload(client, account, data: bytes, name: str = "clip.mp4", mime: str = "video/mp4") -> dict:
    response = client.post(
        "/api/v1/media/attachments",
        files={"file": (name, data, mime)},
        headers=auth_headers(account["access_token"]),
    )
    assert response.status_code == 201, response.text
    return response.json()


def _reel(client, account, media_id, **payload):
    return client.post(
        "/api/v1/reels",
        json={"media_id": media_id, **payload},
        headers=auth_headers(account["access_token"]),
    )


def _feed(client, account, **params) -> dict:
    response = client.get("/api/v1/reels", params=params, headers=auth_headers(account["access_token"]))
    assert response.status_code == 200, response.text
    return response.json()


# ------------------------------------------------------------------ creation rules
def test_video_reel_is_created_with_hashtags(client, user):
    media = _upload(client, user, mp4_bytes())
    created = _reel(client, user, media["id"], caption="  Sunset in #Alexandria #sunset #Alexandria  ")
    assert created.status_code == 201, created.text
    reel = created.json()
    assert reel["caption"] == "Sunset in #Alexandria #sunset #Alexandria"
    assert reel["hashtags"] == ["alexandria", "sunset"]
    assert reel["media"]["id"] == media["id"]
    assert reel["media"]["url"] == f"/api/v1/media/{media['id']}"
    assert reel["is_mine"] is True
    assert reel["reaction_count"] == 0 and reel["comment_count"] == 0 and reel["share_count"] == 0


def test_webm_reel_is_accepted(client, user):
    media = _upload(client, user, webm_bytes(), name="clip.webm", mime="video/webm")
    assert _reel(client, user, media["id"]).status_code == 201


def test_an_image_cannot_be_a_reel(client, user):
    media = _upload(client, user, png_bytes(), name="photo.png", mime="image/png")
    response = _reel(client, user, media["id"], caption="not a video")
    assert response.status_code == 422
    assert "MP4 or WebM" in response.text


def test_a_renamed_image_is_still_rejected(client, user):
    # The stored mime type comes from the bytes, so calling a PNG "clip.mp4" changes nothing.
    media = _upload(client, user, png_bytes(), name="clip.mp4", mime="video/mp4")
    assert _reel(client, user, media["id"]).status_code == 422


def test_someone_elses_video_cannot_be_used(client, user, second_user):
    media = _upload(client, second_user, mp4_bytes())
    assert _reel(client, user, media["id"]).status_code == 422


def test_unknown_media_id_is_rejected(client, user):
    import uuid

    assert _reel(client, user, str(uuid.uuid4())).status_code == 422


def test_caption_length_is_capped(client, user):
    media = _upload(client, user, mp4_bytes())
    assert _reel(client, user, media["id"], caption="x" * 2201).status_code == 422


def test_caption_is_optional(client, user):
    media = _upload(client, user, mp4_bytes())
    created = _reel(client, user, media["id"])
    assert created.status_code == 201
    assert created.json()["caption"] is None
    assert created.json()["hashtags"] == []


def test_a_video_cannot_back_two_reels(client, user):
    media = _upload(client, user, mp4_bytes())
    assert _reel(client, user, media["id"]).status_code == 201
    assert _reel(client, user, media["id"]).status_code == 409


# ----------------------------------------------------------------------- the stream
def test_discover_shows_public_reels_newest_first(client, user, second_user):
    first = _reel(client, user, _upload(client, user, mp4_bytes())["id"], caption="one").json()
    second = _reel(client, second_user, _upload(client, second_user, mp4_bytes())["id"], caption="two").json()
    page = _feed(client, user, scope="discover")
    ids = [item["id"] for item in page["items"]]
    assert ids.index(second["id"]) < ids.index(first["id"])


def test_following_scope_hides_people_you_do_not_follow(client, user, second_user):
    mine = _reel(client, user, _upload(client, user, mp4_bytes())["id"]).json()
    theirs = _reel(client, second_user, _upload(client, second_user, mp4_bytes())["id"]).json()
    page = _feed(client, user, scope="following")
    ids = [item["id"] for item in page["items"]]
    assert mine["id"] in ids
    assert theirs["id"] not in ids


def test_a_private_accounts_reel_is_not_public(client, user, second_user):
    headers = auth_headers(second_user["access_token"])
    client.patch("/api/v1/me/profile", json={"visibility": "private"}, headers=headers)
    media = _upload(client, second_user, mp4_bytes())
    reel = _reel(client, second_user, media["id"]).json()

    assert _feed(client, user, scope="discover")["items"] == []
    assert client.get(f"/api/v1/reels/{reel['id']}", headers=auth_headers(user["access_token"])).status_code == 404
    # and the video itself is not reachable either
    assert client.get(f"/api/v1/media/{media['id']}", headers=auth_headers(user["access_token"])).status_code == 404
    # the author still sees their own
    assert client.get(f"/api/v1/reels/{reel['id']}", headers=headers).status_code == 200


def test_followers_only_reel_is_hidden_from_strangers_but_not_followers(client, user, second_user):
    follower = second_user
    follow = client.post(
        f"/api/v1/users/{user['user']['username']}/follow", headers=auth_headers(follower["access_token"])
    )
    assert follow.status_code in (200, 201), follow.text
    # A public profile accepts a follow immediately, so there is no request to approve.

    media = _upload(client, user, mp4_bytes())
    reel = _reel(client, user, media["id"], visibility="followers").json()

    stranger = register_user(client)
    assert client.get(
        f"/api/v1/reels/{reel['id']}", headers=auth_headers(stranger["access_token"])
    ).status_code == 404
    assert client.get(
        f"/api/v1/media/{media['id']}", headers=auth_headers(stranger["access_token"])
    ).status_code == 404
    assert client.get(
        f"/api/v1/reels/{reel['id']}", headers=auth_headers(follower["access_token"])
    ).status_code == 200
    assert client.get(
        f"/api/v1/media/{media['id']}", headers=auth_headers(follower["access_token"])
    ).status_code == 200


def test_hashtag_filter_matches_whole_tags_only(client, user):
    food = _reel(client, user, _upload(client, user, mp4_bytes())["id"], caption="lunch #food").json()
    foodie = _reel(client, user, _upload(client, user, mp4_bytes())["id"], caption="trip #foodie").json()
    page = _feed(client, user, tag="food")
    ids = [item["id"] for item in page["items"]]
    assert food["id"] in ids
    assert foodie["id"] not in ids
    assert _feed(client, user, tag="#food")["items"][0]["id"] == food["id"]


# ----------------------------------------------------------------- interactions
def test_like_and_comment_reach_the_author(client, user, second_user):
    reel = _reel(client, user, _upload(client, user, mp4_bytes())["id"], caption="watch").json()
    headers = auth_headers(second_user["access_token"])

    like = client.put(f"/api/v1/reels/{reel['id']}/reaction", json={"kind": "love"}, headers=headers)
    assert like.status_code == 200, like.text
    assert like.json() == {
        "reaction_count": 1,
        "my_reaction": "love",
        "reaction_counts": {"love": 1},
    }

    comment = client.post(f"/api/v1/reels/{reel['id']}/comments", json={"body": "nice"}, headers=headers)
    assert comment.status_code == 201, comment.text
    assert comment.json()["body"] == "nice"

    refreshed = client.get(f"/api/v1/reels/{reel['id']}", headers=headers).json()
    assert refreshed["reaction_count"] == 1
    assert refreshed["comment_count"] == 1
    assert refreshed["my_reaction"] == "love"

    kinds = sorted(item["type"] for item in client.get(
        "/api/v1/notifications", headers=auth_headers(user["access_token"])
    ).json()["items"])
    assert kinds == ["comment", "reaction"]

    assert client.delete(f"/api/v1/reels/{reel['id']}/reaction", headers=headers).json() == {
        "reaction_count": 0,
        "my_reaction": None,
        "reaction_counts": {},
    }


def test_comments_are_readable_and_threaded(client, user, second_user):
    reel = _reel(client, user, _upload(client, user, mp4_bytes())["id"]).json()
    headers = auth_headers(second_user["access_token"])
    root = client.post(f"/api/v1/reels/{reel['id']}/comments", json={"body": "root"}, headers=headers).json()
    reply = client.post(
        f"/api/v1/reels/{reel['id']}/comments", json={"body": "reply", "parent_id": root["id"]}, headers=headers
    )
    assert reply.status_code == 201
    page = client.get(f"/api/v1/reels/{reel['id']}/comments", headers=headers).json()
    assert [item["body"] for item in page["items"]] == ["root", "reply"]
    assert page["items"][1]["parent_id"] == root["id"]


def test_sharing_counts_and_returns_a_link(client, user, second_user):
    reel = _reel(client, user, _upload(client, user, mp4_bytes())["id"]).json()
    response = client.post(f"/api/v1/reels/{reel['id']}/share", headers=auth_headers(second_user["access_token"]))
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["share_count"] == 1
    assert body["url"].endswith(f"/reels/{reel['id']}")


def test_a_public_reel_is_readable_without_signing_in(client, user):
    # Same rule as a public post: the profile gates it, not the session.
    reel = _reel(client, user, _upload(client, user, mp4_bytes())["id"]).json()
    response = client.get(f"/api/v1/reels/{reel['id']}")
    assert response.status_code == 200
    assert response.json()["id"] == reel["id"]


def test_an_anonymous_visitor_cannot_read_a_followers_only_reel(client, user):
    reel = _reel(client, user, _upload(client, user, mp4_bytes())["id"], visibility="followers").json()
    assert client.get(f"/api/v1/reels/{reel['id']}").status_code == 404


# ---------------------------------------------------------------------- deletion
def test_author_deletes_their_reel_and_its_video(client, user):
    media = _upload(client, user, mp4_bytes())
    reel = _reel(client, user, media["id"]).json()
    assert client.delete(f"/api/v1/reels/{reel['id']}", headers=auth_headers(user["access_token"])).status_code == 200
    assert client.get(f"/api/v1/reels/{reel['id']}", headers=auth_headers(user["access_token"])).status_code == 404
    assert client.get(f"/api/v1/media/{media['id']}", headers=auth_headers(user["access_token"])).status_code == 404
    assert _feed(client, user)["items"] == []


def test_a_stranger_cannot_delete_a_reel(client, user, second_user):
    # 403 matches how a post delete is refused; the reel itself is public, so nothing leaks.
    reel = _reel(client, user, _upload(client, user, mp4_bytes())["id"]).json()
    assert client.delete(
        f"/api/v1/reels/{reel['id']}", headers=auth_headers(second_user["access_token"])
    ).status_code == 403


def test_an_attached_reel_video_cannot_be_deleted_on_its_own(client, user):
    media = _upload(client, user, mp4_bytes())
    _reel(client, user, media["id"])
    response = client.delete(f"/api/v1/media/attachments/{media['id']}", headers=auth_headers(user["access_token"]))
    assert response.status_code == 409
