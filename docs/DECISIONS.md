# Engineering decisions

Decisions taken while building Bsocial, with the reasoning that produced them. Anything reversible is listed with what would make us revisit it.

## D1 — Brand and repository

Product name **Bsocial**, slogan *Connect. Share. Belong.*, repository `burnmywallet/bsocial`. Palette derives from the owner-supplied artwork: near-black surfaces, violet primary (`#8b5cf6`), orange accent (`#ff7a2f`), gradient `orange → violet`. The logo in `frontend/public/logo.svg` is an original mark built from the letter B and the same gradient, not a copy of any third-party asset.

## D2 — Token model

Access token: HS256 JWT, 15 minutes, carries `sub`, `sid`, `role`. Refresh token: opaque 40-byte random value, hashed in the database, rotated on every use, delivered as an httpOnly SameSite=Lax cookie scoped to `/api/v1/auth`.

Why not longer-lived access tokens: revocation. Because every request re-reads the session row, revoking a session kills access immediately; a 15-minute token bounds the damage if a token leaks.

Why HS256 from the standard library instead of `python-jose`: fewer dependencies, no abandoned-library risk, and the signing code is ~30 lines that are directly tested (including a forged-signature test).

## D3 — Password hashing: scrypt

scrypt (N=2^14, r=8, p=1) from `hashlib`. No bcrypt dependency, no 72-byte truncation surprise, memory-hard by design. Password policy: 10–128 characters, at least three of four character classes, no leading/trailing whitespace.

## D4 — CSRF for cookie refresh

Refresh via cookie requires the `X-CSRF: 1` header, which a cross-origin form cannot set. The SPA always sends it. A body-supplied refresh token is also accepted for non-browser clients and tests.

## D5 — Two-factor storage

TOTP secret encrypted with Fernet, key derived from `SECRET_KEY` via SHA-256; backup codes stored as SHA-256 hashes and marked used on first use. If `SECRET_KEY` rotates, users must re-enrol — documented in `SECURITY.md`.

## D6 — Enums as VARCHAR + CHECK

`Enum(..., native_enum=False)` produces a varchar column with a CHECK constraint instead of a PostgreSQL enum type. Adding a value later is a normal migration rather than an `ALTER TYPE` dance, and the schema stays portable.

## D7 — Media pipeline

Uploads are validated by magic bytes, capped by size and pixel count, and always re-encoded to WebP (plus a thumbnail). The original bytes are never stored or served, which removes a large class of "polyglot file" attacks. Storage is behind a `StorageBackend` protocol; `LocalStorage` in development, S3-compatible in production.

## D8 — Rate limiting abstraction

`RateLimitBackend` protocol with an in-memory sliding window. Correct for one worker. Multi-worker deployments must supply a shared backend; this is an explicit, documented gap rather than a silent bug.

## D9 — Email

`EmailSender` writes every message to `email_outbox`, then either logs it (development) or sends it over SMTP. Development gets a working verification flow without an SMTP account, and production keeps a delivery record with error text.

## D10 — Tests against real PostgreSQL

The suite starts a real PostgreSQL instance (`pgserver`) and applies the same Alembic migrations as production. SQLite was rejected: it would hide constraint, index and transaction behaviour that the product depends on.

## D11 — Frontend state

TanStack Query owns server state; React context owns session, theme and language. No global store. Access token in memory only (never `localStorage`), which is why refresh-on-load is part of the auth provider.

## D12 — i18n and RTL

A small typed dictionary module rather than a framework: two languages, compile-time key checking, no runtime dependency. `dir` and `lang` are set on `<html>`, so browser-native behaviour (scrollbars, form controls, bidi text) follows automatically. Arabic uses `IBM Plex Sans Arabic` with `Inter` as fallback.

## D13 — Themes

Four themes as CSS custom properties on `[data-theme]`: Bsocial Dark (default), Bsocial Light, Midnight, Ember. Components reference semantic classes, so a new theme is a block of variables, not a refactor. The user's choice persists to `localStorage` and to their server-side settings.

## D14 — Account deletion

Soft deletion with anonymisation: username becomes `deleted_<id-prefix>`, email moves to an invalid `@deleted.bsocial.invalid` address, password hash is replaced with an unusable marker, media is removed from storage and the profile is emptied. Sessions are revoked. Rows stay for referential integrity (audit logs, future posts), which is why `login_events.user_id` uses `ON DELETE SET NULL`.

## D15 — Deployment shape

One Compose file: `db` (PostgreSQL 16), `api` (uvicorn), `web` (nginx serving the built SPA and proxying `/api`). Same origin in production removes CORS from the picture and lets the refresh cookie stay `SameSite=Lax`.

## D16 — Media visibility follows the account, deny by default

Uploads inherit their owner's visibility (`private` account → `private` media), and the
media endpoint asks the single `can_view_profile` function before serving a byte. This
closed a real hole: an avatar uploaded by a private account was readable by anyone holding
the URL, because media had a visibility column that nothing ever set.

Two supporting rules came with it:

- **Non-active accounts do not exist.** A banned, suspended, deactivated or deleted account
  returns 404 from every public user endpoint, including followers lists, for everyone but
  an administrator. Enumerating accounts by status is not a feature.
- **Deletion takes its relationships with it.** Deleting an account removes its follow
  rows, block rows, sessions, refresh tokens, email tokens and 2FA codes, so no other
  account is left pointing at a `deleted_xxx` ghost.

Cache headers follow the same decision: public-profile media stays `immutable`, anything
served from a private context is `private, no-store`, so a shared cache can never hold
private content.

## D17 — Placeholder secrets are rejected at startup

`SECRET_KEY` is required (no default) **and** validated against the placeholders that
appear in documentation: `change-me`, `changeme`, `insecure`, `dev-only`, `placeholder`,
`your-secret`, `example-secret`, `please-change`, `replace-me`, plus a minimum character
variety check. A 33-character placeholder passes a length check while being public
knowledge — the app would start with a signing key anyone can forge tokens and decrypt
stored TOTP secrets with. `.env.example` now ships `SECRET_KEY=` empty, so Compose's
`${SECRET_KEY:?}` refuses to start until a real value is generated.

## Open questions for the owner

- Domain and public URL for production (affects `PUBLIC_BASE_URL`, cookie security flags and email links).
- Whether email verification should be mandatory before posting in phase 2 (currently accounts work unverified, with a visible banner).
- Object storage provider for production media (S3, Cloudflare R2, or self-hosted MinIO).
