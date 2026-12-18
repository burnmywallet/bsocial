# API reference

Base path: `/api/v1`. JSON in, JSON out. Errors always look like:

```json
{ "error": { "code": "validation_error", "message": "Request validation failed", "details": [] } }
```

Authenticated requests send `Authorization: Bearer <access token>`. The refresh token travels in the `bsocial_refresh` httpOnly cookie; cookie-based refresh additionally requires `X-CSRF: 1`.

Interactive OpenAPI docs: `/api/docs` (development and staging only).

With Docker Compose only the web container publishes a port, so the API is reached
through it: `http://localhost:8080/api/v1/...` and `http://localhost:8080/api/docs`.
The API container listens on `api:8000` inside the Compose network. Running the API
directly with `uvicorn` (local development) serves it on `http://localhost:8000`.

## System

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/health` | – | Liveness with version and environment |
| GET | `/health/ready` | – | Readiness, includes a database round-trip |

## Auth

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| POST | `/auth/register` | – | Create an account; returns access token + user, sets refresh cookie |
| POST | `/auth/login` | – | Sign in; `totp_code` required when 2FA is enabled (`code: totp_required` otherwise) |
| POST | `/auth/refresh` | cookie | Rotate the refresh token, return a new access token |
| POST | `/auth/logout` | Bearer | Revoke the current session |
| POST | `/auth/logout-all` | Bearer | Revoke every session of the user |
| GET | `/auth/sessions` | Bearer | Active sessions with `current` flag |
| DELETE | `/auth/sessions/{id}` | Bearer | Revoke one session |
| GET | `/auth/login-history` | Bearer | Last 20 sign-in attempts |
| POST | `/auth/email/verify-request` | Bearer | Send a fresh verification link |
| POST | `/auth/email/verify` | – | Consume a verification token |
| POST | `/auth/password/forgot` | – | Always 200; sends a reset link when the account exists |
| POST | `/auth/password/reset` | – | Set a new password, revoke all sessions |
| POST | `/auth/password/change` | Bearer | Change password with the current one; other sessions are revoked |
| POST | `/auth/2fa/setup` | Bearer | Generate a TOTP secret and otpauth URL |
| POST | `/auth/2fa/enable` | Bearer | Verify a code, enable 2FA, return backup codes |
| POST | `/auth/2fa/disable` | Bearer | Disable with password (+ code when enabled) |
| POST | `/auth/2fa/backup-codes` | Bearer | Regenerate backup codes |

## Account

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/me` | Bearer | Full account, profile and settings |
| PATCH | `/me/profile` | Bearer | Update profile fields (validated, audited) |
| PATCH | `/me/settings` | Bearer | Theme, language, privacy and notification settings |
| POST | `/me/avatar` | Bearer | Multipart upload; validated, cropped, converted to WebP |
| DELETE | `/me/avatar` | Bearer | Remove the avatar |
| POST | `/me/cover` | Bearer | Multipart upload for the cover photo |
| DELETE | `/me/cover` | Bearer | Remove the cover |
| GET | `/me/follow-requests` | Bearer | Pending follow requests |
| POST | `/me/follow-requests/{id}/accept` | Bearer | Accept |
| POST | `/me/follow-requests/{id}/decline` | Bearer | Decline |
| GET | `/me/blocks` | Bearer | Blocked accounts |
| POST | `/me/deactivate` | Bearer | Deactivate (password required) |
| DELETE | `/me` | Bearer | Delete and anonymise (password + username confirmation) |
| GET | `/me/export` | Bearer | Download account data as JSON |

## Users

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/users?q=&limit=&offset=` | optional | Directory; excludes self and blocked accounts |
| GET | `/users/{username}` | optional | Public profile; `restricted: true` for private profiles |
| GET | `/users/{username}/followers` | optional | Paginated followers (403 when the profile is private and the viewer is not an accepted follower, or when either side blocks the other) |
| GET | `/users/{username}/following` | optional | Paginated following (same 403 rule as followers) |
| POST | `/users/{username}/follow` | Bearer | Follow or create a request |
| DELETE | `/users/{username}/follow` | Bearer | Unfollow |
| POST | `/users/{username}/block` | Bearer | Block (removes follows in both directions) |
| DELETE | `/users/{username}/block` | Bearer | Unblock |

## Media

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| GET | `/media/{id}?variant=full\|thumb` | optional | Streams stored media; private media returns 404 to non-owners |

## Admin (role: admin)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/admin/users?q=&status=` | Account list with search and status filter |
| POST | `/admin/users/{id}/suspend` | Suspend with reason and optional duration |
| POST | `/admin/users/{id}/ban` | Ban with reason |
| POST | `/admin/users/{id}/reinstate` | Return an account to active |
| GET | `/admin/stats` | Totals, active users, new users, verified, suspended, storage |
| GET | `/admin/audit-logs` | Audit trail, newest first |

## Rate limits

| Scope | Default |
| --- | --- |
| Login per IP | 10 / minute |
| Registration per IP | 20 / hour |
| Password reset per IP | 10 / hour |
| Uploads per user | 60 / hour |
| All API traffic per IP | 600 / minute |

Exceeding a limit returns `429` with `error.code = rate_limited` and `details.retry_after_seconds`.
