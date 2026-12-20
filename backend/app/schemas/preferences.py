"""The display preferences contract."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict


class PreferencesOut(BaseModel):
    platform_theme: str  # auto | material | ios
    color_theme: str  # bsocial-dark | bsocial-light | midnight | ember
    language: str  # en | ar
    density: str  # comfortable | compact


class PreferencesUpdate(BaseModel):
    """Any subset. A key left out keeps its value; a key sent as null is ignored.

    Values are plain strings so the endpoint can answer 400 with the list of choices
    instead of a schema error.
    """

    # An unknown key is carried through on purpose, so the service can answer 400 with
    # "unknown preference: ..." instead of the schema silently dropping it.
    model_config = ConfigDict(extra="allow")

    platform_theme: str | None = None
    color_theme: str | None = None
    language: str | None = None
    density: str | None = None
