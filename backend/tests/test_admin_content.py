"""Content management: the removed content stays on the record."""

from __future__ import annotations

from tests.conftest import auth_headers, make_admin, register_user


def _staff(client, db):
    account = register_user(client)
    make_admin(db, account["user"]["id"])
    return account


def _post(client, account, body="a post for the console"):
    return client.post(
        "/api/v1/posts", json={"body": body, "visibility": "public"}, headers=auth_headers(account["access_token"])
    ).json()


def test_the_list_shows_posts_and_comments_that_still_exist(client, db, user, second_user):
    staff = _staff(client, db)
    post = _post(client, user, "a live post")
    client.post(
        f"/api/v1/posts/{post['id']}/comments",
        json={"body": "a live comment"},
        headers=auth_headers(second_user["access_token"]),
    )

    page = client.get("/api/v1/admin/content", headers=auth_headers(staff["access_token"])).json()

    assert page["total"] == 2
    kinds = {row["kind"] for row in page["items"]}
    assert kinds == {"post", "comment"}
    assert all(row["removed"] is False for row in page["items"])


def test_a_removed_post_is_still_listed_and_says_so(client, db, user):
    staff = _staff(client, db)
    post = _post(client, user, "a post that gets removed")

    removed = client.post(f"/api/v1/admin/content/post/{post['id']}/remove", headers=auth_headers(staff["access_token"]))
    assert removed.status_code == 200, removed.text

    removed_only = client.get("/api/v1/admin/content?state=removed", headers=auth_headers(staff["access_token"])).json()
    assert removed_only["total"] == 1
    row = removed_only["items"][0]
    assert row["id"] == post["id"]
    assert row["removed"] is True
    assert row["removed_at"] is not None
    assert row["excerpt"] == "a post that gets removed"

    live_only = client.get("/api/v1/admin/content?state=live", headers=auth_headers(staff["access_token"])).json()
    assert live_only["total"] == 0


def test_a_removed_post_leaves_the_feed_but_can_be_restored(client, db, user):
    staff = _staff(client, db)
    post = _post(client, user, "removed then restored")
    client.post(f"/api/v1/admin/content/post/{post['id']}/remove", headers=auth_headers(staff["access_token"]))

    feed = client.get("/api/v1/feed?scope=discover", headers=auth_headers(user["access_token"])).json()
    assert all(item["id"] != post["id"] for item in feed["items"])

    restored = client.post(
        f"/api/v1/admin/content/post/{post['id']}/restore", headers=auth_headers(staff["access_token"])
    )
    assert restored.status_code == 200, restored.text
    detail = client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(user["access_token"]))
    assert detail.status_code == 200


def test_the_list_filters_by_kind_and_text(client, db, user, second_user):
    staff = _staff(client, db)
    post = _post(client, user, "apples and pears")
    _post(client, user, "something else entirely")
    client.post(
        f"/api/v1/posts/{post['id']}/comments",
        json={"body": "a comment about apples"},
        headers=auth_headers(second_user["access_token"]),
    )

    posts_only = client.get("/api/v1/admin/content?kind=post", headers=auth_headers(staff["access_token"])).json()
    assert posts_only["total"] == 2
    assert {row["kind"] for row in posts_only["items"]} == {"post"}

    # The search runs over both kinds: the post and the comment that mention apples.
    apples = client.get("/api/v1/admin/content?q=apples", headers=auth_headers(staff["access_token"])).json()
    assert apples["total"] == 2
    assert {row["kind"] for row in apples["items"]} == {"post", "comment"}
    apples_posts = client.get(
        "/api/v1/admin/content?q=apples&kind=post", headers=auth_headers(staff["access_token"])
    ).json()
    assert apples_posts["total"] == 1
    assert apples_posts["items"][0]["excerpt"] == "apples and pears"


def test_content_management_is_closed_to_everyone_else(client, user):
    assert client.get("/api/v1/admin/content", headers=auth_headers(user["access_token"])).status_code == 403
    assert (
        client.post(
            "/api/v1/admin/content/post/00000000-0000-0000-0000-000000000000/remove",
            headers=auth_headers(user["access_token"]),
        ).status_code
        == 403
    )


def test_the_platform_owner_can_read_the_moderation_queue(client, db, user, second_user):
    """The owner outranks an admin, so the queue that moderators read is theirs too."""
    from app.models import User
    from app.models.enums import UserRole

    owner = register_user(client)
    row = db.get(User, owner["user"]["id"])
    row.role = UserRole.SUPER_ADMIN
    db.commit()

    response = client.get("/api/v1/moderation/reports", headers=auth_headers(owner["access_token"]))
    assert response.status_code == 200, response.text
    assert "items" in response.json()


def test_the_owner_can_moderate_content_that_is_not_theirs(client, db, user, second_user):
    """Every place that used to list admin and moderator by hand now includes the owner."""
    from app.models import User
    from app.models.enums import UserRole

    owner = register_user(client)
    row = db.get(User, owner["user"]["id"])
    row.role = UserRole.SUPER_ADMIN
    db.commit()
    post = _post(client, user, "someone else's post")

    comment = client.post(
        f"/api/v1/posts/{post['id']}/comments",
        json={"body": "someone else's comment"},
        headers=auth_headers(user["access_token"]),
    ).json()
    deleted = client.delete(
        f"/api/v1/comments/{comment['id']}", headers=auth_headers(owner["access_token"])
    )
    assert deleted.status_code == 200, deleted.text


def test_the_console_lists_pages_and_groups_with_their_size(client, db, user):
    staff = register_user(client)
    make_admin(db, staff["user"]["id"])
    page = client.post("/api/v1/pages", json={"name": "Console Page"}, headers=auth_headers(user["access_token"]))
    assert page.status_code == 201, page.text
    group = client.post("/api/v1/groups", json={"name": "Console Group"}, headers=auth_headers(user["access_token"]))
    assert group.status_code == 201, group.text

    listed = client.get("/api/v1/admin/containers", headers=auth_headers(staff["access_token"]))
    assert listed.status_code == 200, listed.text
    body = listed.json()
    assert body["total"] == 2
    kinds = {row["kind"] for row in body["items"]}
    assert kinds == {"page", "group"}
    row = next(row for row in body["items"] if row["kind"] == "group")
    assert row["name"] == "Console Group"
    assert row["owner_username"] == user["user"]["username"]
    assert row["members"] >= 1

    removed = client.post(
        f"/api/v1/admin/containers/group/{row['container_id']}/remove",
        headers=auth_headers(staff["access_token"]),
    )
    assert removed.status_code == 200, removed.text
    live = client.get("/api/v1/admin/containers?kind=group&state=live", headers=auth_headers(staff["access_token"])).json()
    assert live["total"] == 0
    gone = client.get(
        "/api/v1/admin/containers?kind=group&state=removed", headers=auth_headers(staff["access_token"])
    ).json()
    assert gone["total"] == 1 and gone["items"][0]["removed"] is True


def test_the_titles_screen_counts_the_ladder_and_reads_one_person(client, db, user):
    staff = register_user(client)
    make_admin(db, staff["user"]["id"])

    # Reading one's own titles is what awards them, so the console has something real.
    mine = client.get("/api/v1/me/titles", headers=auth_headers(user["access_token"]))
    assert mine.status_code == 200, mine.text

    overview = client.get("/api/v1/admin/titles", headers=auth_headers(staff["access_token"]))
    assert overview.status_code == 200, overview.text
    body = overview.json()
    assert body["catalogue_size"] == 150
    assert body["granted_total"] >= 1
    assert body["holders"] >= 1
    assert len(body["catalogue"]) == 25
    assert body["catalogue"][0]["year"] == 1

    person = client.get(
        f"/api/v1/admin/titles?q={user['user']['username']}", headers=auth_headers(staff["access_token"])
    ).json()
    assert person["person"]["username"] == user["user"]["username"]
    assert person["person"]["titles"][0]["year"] == 1


def test_the_titles_screen_is_closed_to_everyone_else(client, user):
    assert client.get("/api/v1/admin/titles", headers=auth_headers(user["access_token"])).status_code == 403
