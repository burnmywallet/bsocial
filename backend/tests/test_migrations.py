"""The sticker migration, both directions, against a database of its own.

These run alembic in a subprocess against a scratch database, because a migration is not a
unit of the app session: it has to be exercised the way an operator runs it.
"""

from __future__ import annotations

import os
import subprocess
import sys
import uuid
from pathlib import Path

import psycopg
import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
PREVIOUS_REVISION = "38bca0238587"


def _scratch_database() -> tuple[str, str]:
    """Create an empty database next to the test one; return (url, name)."""
    import pgserver

    server = pgserver.get_server(os.environ["BSOCIAL_PG_DIR"], cleanup_mode=None)
    server.ensure_postgres_running()
    uri = server.get_uri()
    name = f"bsocial_migration_{uuid.uuid4().hex[:8]}"
    admin = psycopg.connect(uri, autocommit=True)
    admin.execute(f"CREATE DATABASE {name}")
    admin.close()
    base, _, query = uri.partition("?")
    url = base.rsplit("/", 1)[0] + f"/{name}" + (f"?{query}" if query else "")
    return url, name


def _alembic(url: str, *args: str) -> subprocess.CompletedProcess:
    env = {**os.environ, "DATABASE_URL": url.replace("postgresql://", "postgresql+psycopg://", 1)}
    # A fixed argument list with no shell, so there is nothing to inject into.
    return subprocess.run(  # noqa: S603
        [sys.executable, "-m", "alembic", *args],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
    )


def _post(connection, *, body: str, sticker_id: str | None) -> None:
    user_id, container_id, content_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    connection.execute(
        "INSERT INTO users (id, email, username, password_hash, role, status, failed_login_count) "
        "VALUES (%s, %s, %s, 'x', 'user', 'active', 0)",
        (user_id, f"{user_id}@example.com", f"user{user_id.hex[:8]}"),
    )
    connection.execute(
        "INSERT INTO content_containers (id, kind, owner_id, is_active) VALUES (%s, 'user', %s, true)",
        (container_id, user_id),
    )
    connection.execute(
        "INSERT INTO content (id, container_id, author_id, content_type, visibility, stream_channel) "
        "VALUES (%s, %s, %s, 'post', 'public', 'feed')",
        (content_id, container_id, user_id),
    )
    connection.execute(
        "INSERT INTO posts (id, content_id, body, sticker_id) VALUES (%s, %s, %s, %s)",
        (uuid.uuid4(), content_id, body, sticker_id),
    )


def _columns(connection) -> set[str]:
    return {
        row[0]
        for row in connection.execute(
            "SELECT column_name FROM information_schema.columns WHERE table_name = 'posts'"
        ).fetchall()
    }


def _body_constraint(connection) -> str:
    rows = connection.execute(
        "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'ck_posts_post_body_not_empty'"
    ).fetchall()
    assert len(rows) == 1, rows
    return rows[0][0]


@pytest.fixture()
def scratch():
    url, name = _scratch_database()
    try:
        yield url
    finally:
        import pgserver

        server = pgserver.get_server(os.environ["BSOCIAL_PG_DIR"], cleanup_mode=None)
        admin = psycopg.connect(server.get_uri(), autocommit=True)
        admin.execute(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")
        admin.close()


def test_upgrade_allows_a_sticker_only_post(scratch):
    assert _alembic(scratch, "upgrade", "head").returncode == 0
    connection = psycopg.connect(scratch, autocommit=True)
    try:
        _post(connection, body="", sticker_id="1f44d")
        assert "sticker_id" in _columns(connection)
        assert "sticker_id" in _body_constraint(connection)
    finally:
        connection.close()


def test_downgrade_refuses_while_a_sticker_only_post_exists(scratch):
    assert _alembic(scratch, "upgrade", "head").returncode == 0
    connection = psycopg.connect(scratch, autocommit=True)
    try:
        _post(connection, body="", sticker_id="1f44d")
        _post(connection, body="with words", sticker_id=None)
    finally:
        connection.close()

    refused = _alembic(scratch, "downgrade", PREVIOUS_REVISION)
    assert refused.returncode != 0
    assert "Downgrade stopped" in refused.stderr
    assert "1 row(s) in posts" in refused.stderr

    # Refused means untouched: the column and the sticker-friendly constraint are still there,
    # and both posts are still exactly as they were.
    connection = psycopg.connect(scratch, autocommit=True)
    try:
        assert "sticker_id" in _columns(connection)
        assert "sticker_id" in _body_constraint(connection)
        bodies = connection.execute("SELECT body FROM posts ORDER BY body").fetchall()
        assert [row[0] for row in bodies] == ["", "with words"]
        stickers = connection.execute("SELECT count(*) FROM posts WHERE sticker_id = '1f44d'").fetchone()
        assert stickers[0] == 1
    finally:
        connection.close()


def test_downgrade_completes_when_nothing_would_be_lost(scratch):
    assert _alembic(scratch, "upgrade", "head").returncode == 0
    connection = psycopg.connect(scratch, autocommit=True)
    try:
        _post(connection, body="with words", sticker_id=None)
    finally:
        connection.close()

    downgraded = _alembic(scratch, "downgrade", PREVIOUS_REVISION)
    assert downgraded.returncode == 0, downgraded.stderr

    connection = psycopg.connect(scratch, autocommit=True)
    try:
        assert "sticker_id" not in _columns(connection)
        assert "sticker_id" not in _body_constraint(connection)
        assert "length(body)" in _body_constraint(connection)
        assert connection.execute("SELECT count(*) FROM posts").fetchone()[0] == 1
    finally:
        connection.close()

    assert _alembic(scratch, "upgrade", "head").returncode == 0
