"""A file is exactly as private as the thing it belongs to.

These are the synthetic checks for a page's story picture: the entitlement is the story's
own viewing rule, and a restricted response is never publicly cacheable.
"""

from __future__ import annotations

from tests.conftest import auth_headers, png_bytes, register_user


def _page(client, account, name: str = "Nile Coffee Roasters") -> dict:
    created = client.post(
        "/api/v1/pages",
        json={"name": name, "category": "business"},
        headers=auth_headers(account["access_token"]),
    )
    assert created.status_code == 201, created.text
    return created.json()


def _set_privacy(client, account, page_id, privacy: str) -> None:
    changed = client.patch(
        f"/api/v1/pages/{page_id}",
        json={"privacy": privacy},
        headers=auth_headers(account["access_token"]),
    )
    assert changed.status_code == 200, changed.text


def _follow(client, account, page_id) -> None:
    followed = client.post(f"/api/v1/pages/{page_id}/follow", headers=auth_headers(account["access_token"]))
    assert followed.status_code == 200, followed.text


def _unfollow(client, account, page_id) -> None:
    left = client.delete(f"/api/v1/pages/{page_id}/follow", headers=auth_headers(account["access_token"]))
    assert left.status_code == 200, left.text


def _story_with_a_picture(client, account, page_id) -> dict:
    uploaded = client.post(
        "/api/v1/media/attachments",
        files={"file": ("shop.png", png_bytes(), "image/png")},
        headers=auth_headers(account["access_token"]),
    )
    assert uploaded.status_code == 201, uploaded.text
    media = uploaded.json()
    story = client.post(
        f"/api/v1/pages/{page_id}/stories",
        json={"body": "Behind the counter", "media_id": media["id"]},
        headers=auth_headers(account["access_token"]),
    )
    assert story.status_code == 201, story.text
    return media


def _media(client, media_id, account=None):
    headers = auth_headers(account["access_token"]) if account is not None else {}
    return client.get(f"/api/v1/media/{media_id}", headers=headers)


def _stranger(client) -> dict:
    return register_user(client, display_name="A Stranger")


def test_a_followers_page_story_picture_is_only_for_its_followers(client, user, second_user):
    page = _page(client, user)
    _set_privacy(client, user, page["id"], "followers")
    media = _story_with_a_picture(client, user, page["id"])
    _follow(client, second_user, page["id"])
    stranger = _stranger(client)

    # The team and a follower get the picture.
    assert _media(client, media["id"], user).status_code == 200
    assert _media(client, media["id"], second_user).status_code == 200

    # An unrelated account and a signed-out visitor do not.
    assert _media(client, media["id"], stranger).status_code == 404
    assert _media(client, media["id"]).status_code == 404


def test_the_refusal_holds_after_unfollowing_and_after_the_audience_changes(client, user, second_user):
    page = _page(client, user)
    _set_privacy(client, user, page["id"], "followers")
    media = _story_with_a_picture(client, user, page["id"])
    _follow(client, second_user, page["id"])
    stranger = _stranger(client)
    assert _media(client, media["id"], second_user).status_code == 200

    # A follower who leaves stops being entitled, immediately.
    _unfollow(client, second_user, page["id"])
    assert _media(client, media["id"], second_user).status_code == 404

    # Opening the page up lets anyone read it, and closing it again takes that back.
    _set_privacy(client, user, page["id"], "public")
    assert _media(client, media["id"], stranger).status_code == 200
    _set_privacy(client, user, page["id"], "followers")
    assert _media(client, media["id"], stranger).status_code == 404


def test_a_restricted_response_is_never_publicly_cacheable(client, user, second_user):
    page = _page(client, user)
    _set_privacy(client, user, page["id"], "followers")
    media = _story_with_a_picture(client, user, page["id"])
    _follow(client, second_user, page["id"])

    served = _media(client, media["id"], second_user)
    assert served.status_code == 200
    cache_control = served.headers["cache-control"]
    assert "private" in cache_control
    assert "no-store" in cache_control
    assert "public" not in cache_control


def test_a_public_page_story_picture_is_readable_but_still_not_publicly_cacheable(client, user):
    page = _page(client, user)
    media = _story_with_a_picture(client, user, page["id"])

    # A public page's story is readable by anyone, so its picture is too...
    anonymous = _media(client, media["id"])
    assert anonymous.status_code == 200
    # ...but a story expires and is scoped to an audience, so nothing caches it in public.
    assert "public" not in anonymous.headers["cache-control"]
    assert "no-store" in anonymous.headers["cache-control"]


# ------------------------------------------------- deletion and expiry never widen access
def _delete_story(client, account, story_id) -> None:
    removed = client.delete(f"/api/v1/stories/{story_id}", headers=auth_headers(account["access_token"]))
    assert removed.status_code == 200, removed.text


def _story_with_media(client, account, page_id, media_id) -> dict:
    story = client.post(
        f"/api/v1/pages/{page_id}/stories",
        json={"body": "Behind the counter", "media_id": media_id},
        headers=auth_headers(account["access_token"]),
    )
    assert story.status_code == 201, story.text
    return story.json()


def _upload_picture(client, account) -> dict:
    uploaded = client.post(
        "/api/v1/media/attachments",
        files={"file": ("shop.png", png_bytes(), "image/png")},
        headers=auth_headers(account["access_token"]),
    )
    assert uploaded.status_code == 201, uploaded.text
    return uploaded.json()


def _no_public_cache(response) -> None:
    assert "public" not in response.headers.get("cache-control", "")


def test_a_deleted_story_picture_is_refused_to_everyone_and_never_publicly_cacheable(
    client, user, second_user
):
    page = _page(client, user)
    _set_privacy(client, user, page["id"], "followers")
    media = _upload_picture(client, user)
    story = _story_with_media(client, user, page["id"], media["id"])
    _follow(client, second_user, page["id"])
    stranger = _stranger(client)

    assert _media(client, media["id"], second_user).status_code == 200
    _delete_story(client, user, story["id"])

    # The story is gone, so the file is gone with it: deleting never hands it back to the
    # owner's profile, and nobody is served a cacheable copy on the way out.
    for account in (stranger, second_user, user):
        refused = _media(client, media["id"], account)
        assert refused.status_code == 404, account["user"]["username"]
        _no_public_cache(refused)
    anonymous = _media(client, media["id"])
    assert anonymous.status_code == 404
    _no_public_cache(anonymous)


def test_an_expired_story_picture_is_refused(client, user, second_user, db):
    import uuid
    from datetime import datetime, timedelta, timezone

    from app.models import Story

    page = _page(client, user)
    _set_privacy(client, user, page["id"], "followers")
    media = _upload_picture(client, user)
    story = _story_with_media(client, user, page["id"], media["id"])
    _follow(client, second_user, page["id"])
    assert _media(client, media["id"], second_user).status_code == 200

    row = db.get(Story, uuid.UUID(story["id"]))
    row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    db.commit()

    for account in (_stranger(client), second_user):
        refused = _media(client, media["id"], account)
        assert refused.status_code == 404
        _no_public_cache(refused)
    anonymous = _media(client, media["id"])
    assert anonymous.status_code == 404
    _no_public_cache(anonymous)


def test_a_file_attached_to_two_live_stories_answers_by_the_widest_one(client, user, second_user):
    """One upload, a public page's story and a followers page's story: the open one carries it.

    A live story still stands for the file, so the file is readable wherever any live story
    says it is. Run twice, creating the two stories in opposite orders, so the answer cannot
    depend on which row is read first.
    """
    open_page = _page(client, user, name="Open Roasters")
    closed_page = _page(client, user, name="Closed Roasters")
    _set_privacy(client, user, closed_page["id"], "followers")
    _follow(client, second_user, open_page["id"])
    stranger = _stranger(client)

    def check(order: str) -> None:
        media = _upload_picture(client, user)
        pages = [open_page, closed_page] if order == "open-first" else [closed_page, open_page]
        for page in pages:
            _story_with_media(client, user, page["id"], media["id"])

        # The team may read it: both stories are theirs.
        served = _media(client, media["id"], user)
        assert served.status_code == 200, order
        _no_public_cache(served)

        # The open page's story says yes, and a live story is enough, so the file is readable
        # even though the other story is narrower. It still never reaches a shared cache.
        for viewer in (second_user, stranger):
            served = _media(client, media["id"], viewer)
            assert served.status_code == 200, order
            _no_public_cache(served)
        assert _media(client, media["id"]).status_code == 200, order

    check("open-first")
    check("closed-first")


# ------------------------------------------------------ only what is still up gets a vote
def _post_with_media(client, account, media_id, visibility: str = "public") -> dict:
    created = client.post(
        "/api/v1/posts",
        json={"body": "Fresh batch", "visibility": visibility, "media_ids": [media_id]},
        headers=auth_headers(account["access_token"]),
    )
    assert created.status_code == 201, created.text
    return created.json()


def _delete_post(client, account, post_id) -> None:
    removed = client.delete(f"/api/v1/posts/{post_id}", headers=auth_headers(account["access_token"]))
    assert removed.status_code == 200, removed.text


def _private_profile(client, account) -> None:
    changed = client.patch(
        "/api/v1/me/profile",
        json={"visibility": "private"},
        headers=auth_headers(account["access_token"]),
    )
    assert changed.status_code == 200, changed.text


def test_a_live_post_carries_a_picture_a_deleted_story_used(client, user, second_user):
    page = _page(client, user)
    _set_privacy(client, user, page["id"], "followers")
    media = _upload_picture(client, user)
    story = _story_with_media(client, user, page["id"], media["id"])
    _post_with_media(client, user, media["id"])
    _delete_story(client, user, story["id"])

    # The post is still up and public, so the picture is. The deleted story stops voting
    # instead of refusing on behalf of something that still exists.
    for account in (user, second_user, _stranger(client)):
        assert _media(client, media["id"], account).status_code == 200
    served = _media(client, media["id"])
    assert served.status_code == 200
    # Nothing live is a story any more, so the picture is as cacheable as the post.
    assert "public" in served.headers["cache-control"]


def test_an_expired_story_does_not_hold_a_picture_back_from_its_post(client, user, db):
    import uuid
    from datetime import datetime, timedelta, timezone

    from app.models import Story

    page = _page(client, user)
    _set_privacy(client, user, page["id"], "followers")
    media = _upload_picture(client, user)
    story = _story_with_media(client, user, page["id"], media["id"])
    _post_with_media(client, user, media["id"])

    row = db.get(Story, uuid.UUID(story["id"]))
    row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    db.commit()

    assert _media(client, media["id"], _stranger(client)).status_code == 200
    served = _media(client, media["id"])
    assert served.status_code == 200
    assert "public" in served.headers["cache-control"]


def test_a_file_whose_every_item_is_gone_is_refused_to_everyone(client, user, second_user):
    media = _upload_picture(client, user)
    post = _post_with_media(client, user, media["id"])
    assert _media(client, media["id"], _stranger(client)).status_code == 200
    _delete_post(client, user, post["id"])

    # Nothing live vouches for the file, so it is refused - to its owner too. Deleting the
    # last thing it belonged to must not hand it back to the profile it was uploaded from.
    for account in (user, second_user, _stranger(client)):
        refused = _media(client, media["id"], account)
        assert refused.status_code == 404, account["user"]["username"]
        _no_public_cache(refused)
    assert _media(client, media["id"]).status_code == 404


def test_an_upload_nothing_uses_follows_its_owner_profile(client, user, second_user):
    media = _upload_picture(client, user)

    # A public profile: the file is readable, as it always was.
    assert _media(client, media["id"], user).status_code == 200
    assert _media(client, media["id"], second_user).status_code == 200

    # A private one: the owner keeps it and everyone else loses it, signed in or not.
    _private_profile(client, user)
    assert _media(client, media["id"], user).status_code == 200
    assert _media(client, media["id"], second_user).status_code == 404
    assert _media(client, media["id"]).status_code == 404
