"""The display preferences, kept on the account.

Everything a screen needs to draw itself the way the person chose - which shell, which
colours, which language, how dense - lives here and in the settings row, never in the
browser. A phone, a laptop and a tablet sign in to the same account and get the same look.

Values are checked here rather than by a schema, because a preference the app cannot draw
should answer with a sentence that names the choices, not a field dump.
"""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.core.errors import AppError
from app.models import User, UserSettings
from app.models.enums import Language, ThemeName

PLATFORM_THEMES = ("auto", "material", "ios")
DENSITIES = ("comfortable", "compact")
COLOR_THEMES = tuple(theme.value for theme in ThemeName)
LANGUAGES = tuple(language.value for language in Language)


def _bad(message: str) -> AppError:
    return AppError(message, status_code=400, code="invalid_preference")


def settings_of(db: Session, user: User) -> UserSettings:
    settings = user.settings
    if settings is None:
        settings = UserSettings(user_id=user.id)
        db.add(settings)
        db.flush()
    return settings


def read(settings: UserSettings) -> dict:
    return {
        "platform_theme": settings.platform_theme,
        "color_theme": settings.theme.value if isinstance(settings.theme, ThemeName) else settings.theme,
        "language": settings.language.value if isinstance(settings.language, Language) else settings.language,
        "density": settings.density,
    }


def update(db: Session, user: User, patch: dict) -> dict:
    settings = settings_of(db, user)
    for key, value in patch.items():
        if value is None:
            continue
        if key == "platform_theme":
            if value not in PLATFORM_THEMES:
                raise _bad(f"platform_theme must be one of {', '.join(PLATFORM_THEMES)}")
            settings.platform_theme = value
        elif key == "density":
            if value not in DENSITIES:
                raise _bad(f"density must be one of {', '.join(DENSITIES)}")
            settings.density = value
        elif key == "color_theme":
            if value not in COLOR_THEMES:
                raise _bad(f"color_theme must be one of {', '.join(COLOR_THEMES)}")
            settings.theme = ThemeName(value)
        elif key == "language":
            if value not in LANGUAGES:
                raise _bad(f"language must be one of {', '.join(LANGUAGES)}")
            settings.language = Language(value)
        else:
            raise _bad(f"unknown preference: {key}")
    db.flush()
    return read(settings)
