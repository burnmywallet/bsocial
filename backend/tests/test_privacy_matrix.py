"""Privacy matrix: who can see what, checked per viewer role and re-checked after
the relationship changes (follow accepted, unfollowed, blocked)."""

from __future__ import annotations

import pytest

from tests.conftest import auth_headers, png_bytes, register_user

VIEWER_CASES = ("owner", "follower", "stranger", "blocked")


@pytest.fixture()
def scenario(client):
    owner = register_user(client, email="owner@example.com", username="owner_acc", display_name="Owner")
    headers = auth_headers(owner["access_token"])
    client.patch(
        "/api/v1/me/profile",
        json={"visibility": "private", "bio": "private bio", "location": "Alexandria", "birthday": "1990-01-01",
              "birthday_visibility": "followers"},
        headers=headers,
    )
    avatar = client.post(
        "/api/v1/me/avatar", files={"file": ("a.png", png_bytes(), "image/png")}, headers=headers
    ).json()["profile"]["avatar"]

    follower = register_user(client, email="follower@example.com", username="follower_acc")
    client.post("/api/v1/users/owner_acc/follow", headers=auth_headers(follower["access_token"]))
    request_id = client.get("/api/v1/me/follow-requests", headers=headers).json()[0]["id"]
    client.post(f"/api/v1/me/follow-requests/{request_id}/accept", headers=headers)

    stranger = register_user(client, email="stranger@example.com", username="stranger_acc")
    blocked = register_user(client, email="blocked@example.com", username="blocked_acc")
    client.post("/api/v1/users/owner_acc/follow", headers=auth_headers(blocked["access_token"]))
    blocked_request = client.get("/api/v1/me/follow-requests", headers=headers).json()[0]["id"]
    client.post(f"/api/v1/me/follow-requests/{blocked_request}/accept", headers=headers)
    client.post("/api/v1/users/blocked_acc/block", headers=headers)

    return {
        "owner": owner,
        "headers": {
            "owner": headers,
            "follower": auth_headers(follower["access_token"]),
            "stranger": auth_headers(stranger["access_token"]),
            "blocked": auth_headers(blocked["access_token"]),
        },
        "avatar_url": avatar["url"],
        "tokens": {
            "owner": owner["access_token"],
            "follower": follower["access_token"],
            "stranger": stranger["access_token"],
            "blocked": blocked["access_token"],
        },
    }


@pytest.mark.parametrize("viewer", VIEWER_CASES)
def test_profile_visibility_matrix(client, scenario, viewer):
    response = client.get("/api/v1/users/owner_acc", headers=scenario["headers"][viewer])
    assert response.status_code == 200
    body = response.json()

    if viewer in {"owner", "follower"}:
        assert body["restricted"] is False
        assert body["bio"] == "private bio"
        assert body["location"] == "Alexandria"
        assert body["birthday"] == "1990-01-01"  # birthday_visibility = followers
        assert body["profile"] is not None
    else:
        assert body["restricted"] is True
        assert body["bio"] is None
        assert body["location"] is None
        assert body["birthday"] is None
        assert body["profile"] is None


@pytest.mark.parametrize("viewer", VIEWER_CASES)
def test_followers_list_matrix(client, scenario, viewer):
    response = client.get("/api/v1/users/owner_acc/followers", headers=scenario["headers"][viewer])
    if viewer in {"owner", "follower"}:
        assert response.status_code == 200
        assert response.json()["total"] == 1
    else:
        assert response.status_code == 403


def test_anonymous_viewer_is_restricted(client, scenario):
    body = client.get("/api/v1/users/owner_acc").json()
    assert body["restricted"] is True
    assert body["bio"] is None
    assert body["profile"] is None
    # an anonymous visitor cannot enumerate a private profile's followers either
    assert client.get("/api/v1/users/owner_acc/followers").status_code == 403
    assert client.get("/api/v1/users/owner_acc/following").status_code == 403


def test_nested_profile_respects_birthday_visibility(client, scenario):
    # public profile, birthday limited to followers: the nested profile object
    # must not become a second, looser path to the same field.
    client.patch(
        "/api/v1/me/profile",
        json={"visibility": "public", "birthday_visibility": "private"},
        headers=scenario["headers"]["owner"],
    )
    for viewer in ("follower", "stranger"):
        body = client.get("/api/v1/users/owner_acc", headers=scenario["headers"][viewer]).json()
        assert body["profile"] is not None
        assert body["birthday"] is None
        assert body["profile"]["birthday"] is None
    anonymous = client.get("/api/v1/users/owner_acc").json()
    assert anonymous["profile"]["birthday"] is None
    mine = client.get("/api/v1/users/owner_acc", headers=scenario["headers"]["owner"]).json()
    assert mine["profile"]["birthday"] == "1990-01-01"


def test_revoked_session_is_not_a_viewer(client, scenario):
    # the owner stays private with a followers-only birthday, so "viewer" and
    # "anonymous" stay distinguishable on both the profile and the follower list.
    follower_headers = scenario["headers"]["follower"]
    assert client.get("/api/v1/users/owner_acc", headers=follower_headers).json()["birthday"] == "1990-01-01"
    assert client.get("/api/v1/users/owner_acc/followers", headers=follower_headers).status_code == 200

    assert client.post("/api/v1/auth/logout", headers=follower_headers).status_code == 200
    after = client.get("/api/v1/users/owner_acc", headers=follower_headers).json()
    assert after["birthday"] is None
    assert client.get("/api/v1/users/owner_acc/followers", headers=follower_headers).status_code == 403


def test_access_changes_when_relationship_changes(client, scenario):
    follower_headers = scenario["headers"]["follower"]
    assert client.get("/api/v1/users/owner_acc", headers=follower_headers).json()["restricted"] is False

    # unfollow -> access disappears immediately
    client.delete("/api/v1/users/owner_acc/follow", headers=follower_headers)
    assert client.get("/api/v1/users/owner_acc", headers=follower_headers).json()["restricted"] is True
    assert client.get("/api/v1/users/owner_acc/followers", headers=follower_headers).status_code == 403

    # follow again -> request, not access
    client.post("/api/v1/users/owner_acc/follow", headers=follower_headers)
    pending = client.get("/api/v1/users/owner_acc", headers=follower_headers).json()
    assert pending["restricted"] is True
    assert pending["follow_status"] == "pending"


def test_blocked_user_cannot_follow_or_see_details(client, scenario):
    blocked_headers = scenario["headers"]["blocked"]
    assert client.get("/api/v1/users/owner_acc", headers=blocked_headers).json()["restricted"] is True
    assert client.post("/api/v1/users/owner_acc/follow", headers=blocked_headers).status_code == 403


def test_avatar_media_follows_the_profile_visibility(client, scenario):
    # The owner in this scenario has a private profile, so the photo is private too.
    assert client.get(scenario["avatar_url"]).status_code == 404
    assert client.get(scenario["avatar_url"], headers=scenario["headers"]["stranger"]).status_code == 404
    assert client.get(scenario["avatar_url"], headers=scenario["headers"]["owner"]).status_code == 200
    assert client.get(scenario["avatar_url"], headers=scenario["headers"]["follower"]).status_code == 200
    # Unknown media ids are never resolvable, regardless of the viewer.
    missing = "/api/v1/media/00000000-0000-4000-8000-000000000000"
    assert client.get(missing, headers=scenario["headers"]["owner"]).status_code == 404
    assert client.get(missing).status_code == 404


def test_directory_never_lists_blocked_accounts(client, scenario):
    listing = client.get("/api/v1/users", headers=scenario["headers"]["owner"]).json()
    usernames = {item["username"] for item in listing["items"]}
    assert "blocked_acc" not in usernames
    assert "stranger_acc" in usernames


def test_list_access_matrix(client, scenario):
    # private profile: the owner and an accepted follower may read both lists
    for viewer in ("owner", "follower"):
        assert client.get("/api/v1/users/owner_acc/followers", headers=scenario["headers"][viewer]).status_code == 200
        assert client.get("/api/v1/users/owner_acc/following", headers=scenario["headers"][viewer]).status_code == 200
    # a signed-in stranger and a blocked account may read neither
    for viewer in ("stranger", "blocked"):
        assert client.get("/api/v1/users/owner_acc/followers", headers=scenario["headers"][viewer]).status_code == 403
        assert client.get("/api/v1/users/owner_acc/following", headers=scenario["headers"][viewer]).status_code == 403


def test_block_closes_the_graph_of_a_public_profile(client, scenario):
    # blocking denies the lists even when the profile itself is public
    client.patch("/api/v1/me/profile", json={"visibility": "public"}, headers=scenario["headers"]["owner"])
    blocked_headers = scenario["headers"]["blocked"]
    assert client.get("/api/v1/users/owner_acc", headers=blocked_headers).json()["restricted"] is True
    assert client.get("/api/v1/users/owner_acc/followers", headers=blocked_headers).status_code == 403
    assert client.get("/api/v1/users/owner_acc/following", headers=blocked_headers).status_code == 403
    # everyone else still reads the public profile and its lists
    assert client.get("/api/v1/users/owner_acc", headers=scenario["headers"]["stranger"]).json()["restricted"] is False
    assert client.get("/api/v1/users/owner_acc/followers", headers=scenario["headers"]["stranger"]).status_code == 200
    assert client.get("/api/v1/users/owner_acc/followers").status_code == 200


def test_nested_profile_respects_gender_visibility(client, scenario):
    # gender appears at the top level and inside the nested profile object, so a
    # private setting has to close both paths.
    client.patch(
        "/api/v1/me/profile",
        json={"visibility": "public", "gender": "female", "gender_visibility": "private"},
        headers=scenario["headers"]["owner"],
    )
    for viewer in ("follower", "stranger"):
        body = client.get("/api/v1/users/owner_acc", headers=scenario["headers"][viewer]).json()
        assert body["profile"] is not None
        assert body["gender"] is None
        assert body["profile"]["gender"] is None
        assert body["profile"]["gender_visibility"] == "private"
    anonymous = client.get("/api/v1/users/owner_acc").json()
    assert anonymous["gender"] is None
    assert anonymous["profile"]["gender"] is None
    mine = client.get("/api/v1/users/owner_acc", headers=scenario["headers"]["owner"]).json()
    assert mine["gender"] == "female"
    assert mine["profile"]["gender"] == "female"


def test_gender_visibility_followers(client, scenario):
    # followers-only: an accepted follower sees it, a stranger and an anonymous
    # visitor do not
    client.patch(
        "/api/v1/me/profile",
        json={"visibility": "public", "gender": "male", "gender_visibility": "followers"},
        headers=scenario["headers"]["owner"],
    )
    follower = client.get("/api/v1/users/owner_acc", headers=scenario["headers"]["follower"]).json()
    assert follower["gender"] == "male"
    assert follower["profile"]["gender"] == "male"
    stranger = client.get("/api/v1/users/owner_acc", headers=scenario["headers"]["stranger"]).json()
    assert stranger["gender"] is None
    assert stranger["profile"]["gender"] is None
    assert client.get("/api/v1/users/owner_acc").json()["gender"] is None


def test_gender_visibility_defaults_to_public(client, scenario):
    # the column defaults to public, which is how gender behaved before the
    # setting existed: visible wherever the profile details are visible
    client.patch(
        "/api/v1/me/profile",
        json={"visibility": "public", "gender": "other"},
        headers=scenario["headers"]["owner"],
    )
    anonymous = client.get("/api/v1/users/owner_acc").json()
    assert anonymous["profile"]["gender_visibility"] == "public"
    assert anonymous["gender"] == "other"
    assert anonymous["profile"]["gender"] == "other"
    assert anonymous["restricted"] is False
