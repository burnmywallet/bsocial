# Technical risks

| Risk | Impact | Mitigation | Status |
| --- | --- | --- | --- |
| Refresh-token theft | Account takeover | Rotation with replay detection revokes the whole session family; httpOnly + SameSite cookie; CSRF header required for cookie refresh | Implemented, tested |
| Email delivery in development | Verification/reset untestable | Console backend writes to `email_outbox`; `/dev/outbox` is development-only and never mounted in production | Implemented |
| Upload abuse (malicious files, huge images) | Storage exhaustion, RCE attempts | Magic-byte validation, size and pixel caps, re-encode through Pillow to WebP (never serve the original bytes), filenames generated server-side | Implemented, tested |
| Private content leakage | Privacy breach | One decision point per object (`can_view_profile`) shared by detail and list routes, `include_birthday` off unless a path asks for it, 404 for private media to non-owners, tests assert restricted responses | Implemented, tested |
| Rate limiting in a multi-worker deployment | Brute force bypass | `RateLimitBackend` protocol; the in-process backend is single-worker only. Redis backend required before horizontal scaling | Documented gap |
| Account enumeration | Privacy | Login and password-reset responses are identical for unknown emails; failed attempts are logged without revealing existence | Implemented, tested |
| Large feed queries | Slow responses at scale | Keyset pagination, covering indexes, and a page-scoped permission context so the statement count does not grow with the number of rows; `tests/test_performance.py` fails if it does. `OFFSET` only for admin lists | Implemented, tested |
| Media storage growth | Cost | Upload validation caps size and pixels and re-encodes to WebP; a quota per account and a cleanup job for orphans are not built yet, and storage is a local volume rather than object storage | Partial |
| Dependency drift | Supply-chain risk | Pinned ranges and a committed lockfile; no automated update pull requests yet, so updates are manual | Partial |
| Local Python 3.10 sandbox vs 3.12 target | Behaviour differences | Docker and CI both use 3.12; code avoids 3.12-only syntax so tests also run locally | Documented |
| SQLite used as a test shortcut | Untested SQL behaviour | Tests run against real PostgreSQL started by `pgserver`, with the same Alembic migrations as production | Implemented |
| Single-worker rate limiting | Limits stop working when the API is scaled out | One in-memory `RateLimitBackend`; run one worker, or add the Redis backend before horizontal scaling | Documented gap |
| Media on a local volume | A second API node cannot see another's uploads | Storage goes through `media_service.storage`; object storage is the change, not yet made | Documented gap |
| No metrics or tracing | Incidents are diagnosed from logs alone | JSON logs with request ids, `/health` and `/health/ready`, admin system health; a metrics endpoint is not built | Documented gap |
| Plain HTTP by default | Cookies and passwords on the wire | Compose binds to loopback and serves HTTP; TLS belongs to a proxy in front, with `REFRESH_COOKIE_SECURE=true` and `HSTS_ENABLED=true` | Operator step |
| Rolling back the sticker migration | `alembic downgrade` stops on a database that holds sticker-only posts | `8f3c1d2a9b47` counts those rows and refuses before touching anything, printing the `SELECT` that lists them; give them text or delete them, then run the downgrade again. A refused downgrade changes nothing | Documented, tested |
| Rolling back the page-story migration | `alembic downgrade` stops on a database that holds stories a page published | `9f2a7c4d1e83` counts them and refuses before touching anything, printing the `SELECT` that lists them; dropping the column would turn a page's story into a personal one under whoever published it. Delete or move them, then run the downgrade again. A refused downgrade changes nothing | Documented, tested |
