# Technical risks

| Risk | Impact | Mitigation | Status |
| --- | --- | --- | --- |
| Refresh-token theft | Account takeover | Rotation with replay detection revokes the whole session family; httpOnly + SameSite cookie; CSRF header required for cookie refresh | Implemented, tested |
| Email delivery in development | Verification/reset untestable | Console backend writes to `email_outbox`; `/dev/outbox` is development-only and never mounted in production | Implemented |
| Upload abuse (malicious files, huge images) | Storage exhaustion, RCE attempts | Magic-byte validation, size and pixel caps, re-encode through Pillow to WebP (never serve the original bytes), filenames generated server-side | Implemented, tested |
| Private content leakage | Privacy breach | One decision point per object (`can_view_profile`) shared by detail and list routes, `include_birthday` off unless a path asks for it, 404 for private media to non-owners, tests assert restricted responses | Implemented, tested |
| Rate limiting in a multi-worker deployment | Brute force bypass | `RateLimitBackend` protocol; the in-process backend is single-worker only. Redis backend required before horizontal scaling | Documented gap |
| Account enumeration | Privacy | Login and password-reset responses are identical for unknown emails; failed attempts are logged without revealing existence | Implemented, tested |
| Large feed queries | Slow responses at scale | Keyset pagination and indexes planned from phase 2; `OFFSET` only for admin lists | Planned |
| Media storage growth | Cost | Storage abstraction, quotas and cleanup job in phase 2; metadata-only rows today | Planned |
| Dependency drift | Supply-chain risk | Pinned ranges, `pip install -e .[dev]` in CI, Dependabot recommended | Partial |
| Local Python 3.10 sandbox vs 3.12 target | Behaviour differences | Docker and CI both use 3.12; code avoids 3.12-only syntax so tests also run locally | Documented |
| SQLite used as a test shortcut | Untested SQL behaviour | Tests run against real PostgreSQL started by `pgserver`, with the same Alembic migrations as production | Implemented |
