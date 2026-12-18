# Security policy

## Reporting a vulnerability

Email **security@burnmywallet.dev** with a description, reproduction steps and the affected endpoint. Please do not open a public issue for security problems. You will get an acknowledgement within 72 hours.

## What Bsocial already does

- **Secrets:** `SECRET_KEY` has no default and the app refuses placeholder values (documented example strings) at startup; `.env.example` ships it empty so Compose stops before running with a public key.
- **Passwords:** scrypt (N=2^14, r=8, p=1) with a 16-byte random salt; policy enforced server-side.
- **Tokens:** 15-minute HS256 access tokens; opaque refresh tokens stored only as SHA-256 hashes, rotated on every use, with replay detection that revokes the whole session family.
- **Cookies:** refresh cookie is `httpOnly`, `SameSite=Lax`, scoped to `/api/v1/auth`, and cookie-based refresh requires the `X-CSRF: 1` header.
- **Two-factor:** TOTP with an encrypted secret plus eight single-use hashed backup codes.
- **Authorisation:** every protected route re-loads the user and session from the database; roles are checked server-side (`require_roles`). The client never decides permissions.
- **Privacy:** a single `can_view_profile` function decides what a viewer may see, and the media endpoint uses the same function, so a private account's photos are as private as its profile. Non-active accounts (banned, suspended, deactivated, deleted) return 404 to everyone but administrators. Denied reads return 404 rather than 403 so existence is not confirmed.
- **Input:** Pydantic validation on every request; SQLAlchemy parameterised queries only.
- **Uploads:** magic-byte validation, size and pixel caps, re-encode to WebP, server-generated filenames, no original bytes served.
- **Abuse:** per-IP and per-user rate limits on login, registration, reset, uploads and global API traffic; account lockout after five failed sign-ins.
- **Headers:** CSP, `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, COOP; HSTS when `HSTS_ENABLED=true`.
- **Audit:** security-relevant actions (login, password change, 2FA changes, moderation, deletion) are written to `audit_logs` with actor, IP and user agent.
- **Enumeration:** login and password-reset responses do not reveal whether an account exists.

## Operational requirements

- Set a strong, unique `SECRET_KEY` and keep it out of source control. Rotating it invalidates access tokens and forces 2FA re-enrolment (the TOTP secret is encrypted with a key derived from it).
- Run behind TLS in production and set `REFRESH_COOKIE_SECURE=true` and `HSTS_ENABLED=true`.
- Use a shared rate-limit backend before running more than one API worker (see `docs/DECISIONS.md`, D8).
- Back up the database and the media volume together; media keys are stored in the database.
