"""A page publishing: a post, a reel and a story, and who may do it.

Every test goes through the real API and the real PostgreSQL schema.
"""

from __future__ import annotations

from tests.conftest import auth_headers, mp4_bytes, png_bytes


def _page(client, account, name: str = "Nile Coffee Roasters") -> dict:
    created = client.post(
        "/api/v1/pages",
        json={"name": name, "category": "business"},
        headers=auth_headers(account["access_token"]),
    )
    assert created.status_code == 201, created.text
    return created.json()


def _follow(client, account, page_id) -> None:
    followed = client.post(f"/api/v1/pages/{page_id}/follow", headers=auth_headers(account["access_token"]))
    assert followed.status_code == 200, followed.text


def _upload(client, account, data: bytes, name: str = "clip.mp4", mime: str = "video/mp4") -> dict:
    response = client.post(
        "/api/v1/media/attachments",
        files={"file": (name, data, mime)},
        headers=auth_headers(account["access_token"]),
    )
    assert response.status_code == 201, response.text
    return response.json()


def _page_reel(client, account, page_id, media_id, **payload):
    return client.post(
        f"/api/v1/pages/{page_id}/reels",
        json={"media_id": media_id, **payload},
        headers=auth_headers(account["access_token"]),
    )


def _page_story(client, account, page_id, **payload):
    return client.post(
        f"/api/v1/pages/{page_id}/stories",
        json=payload,
        headers=auth_headers(account["access_token"]),
    )


def _page_post(client, account, page_id, **payload):
    return client.post(
        f"/api/v1/pages/{page_id}/posts",
        json=payload,
        headers=auth_headers(account["access_token"]),
    )


def _tray(client, account) -> dict:
    return client.get("/api/v1/stories", headers=auth_headers(account["access_token"])).json()


# ------------------------------------------------------------------------- reels
def test_the_page_team_publishes_a_reel_and_a_follower_cannot(client, user, second_user):
    page = _page(client, user)
    _follow(client, second_user, page["id"])
    media = _upload(client, user, mp4_bytes())

    refused = _page_reel(client, second_user, page["id"], media["id"], caption="not mine to post")
    assert refused.status_code == 403, refused.text

    created = _page_reel(client, user, page["id"], media["id"], caption="Beans at dawn #alexandria")
    assert created.status_code == 201, created.text
    reel = created.json()
    assert reel["source"] == {"kind": "page", "name": page["name"], "slug": page["slug"]}
    assert reel["hashtags"] == ["alexandria"]
    assert reel["visibility"] == "public"
    assert reel["author"]["id"] == user["user"]["id"]

    listed = client.get(f"/api/v1/pages/{page['id']}/reels", headers=auth_headers(second_user["access_token"]))
    assert listed.status_code == 200, listed.text
    assert [item["id"] for item in listed.json()["items"]] == [reel["id"]]


def test_a_page_reel_is_public_whatever_the_payload_asked_for(client, user):
    page = _page(client, user)
    media = _upload(client, user, mp4_bytes())
    created = _page_reel(client, user, page["id"], media["id"], caption="public page", visibility="private")
    assert created.status_code == 201, created.text
    assert created.json()["visibility"] == "public"


def test_a_page_reel_reaches_the_following_stream_of_a_follower_only(client, user, second_user):
    page = _page(client, user)
    media = _upload(client, user, mp4_bytes())
    reel = _page_reel(client, user, page["id"], media["id"], caption="followers see this").json()

    def following(account) -> list[str]:
        response = client.get(
            "/api/v1/reels", params={"scope": "following"}, headers=auth_headers(account["access_token"])
        )
        assert response.status_code == 200, response.text
        return [item["id"] for item in response.json()["items"]]

    assert following(second_user) == []  # a stranger does not follow the page yet
    _follow(client, second_user, page["id"])
    assert following(second_user) == [reel["id"]]
    assert following(user) == [reel["id"]]  # the page's own team follows it too


def test_a_page_reel_needs_the_uploaders_own_video(client, user, second_user):
    page = _page(client, user)
    media = _upload(client, second_user, mp4_bytes())
    refused = _page_reel(client, user, page["id"], media["id"], caption="someone else's file")
    assert refused.status_code == 422, refused.text


# ------------------------------------------------------------------------ stories
def test_the_page_team_publishes_a_story_and_a_follower_cannot(client, user, second_user):
    page = _page(client, user)
    _follow(client, second_user, page["id"])

    refused = _page_story(client, second_user, page["id"], body="not mine to post")
    assert refused.status_code == 403, refused.text

    created = _page_story(client, user, page["id"], body="Fresh roast, out now")
    assert created.status_code == 201, created.text
    story = created.json()
    assert story["source"] == {"kind": "page", "name": page["name"], "slug": page["slug"]}
    assert story["is_mine"] is True
    # The interface needs the server's own answer, not a guess from the presence of a page.
    assert story["can_delete"] is True

    listed = client.get(f"/api/v1/pages/{page['id']}/stories", headers=auth_headers(second_user["access_token"]))
    assert listed.status_code == 200, listed.text
    assert [item["id"] for item in listed.json()["items"]] == [story["id"]]


def test_a_page_story_reaches_a_followers_tray_as_the_page(client, user, second_user):
    page = _page(client, user)
    story = _page_story(client, user, page["id"], body="We open at seven").json()

    assert _tray(client, second_user)["items"] == []  # not a follower yet
    _follow(client, second_user, page["id"])

    items = _tray(client, second_user)["items"]
    assert len(items) == 1
    assert items[0]["author"] is None
    assert items[0]["page"]["id"] == page["id"]
    assert items[0]["page"]["name"] == page["name"]
    assert [item["id"] for item in items[0]["stories"]] == [story["id"]]
    assert items[0]["stories"][0]["source"]["kind"] == "page"
    # A follower may read the page's story and may not remove it, and the payload says so.
    assert items[0]["stories"][0]["can_delete"] is False


def test_a_page_story_does_not_join_the_publishers_personal_tray_group(client, user):
    page = _page(client, user)
    _page_story(client, user, page["id"], body="as the page")
    items = _tray(client, user)["items"]
    assert len(items) == 1
    assert items[0]["page"]["id"] == page["id"]
    assert items[0]["author"] is None


def test_the_page_team_sees_who_viewed_a_page_story(client, user, second_user):
    page = _page(client, user)
    story = _page_story(client, user, page["id"], body="who is there").json()
    _follow(client, second_user, page["id"])
    viewed = client.post(f"/api/v1/stories/{story['id']}/view", headers=auth_headers(second_user["access_token"]))
    assert viewed.status_code == 200, viewed.text

    # The person who pressed publish may read them.
    mine = client.get(f"/api/v1/stories/{story['id']}/viewers", headers=auth_headers(user["access_token"]))
    assert mine.status_code == 200, mine.text
    assert mine.json()["total"] == 1

    # A follower may not.
    refused = client.get(
        f"/api/v1/stories/{story['id']}/viewers", headers=auth_headers(second_user["access_token"])
    )
    assert refused.status_code == 403, refused.text


def test_the_page_team_removes_a_page_story(client, user, second_user, db):
    page = _page(client, user)
    story = _page_story(client, user, page["id"], body="wrong price").json()
    _follow(client, second_user, page["id"])

    # An editor on the page may remove what another manager published.
    client.patch(
        f"/api/v1/pages/{page['id']}/team/{second_user['user']['id']}",
        json={"role": "moderator"},
        headers=auth_headers(user["access_token"]),
    )
    removed = client.delete(f"/api/v1/stories/{story['id']}", headers=auth_headers(second_user["access_token"]))
    assert removed.status_code == 200, removed.text
    assert _tray(client, second_user)["items"] == []


def test_a_deleted_page_takes_its_story_out_of_the_tray(client, user, second_user):
    page = _page(client, user)
    _page_story(client, user, page["id"], body="gone with the page")
    _follow(client, second_user, page["id"])
    assert len(_tray(client, second_user)["items"]) == 1

    client.delete(f"/api/v1/pages/{page['id']}", headers=auth_headers(user["access_token"]))
    assert _tray(client, second_user)["items"] == []


# -------------------------------------------------------------------------- posts
def test_a_page_post_carries_media_and_stays_public(client, user):
    page = _page(client, user)
    photo = _upload(client, user, png_bytes(), name="beans.png", mime="image/png")
    created = _page_post(client, user, page["id"], body="New beans", media_ids=[photo["id"]], visibility="private")
    assert created.status_code == 201, created.text
    post = created.json()["items"][0]
    assert post["visibility"] == "public"
    assert [item["id"] for item in post["media"]] == [photo["id"]]
    assert post["source"]["kind"] == "page"


def test_a_page_post_can_carry_a_sticker(client, user):
    page = _page(client, user)
    sticker = client.get("/api/v1/stickers").json()["items"][0]
    created = _page_post(client, user, page["id"], body="", sticker_id=sticker["id"])
    assert created.status_code == 201, created.text
    assert created.json()["items"][0]["sticker"]["id"] == sticker["id"]


def test_a_page_post_takes_a_sticker_or_media_never_both(client, user):
    page = _page(client, user)
    sticker = client.get("/api/v1/stickers").json()["items"][0]
    photo = _upload(client, user, png_bytes(), name="beans.png", mime="image/png")
    refused = _page_post(client, user, page["id"], body="both", sticker_id=sticker["id"], media_ids=[photo["id"]])
    assert refused.status_code == 422, refused.text


def test_the_page_post_count_ignores_reels_and_stories(client, user):
    page = _page(client, user)
    _page_post(client, user, page["id"], body="a post")
    media = _upload(client, user, mp4_bytes())
    _page_reel(client, user, page["id"], media["id"], caption="a reel")
    _page_story(client, user, page["id"], body="a story")

    seen = client.get(f"/api/v1/pages/{page['id']}", headers=auth_headers(user["access_token"]))
    assert seen.status_code == 200, seen.text
    assert seen.json()["post_count"] == 1


# ---------------------------------------------------------------- who may read a page
def _set_privacy(client, account, page_id, privacy: str):
    return client.patch(
        f"/api/v1/pages/{page_id}",
        json={"privacy": privacy},
        headers=auth_headers(account["access_token"]),
    )


def _stranger(client):
    from tests.conftest import register_user

    return register_user(client, display_name="A Stranger")


def test_only_the_team_changes_the_page_audience(client, user, second_user):
    page = _page(client, user)
    _follow(client, second_user, page["id"])

    changed = _set_privacy(client, user, page["id"], "followers")
    assert changed.status_code == 200, changed.text
    assert changed.json()["privacy"] == "followers"

    refused = _set_privacy(client, second_user, page["id"], "public")
    assert refused.status_code == 403, refused.text

    seen = client.get(f"/api/v1/pages/{page['id']}", headers=auth_headers(second_user["access_token"]))
    assert seen.json()["privacy"] == "followers"


def test_a_followers_page_hides_its_story_from_a_stranger(client, user, second_user):
    page = _page(client, user)
    _set_privacy(client, user, page["id"], "followers")
    story = _page_story(client, user, page["id"], body="for our followers").json()
    _follow(client, second_user, page["id"])
    stranger = _stranger(client)

    assert client.get(f"/api/v1/stories/{story['id']}", headers=auth_headers(stranger["access_token"])).status_code == 404
    assert _tray(client, stranger)["items"] == []
    listed = client.get(f"/api/v1/pages/{page['id']}/stories", headers=auth_headers(stranger["access_token"]))
    assert listed.status_code == 200
    assert listed.json()["items"] == []

    # A follower still sees it, and so does the team.
    assert client.get(f"/api/v1/stories/{story['id']}", headers=auth_headers(second_user["access_token"])).status_code == 200
    assert len(_tray(client, second_user)["items"]) == 1
    assert client.get(f"/api/v1/stories/{story['id']}", headers=auth_headers(user["access_token"])).status_code == 200


def test_a_followers_page_hides_its_post_from_a_stranger(client, user, second_user):
    page = _page(client, user)
    _set_privacy(client, user, page["id"], "followers")
    post = _page_post(client, user, page["id"], body="for our followers").json()["items"][0]
    _follow(client, second_user, page["id"])
    stranger = _stranger(client)

    assert client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(stranger["access_token"])).status_code == 404
    assert client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(second_user["access_token"])).status_code == 200
    assert client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(user["access_token"])).status_code == 200


def test_a_followers_page_hides_its_reel_from_a_stranger(client, user, second_user):
    page = _page(client, user)
    _set_privacy(client, user, page["id"], "followers")
    media = _upload(client, user, mp4_bytes())
    reel = _page_reel(client, user, page["id"], media["id"], caption="for our followers").json()
    _follow(client, second_user, page["id"])
    stranger = _stranger(client)

    assert client.get(f"/api/v1/reels/{reel['id']}", headers=auth_headers(stranger["access_token"])).status_code == 404
    discover = client.get("/api/v1/reels", params={"scope": "discover"}, headers=auth_headers(stranger["access_token"]))
    assert reel["id"] not in [item["id"] for item in discover.json()["items"]]

    assert client.get(f"/api/v1/reels/{reel['id']}", headers=auth_headers(second_user["access_token"])).status_code == 200
    assert client.get(f"/api/v1/reels/{reel['id']}", headers=auth_headers(user["access_token"])).status_code == 200


def test_a_public_page_stays_readable_by_anyone(client, user):
    page = _page(client, user)
    assert page["privacy"] == "public"
    story = _page_story(client, user, page["id"], body="anyone can read this").json()
    post = _page_post(client, user, page["id"], body="anyone can read this too").json()["items"][0]
    media = _upload(client, user, mp4_bytes())
    reel = _page_reel(client, user, page["id"], media["id"], caption="and this").json()
    stranger = _stranger(client)

    assert client.get(f"/api/v1/stories/{story['id']}", headers=auth_headers(stranger["access_token"])).status_code == 200
    assert client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(stranger["access_token"])).status_code == 200
    assert client.get(f"/api/v1/reels/{reel['id']}", headers=auth_headers(stranger["access_token"])).status_code == 200


def test_a_followers_page_is_still_findable(client, user):
    page = _page(client, user)
    _set_privacy(client, user, page["id"], "followers")
    stranger = _stranger(client)

    listed = client.get("/api/v1/pages", params={"q": page["name"]}, headers=auth_headers(stranger["access_token"]))
    assert listed.status_code == 200, listed.text
    assert page["id"] in [item["id"] for item in listed.json()["items"]]

    by_slug = client.get(f"/api/v1/pages/by-slug/{page['slug']}", headers=auth_headers(stranger["access_token"]))
    assert by_slug.status_code == 200
    assert by_slug.json()["privacy"] == "followers"
    assert by_slug.json()["can_post"] is False


def test_an_explicit_null_audience_is_refused_and_changes_nothing(client, user):
    page = _page(client, user)
    assert _set_privacy(client, user, page["id"], "followers").status_code == 200

    refused = client.patch(
        f"/api/v1/pages/{page['id']}",
        json={"privacy": None},
        headers=auth_headers(user["access_token"]),
    )
    assert refused.status_code == 422, refused.text

    seen = client.get(f"/api/v1/pages/{page['id']}", headers=auth_headers(user["access_token"]))
    assert seen.json()["privacy"] == "followers"


def test_leaving_the_audience_out_keeps_the_current_one(client, user):
    page = _page(client, user)
    assert _set_privacy(client, user, page["id"], "followers").status_code == 200

    renamed = client.patch(
        f"/api/v1/pages/{page['id']}",
        json={"about": "Still a roastery."},
        headers=auth_headers(user["access_token"]),
    )
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["privacy"] == "followers"
