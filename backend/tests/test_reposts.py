"""Reposts: a post on your own profile, without becoming its author."""

from __future__ import annotations

import uuid

import pytest
from sqlalchemy.exc import IntegrityError

from app.models import Repost
from tests.conftest import auth_headers


def _post(client, account, body: str = "Fresh bread at nine") -> dict:
    created = client.post("/api/v1/posts", json={"body": body}, headers=auth_headers(account["access_token"]))
    assert created.status_code == 201, created.text
    return created.json()


def _repost(client, account, post_id):
    return client.post(f"/api/v1/posts/{post_id}/repost", headers=auth_headers(account["access_token"]))


def _unrepost(client, account, post_id):
    return client.delete(f"/api/v1/posts/{post_id}/repost", headers=auth_headers(account["access_token"]))


def _profile(client, account) -> dict:
    response = client.get(
        f"/api/v1/users/{account['user']['username']}/posts",
        headers=auth_headers(account["access_token"]),
    )
    assert response.status_code == 200, response.text
    return response.json()


def test_a_repost_puts_the_post_on_my_profile(client, user, second_user):
    post = _post(client, second_user, "Sourdough, still warm")

    created = _repost(client, user, post["id"])
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["repost_count"] == 1
    assert body["reposted"] is True
    # The author does not change because somebody carried it.
    assert body["author"]["username"] == second_user["user"]["username"]

    mine = _profile(client, user)
    assert [item["id"] for item in mine["items"]] == [post["id"]]
    assert mine["items"][0]["reposted_by"]["username"] == user["user"]["username"]
    assert mine["items"][0]["reposted_at"] is not None


def test_reposting_twice_leaves_one_repost(client, user, second_user, db):
    post = _post(client, second_user)
    _repost(client, user, post["id"])
    again = _repost(client, user, post["id"])

    assert again.status_code == 201
    assert again.json()["repost_count"] == 1
    rows = db.query(Repost).filter(Repost.post_id == uuid.UUID(post["id"])).all()
    assert len(rows) == 1


def test_the_database_refuses_the_same_repost_twice(client, user, second_user, db):
    post = _post(client, second_user)
    _repost(client, user, post["id"])

    duplicate = Repost(user_id=uuid.UUID(user["user"]["id"]), post_id=uuid.UUID(post["id"]))
    db.add(duplicate)
    with pytest.raises(IntegrityError):
        db.flush()
    db.rollback()


def test_removing_a_repost_leaves_the_original_alone(client, user, second_user):
    post = _post(client, second_user, "Still here")
    _repost(client, user, post["id"])

    removed = _unrepost(client, user, post["id"])
    assert removed.status_code == 200, removed.text
    assert removed.json()["repost_count"] == 0
    assert removed.json()["reposted"] is False

    assert _profile(client, user)["items"] == []
    original = client.get(f"/api/v1/posts/{post['id']}", headers=auth_headers(second_user["access_token"]))
    assert original.status_code == 200
    assert original.json()["body"] == "Still here"


def test_the_profile_holds_written_and_carried_in_one_chronological_list(client, user, second_user):
    mine = _post(client, user, "Mine, first")
    theirs = _post(client, second_user, "Theirs, second")
    _repost(client, user, theirs["id"])
    later = _post(client, user, "Mine, third")

    items = _profile(client, user)["items"]
    assert [item["id"] for item in items] == [later["id"], theirs["id"], mine["id"]]
    # The carried one says who carried it; the written ones do not.
    assert items[1]["reposted_by"]["username"] == user["user"]["username"]
    assert items[0]["reposted_by"] is None
    assert items[2]["reposted_by"] is None


def test_carrying_your_own_post_does_not_list_it_twice(client, user):
    post = _post(client, user, "Mine")
    _repost(client, user, post["id"])

    items = _profile(client, user)["items"]
    assert [item["id"] for item in items] == [post["id"]]
    assert items[0]["reposted_by"] is None


def test_a_deleted_original_stays_on_the_profile_as_a_tombstone(client, user, second_user, db):
    post = _post(client, second_user, "Gone tomorrow")
    _repost(client, user, post["id"])

    deleted = client.delete(f"/api/v1/posts/{post['id']}", headers=auth_headers(second_user["access_token"]))
    assert deleted.status_code == 200, deleted.text

    items = _profile(client, user)["items"]
    # The place it took stays; everything that belonged to the content does not.
    assert len(items) == 1
    tombstone = items[0]
    assert tombstone["deleted"] is True
    assert tombstone["body"] == ""
    assert tombstone["media"] == []
    assert tombstone["reaction_count"] == 0
    assert tombstone["comment_count"] == 0
    assert tombstone["repost_count"] == 0
    assert tombstone["can_edit"] is False
    assert tombstone["can_delete"] is False
    # Who carried it, and when, is still on the entry.
    assert tombstone["reposted_by"]["username"] == user["user"]["username"]
    assert tombstone["reposted_at"] is not None
    # The row is still there, and the tombstone can still be cleared.
    assert db.query(Repost).filter(Repost.post_id == uuid.UUID(post["id"])).count() == 1
    cleared = _unrepost(client, user, post["id"])
    assert cleared.status_code == 200, cleared.text
    assert _profile(client, user)["items"] == []


def test_a_deleted_post_of_my_own_is_not_on_my_profile(client, user):
    post = _post(client, user, "Mine, then gone")
    client.delete(f"/api/v1/posts/{post['id']}", headers=auth_headers(user["access_token"]))

    # A tombstone is only for what somebody carried: your own deleted post simply leaves.
    assert _profile(client, user)["items"] == []


def test_a_post_you_cannot_see_cannot_be_carried(client, user, second_user):
    private = client.post(
        "/api/v1/posts",
        json={"body": "Just for me", "visibility": "private"},
        headers=auth_headers(second_user["access_token"]),
    ).json()

    response = _repost(client, user, private["id"])
    assert response.status_code == 404


def test_an_anonymous_visitor_sees_the_repost_on_the_profile(client, user, second_user):
    post = _post(client, second_user, "Public bread")
    _repost(client, user, post["id"])

    response = client.get(f"/api/v1/users/{user['user']['username']}/posts")
    assert response.status_code == 200
    items = response.json()["items"]
    assert len(items) == 1
    assert items[0]["repost_count"] == 1
