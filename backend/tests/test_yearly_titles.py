"""The yearly title: one per membership year, in order, and never the same twice."""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy.exc import IntegrityError

from app.data.titles import TITLE_YEARS, TITLES, title_for_year
from app.models import User, UserTitle
from app.services import titles as title_service
from tests.conftest import auth_headers, register_user


def _backdate(db, user_row: User, years: int, days: int = 0) -> None:
    """Make the account as old as a person who has been here that many years.

    Whole calendar years, not 365-day blocks: a leap year would otherwise leave the account
    one day short of the anniversary the test is about.
    """
    moment = datetime.now(timezone.utc)
    try:
        stamp = moment.replace(year=moment.year - years)
    except ValueError:  # 29 February
        stamp = moment.replace(year=moment.year - years, day=28)
    user_row.created_at = stamp - timedelta(days=days)
    db.commit()


def _user_row(db, account) -> User:
    return db.get(User, uuid.UUID(account["user"]["id"]))


def test_a_new_account_holds_the_first_title(client, user):
    response = client.get("/api/v1/me/titles", headers=auth_headers(user["access_token"]))
    assert response.status_code == 200, response.text
    body = response.json()

    assert body["current"]["year"] == 1
    assert body["current"]["key"] == TITLES[0].key
    assert body["current"]["ar"] == TITLES[0].ar
    assert len(body["history"]) == 1
    assert body["ladder_length"] == TITLE_YEARS


def test_every_completed_year_awards_the_next_title_in_order(client, user, db):
    row = _user_row(db, user)
    _backdate(db, row, years=4)

    body = client.get("/api/v1/me/titles", headers=auth_headers(user["access_token"])).json()

    assert [entry["year"] for entry in body["history"]] == [1, 2, 3, 4, 5]
    assert [entry["key"] for entry in body["history"]] == [title.key for title in TITLES[:5]]
    assert body["current"]["key"] == TITLES[4].key


def test_a_late_registrant_starts_at_year_one_not_at_the_calendar_year(client, db):
    late = register_user(client, display_name="Late Arrival")
    body = client.get("/api/v1/me/titles", headers=auth_headers(late["access_token"])).json()

    # Joined this year, so this is their first year, whatever the calendar says.
    assert body["current"]["year"] == 1
    assert body["current"]["key"] == TITLES[0].key


def test_reading_twice_awards_nothing_twice(client, user, db):
    headers = auth_headers(user["access_token"])
    first = client.get("/api/v1/me/titles", headers=headers).json()
    second = client.get("/api/v1/me/titles", headers=headers).json()

    assert first["history"] == second["history"]
    rows = db.query(UserTitle).filter(UserTitle.user_id == uuid.UUID(user["user"]["id"])).all()
    assert len(rows) == 1


def test_the_same_title_is_never_held_twice_by_one_person(client, user, db):
    row = _user_row(db, user)
    _backdate(db, row, years=2)
    client.get("/api/v1/me/titles", headers=auth_headers(user["access_token"]))

    keys = [
        grant.title_key
        for grant in db.query(UserTitle).filter(UserTitle.user_id == row.id).all()
    ]
    assert len(keys) == len(set(keys))


def test_two_people_may_hold_the_same_title_in_the_same_year(client, user, second_user, db):
    first = _user_row(db, user)
    second = _user_row(db, second_user)
    _backdate(db, first, years=2)
    _backdate(db, second, years=2)

    one = client.get("/api/v1/me/titles", headers=auth_headers(user["access_token"])).json()
    two = client.get("/api/v1/me/titles", headers=auth_headers(second_user["access_token"])).json()

    assert [e["key"] for e in one["history"]] == [e["key"] for e in two["history"]]


def test_the_database_refuses_a_second_title_for_the_same_year(client, user, db):
    row = _user_row(db, user)
    client.get("/api/v1/me/titles", headers=auth_headers(user["access_token"]))
    first = db.query(UserTitle).filter(UserTitle.user_id == row.id).first()

    duplicate = UserTitle(
        user_id=row.id,
        year=first.year,
        title_key=TITLES[7].key,
        title_ar=TITLES[7].ar,
        title_en=TITLES[7].en,
        awarded_at=datetime.now(timezone.utc),
    )
    db.add(duplicate)
    with pytest.raises(IntegrityError):
        db.flush()
    db.rollback()


def test_the_database_refuses_the_same_title_twice_for_one_person(client, user, db):
    row = _user_row(db, user)
    client.get("/api/v1/me/titles", headers=auth_headers(user["access_token"]))
    first = db.query(UserTitle).filter(UserTitle.user_id == row.id).first()

    duplicate = UserTitle(
        user_id=row.id,
        year=9,
        title_key=first.title_key,
        title_ar=first.title_ar,
        title_en=first.title_en,
        awarded_at=datetime.now(timezone.utc),
    )
    db.add(duplicate)
    with pytest.raises(IntegrityError):
        db.flush()
    db.rollback()


def test_the_ladder_ends_after_a_hundred_and_fifty_years(client, user, db):
    row = _user_row(db, user)
    _backdate(db, row, years=200)

    body = client.get("/api/v1/me/titles", headers=auth_headers(user["access_token"])).json()

    assert len(body["history"]) == TITLE_YEARS
    assert body["current"]["year"] == TITLE_YEARS
    assert body["current"]["key"] == TITLES[-1].key
    assert body["next_award_at"] is None


def test_the_next_award_lands_on_the_anniversary(client, user, db):
    row = _user_row(db, user)
    _backdate(db, row, years=1, days=-30)  # one year in, thirty days short of the second

    body = client.get("/api/v1/me/titles", headers=auth_headers(user["access_token"])).json()

    assert body["current"]["year"] == 1
    next_at = datetime.fromisoformat(body["next_award_at"])
    joined = row.created_at if row.created_at.tzinfo else row.created_at.replace(tzinfo=timezone.utc)
    assert next_at.date() == (joined + timedelta(days=365)).date()


def test_the_profile_carries_the_current_title(client, user, second_user):
    mine = client.get("/api/v1/me", headers=auth_headers(user["access_token"])).json()
    assert mine["title"]["year"] == 1
    assert mine["title"]["ar"] == TITLES[0].ar

    public = client.get(
        f"/api/v1/users/{second_user['user']['username']}", headers=auth_headers(user["access_token"])
    )
    assert public.status_code == 200, public.text
    assert public.json()["title"]["key"] == TITLES[0].key


def test_an_anonymous_visitor_sees_a_public_profiles_title(client, user):
    public = client.get(f"/api/v1/users/{user['user']['username']}")
    assert public.status_code == 200, public.text
    assert public.json()["title"]["year"] == 1


def test_the_catalogue_is_a_hundred_and_fifty_distinct_titles():
    assert len(TITLES) == TITLE_YEARS
    assert len({title.key for title in TITLES}) == TITLE_YEARS
    assert len({title.ar for title in TITLES}) == TITLE_YEARS
    assert len({title.en for title in TITLES}) == TITLE_YEARS
    assert [title.year for title in TITLES] == list(range(1, TITLE_YEARS + 1))
    assert title_for_year(0) is None
    assert title_for_year(TITLE_YEARS + 1) is None


def test_membership_years_are_counted_from_the_anniversary():
    joined = datetime(2020, 6, 15, tzinfo=timezone.utc)
    assert title_service.membership_year(joined, datetime(2020, 6, 15, tzinfo=timezone.utc)) == 1
    assert title_service.membership_year(joined, datetime(2021, 6, 14, tzinfo=timezone.utc)) == 1
    assert title_service.membership_year(joined, datetime(2021, 6, 15, tzinfo=timezone.utc)) == 2
    assert title_service.membership_year(joined, datetime(2171, 6, 15, tzinfo=timezone.utc)) == TITLE_YEARS
