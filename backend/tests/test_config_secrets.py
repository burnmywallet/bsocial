"""The application must refuse to start with a published placeholder secret.

A 33-character placeholder passes the length check but is public knowledge: anyone
could forge access tokens and decrypt stored TOTP secrets with it.
"""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from app.core.config import Settings

PLACEHOLDERS = [
    "change-me-to-a-long-random-string",
    "dev-only-insecure-secret-change-me-please-32chars",
    "changeme-changeme-changeme-changeme",
    "insecure-secret-key-for-development-only",
    "your-secret-key-goes-here-please-replace-me",
    "example-secret-key-example-secret-key",
]


@pytest.mark.parametrize("value", PLACEHOLDERS)
def test_placeholder_secret_is_rejected(value):
    with pytest.raises(ValidationError):
        Settings(secret_key=value, _env_file=None)


def test_short_secret_is_rejected():
    with pytest.raises(ValidationError):
        Settings(secret_key="too-short", _env_file=None)


def test_real_secret_is_accepted():
    settings = Settings(
        secret_key="n7Q2fZ1sWc9rTb4yHk6Lm3Px8Vd5Ja0E-uRgSiCoNw", _env_file=None
    )
    assert len(settings.secret_key) >= 32


def test_env_example_does_not_ship_a_secret():
    from pathlib import Path

    example = Path(__file__).resolve().parents[2] / ".env.example"
    line = next(line for line in example.read_text().splitlines() if line.startswith("SECRET_KEY="))
    assert line.strip() == "SECRET_KEY=", "the example must not contain a usable placeholder key"
