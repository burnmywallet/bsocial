"""Display preferences live on the account, not in the browser."""

from __future__ import annotations

from tests.conftest import auth_headers


def _get(client, account):
    return client.get("/api/v1/me/preferences", headers=auth_headers(account["access_token"]))


def _patch(client, account, body):
    return client.patch("/api/v1/me/preferences", json=body, headers=auth_headers(account["access_token"]))


def test_a_new_account_gets_the_defaults(client, user):
    response = _get(client, user)
    assert response.status_code == 200, response.text
    assert response.json() == {
        "platform_theme": "auto",
        "color_theme": "bsocial-dark",
        "language": "en",
        "density": "comfortable",
    }


def test_every_preference_is_saved_and_read_back(client, user):
    saved = _patch(
        client,
        user,
        {"platform_theme": "material", "color_theme": "midnight", "language": "ar", "density": "compact"},
    )
    assert saved.status_code == 200, saved.text
    assert saved.json() == {
        "platform_theme": "material",
        "color_theme": "midnight",
        "language": "ar",
        "density": "compact",
    }
    assert _get(client, user).json() == saved.json()


def test_a_partial_update_leaves_the_rest_alone(client, user):
    _patch(client, user, {"platform_theme": "ios", "language": "ar"})
    changed = _patch(client, user, {"density": "compact"})

    assert changed.status_code == 200
    assert changed.json() == {
        "platform_theme": "ios",
        "color_theme": "bsocial-dark",
        "language": "ar",
        "density": "compact",
    }


def test_a_null_value_is_ignored_rather_than_clearing_a_preference(client, user):
    _patch(client, user, {"platform_theme": "ios"})
    unchanged = _patch(client, user, {"platform_theme": None, "density": None})

    assert unchanged.status_code == 200
    assert unchanged.json()["platform_theme"] == "ios"
    assert unchanged.json()["density"] == "comfortable"


def test_a_value_the_app_cannot_draw_is_refused_with_400(client, user):
    for body in (
        {"platform_theme": "windows"},
        {"color_theme": "neon"},
        {"language": "fr"},
        {"density": "huge"},
        {"font_size": "18"},
    ):
        response = _patch(client, user, body)
        assert response.status_code == 400, (body, response.status_code, response.text)
        assert response.json()["error"]["code"] == "invalid_preference"


def test_a_refused_value_changes_nothing(client, user):
    _patch(client, user, {"platform_theme": "ios"})
    _patch(client, user, {"platform_theme": "windows"})
    assert _get(client, user).json()["platform_theme"] == "ios"


def test_preferences_travel_with_me_so_the_first_paint_is_right(client, user):
    _patch(client, user, {"platform_theme": "material", "color_theme": "ember", "language": "ar"})

    me = client.get("/api/v1/me", headers=auth_headers(user["access_token"])).json()

    assert me["settings"]["platform_theme"] == "material"
    assert me["settings"]["theme"] == "ember"
    assert me["settings"]["language"] == "ar"


def test_two_accounts_never_share_preferences(client, user, second_user):
    _patch(client, user, {"platform_theme": "ios", "density": "compact", "color_theme": "bsocial-light"})
    _patch(client, second_user, {"platform_theme": "material"})

    mine = _get(client, user).json()
    theirs = _get(client, second_user).json()

    assert mine["platform_theme"] == "ios" and mine["density"] == "compact"
    assert theirs["platform_theme"] == "material"
    assert theirs["density"] == "comfortable"
    assert theirs["color_theme"] == "bsocial-dark"


def test_preferences_need_a_session(client):
    assert client.get("/api/v1/me/preferences").status_code == 401
    assert client.patch("/api/v1/me/preferences", json={"density": "compact"}).status_code == 401
