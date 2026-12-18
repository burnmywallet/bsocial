# Bsocial

**Connect. Share. Belong.** — a modern, open-source social network platform.

![Bsocial](docs/brand/bsocial-hero.jpg)

Bsocial is a real, database-driven social platform: FastAPI + PostgreSQL on the back end, React + TypeScript on the front, with accounts, profiles, a follow graph, privacy controls, four visual themes and full Arabic/English (RTL/LTR) support.

Developed by **BurnMyWallet**. Licensed under the MIT License.

---

## Status

Phase 1 is complete and tested. Every feature below is wired end to end: UI → API → PostgreSQL, with permissions and validation enforced on the server.

| Area | What works |
| --- | --- |
| Accounts | Register, sign in/out, email verification, password reset, account deactivation and deletion |
| Sessions | JWT access tokens, rotating refresh tokens with reuse detection, device list, per-session revoke, login history |
| Security | scrypt password hashing, two-factor (TOTP + backup codes), lockout after repeated failures, rate limiting, RBAC, audit log, security headers |
| Profiles | Display name, bio, location, website, birthday with its own visibility, avatar and cover uploads (validated, resized, WebP), public/private profiles |
| Social graph | Follow/unfollow, follow requests for private profiles, followers/following lists, blocking, people directory |
| Privacy | Private profiles, per-field visibility, blocked accounts hidden from search, data export |
| Admin | Platform statistics, account search, suspend/ban/reinstate, audit trail |
| Interface | Four themes (Bsocial Dark, Bsocial Light, Midnight, Ember), Arabic/English with RTL, responsive desktop/mobile layouts, skeletons, toasts, modals |

Phases 2–6 (posts, feed, stories, reels, messenger, groups, pages, search, full moderation) are specified in [docs/ROADMAP.md](docs/ROADMAP.md). The interface deliberately contains no placeholder buttons: anything not built yet is not shown.

## Stack

- **Backend:** Python 3.12, FastAPI, SQLAlchemy 2, Alembic, Pydantic v2, PostgreSQL, WebSockets (phase 3)
- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, TanStack Query, React Router, React Hook Form, Zod, Lucide
- **Infrastructure:** Docker, Docker Compose, GitHub Actions
- **Testing:** Pytest (real PostgreSQL), Vitest, React Testing Library, Playwright

## Quick start (Docker Compose)

The same steps apply on Linux and, on Windows, inside a WSL 2 shell. The Windows route is
proposed rather than tested; see [Running on Linux](#running-on-linux) and
[Running on Windows](#running-on-windows).

```bash
cp .env.example .env
```

Then edit `.env` before the first start. `.env.example` ships an empty `SECRET_KEY`, so
generate one:

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(48))"
```

and set these three values in `.env`:

```
SECRET_KEY=<the value printed above>
PUBLIC_BASE_URL=http://localhost:8080
CORS_ORIGINS=http://localhost:8080
```

The API refuses to start with an empty or missing `SECRET_KEY`, with anything shorter than 32
characters, with a documented placeholder such as `change-me-...`, and with a value that has
fewer than 16 distinct characters. A generated value passes all four checks; Compose also
stops before starting the containers when `SECRET_KEY` is empty.

```bash
docker compose up --build
```

- Web app: **http://localhost:8080**
- API (through the web container's `/api` proxy): **http://localhost:8080/api/v1/health**
- Interactive API docs: **http://localhost:8080/api/docs** (development only; disabled in production)

`PUBLIC_BASE_URL` is the address the API puts into email verification and password reset
links, so it has to be the URL a person opens in the browser. `CORS_ORIGINS` matters only
for cross-origin calls: under Compose the browser talks to one origin, nginx serves the SPA
and forwards `/api/` to the API, so no cross-origin request is made and CORS is not what
makes the setup work. `.env.example` ships `http://localhost:5173` for both values because
that is the local-development origin; set them to `http://localhost:8080` here, or to
`http://localhost:<WEB_PORT>` if you change the published port.

Only the web container publishes a port. The API container is reachable on the Compose
network as `api:8000` and nginx forwards `/api/` to it, which keeps a single origin for
the browser (the refresh cookie stays `SameSite=Lax`). Direct access to `:8000` belongs to
local development, not to Compose.

If you need the API port exposed for debugging, add it in a local override file instead
of editing the tracked compose file:

```yaml
# docker-compose.override.yml (not committed)
services:
  api:
    ports:
      - "8000:8000"
```

Create the first administrator:

```bash
docker compose exec api python -m scripts.seed --admin-email you@example.com --admin-password 'Str0ngPassw0rd!'
```

`--admin-username` defaults to `admin`; `--demo-users N` additionally creates N demo
accounts. Seeded accounts are real accounts with real credentials.

## Running on Linux

For this path the host needs Docker Engine with the Compose v2 plugin, Git, and Python 3
(only to generate the secret below; any random-string generator will do). Everything
else (PostgreSQL, the API, the web server) runs as containers. If you would rather run the
services directly, see [Local development](#local-development-without-docker), which has its
own prerequisites.

`docker compose version` must print a v2 release: the compose file uses the v2 format
(top-level `name:`), so the legacy `docker-compose` binary will not read it.

**Steps**

```bash
git clone https://github.com/burnmywallet/bsocial.git
cd bsocial
cp .env.example .env
python3 -c "import secrets; print(secrets.token_urlsafe(48))"   # paste into SECRET_KEY
```

Set `PUBLIC_BASE_URL=http://localhost:8080` and `CORS_ORIGINS=http://localhost:8080` in
`.env` as described in the quick start, then:

```bash
docker compose up --build
```

The first start does this, in order:

1. `db` starts PostgreSQL 16 with `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB`
   from `.env` (all default to `bsocial`), and gets a healthcheck.
2. `api` waits for that healthcheck, runs `alembic upgrade head`, then starts uvicorn on
   port 8000 inside the Compose network. Migrations are automatic; there is no separate
   migration step.
3. `web` builds the SPA and serves it through nginx, which forwards `/api/` to `api:8000`.

Then open **http://localhost:8080**, create the first administrator with the seed command
above, and sign in.

**Other `.env` values**

- `SECRET_KEY` is empty in `.env.example` and has no default in the application. Compose
  refuses to start without a value (`SECRET_KEY:?Set SECRET_KEY in your .env file`), and the
  API itself rejects a missing or empty key, anything under 32 characters, a documented
  placeholder such as `change-me-...`, and a string with fewer than 16 distinct characters.
  Set the value you generated above.
- `DATABASE_URL` from `.env` is not used by Compose: the `api` service builds its own URL
  from the `POSTGRES_*` values with host `db`. It matters for local development only.

**Data and lifecycle**

```bash
docker compose stop        # stop the containers, keep the data
docker compose down        # remove the containers, keep the volumes
docker compose down -v     # remove the containers and both volumes (accounts and uploads are lost)
```

Accounts and uploads live in the `db_data` and `media_data` named volumes. If port 8080 is
already in use, set `WEB_PORT=8081` in `.env` and update `PUBLIC_BASE_URL` and
`CORS_ORIGINS` to match.

## Local development (without Docker)

Needs Python 3.12, Node 22 (the version CI and the frontend image use) and a PostgreSQL 16
server.

From the repository root, create the environment file and a secret first:

```bash
cp .env.example .env
python3 -c "import secrets; print(secrets.token_urlsafe(48))"   # set SECRET_KEY in .env
```

Backend:

```bash
cd backend
python3.12 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
python scripts/devdb.py     # optional: starts a bundled PostgreSQL and prints the DATABASE_URL to use
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

Frontend:

```bash
cd frontend
npm install
npm run dev     # http://localhost:5173, proxies /api to :8000
```

In this mode the API docs are on **http://localhost:8000/api/docs**, because nothing is
proxying port 8000. Emails (verification, password reset) are written to the log and to
the `email_outbox` table in development; `GET /api/v1/dev/outbox` lists them and is never
mounted in production.

## Tests

```bash
cd backend && pytest -q          # the full backend suite, against a real PostgreSQL database
cd frontend && npm test          # Vitest + React Testing Library
```

The backend suite starts its own PostgreSQL instance (via `pgserver`) and applies the Alembic migrations, so it exercises the same schema production uses.

## Running on Windows

**The WSL 2 route below is proposed and has not been tested by the maintainers.** CI and the
reference development environment are Linux. The containers are Linux containers either
way, so this is the same set of commands run inside a Linux environment; nothing
Windows-specific is expected beyond Docker Desktop itself, but treat it as unverified.

1. Install **Docker Desktop** and enable the **WSL 2** backend: Settings → General →
   "Use the WSL 2 based engine". Install a WSL 2 distribution such as Ubuntu.
2. Keep the repository inside the Linux filesystem, for example `~/bsocial`, rather than
   under `/mnt/c/...`; file watching and file permissions behave better there.
3. From the **WSL 2 shell**, follow [Running on Linux](#running-on-linux) as written. In this
   order: clone, create `.env`, generate the secret, set the three values, then start.

   ```bash
   git clone https://github.com/burnmywallet/bsocial.git ~/bsocial
   cd ~/bsocial
   cp .env.example .env
   python3 -c "import secrets; print(secrets.token_urlsafe(48))"
   ```

   Put that value in `SECRET_KEY`, and set `PUBLIC_BASE_URL` and `CORS_ORIGINS` to
   `http://localhost:8080`, then:

   ```bash
   docker compose up --build
   ```

4. Open **http://localhost:8080** in the Windows browser. WSL 2 usually forwards localhost
   to the Windows host, so this normally works; if the address does not resolve, use the
   WSL 2 distribution's own address instead.

**Native PowerShell / CMD without WSL 2 is not supported.** The stack relies on Unix paths
(`/app/var/media`) and shell commands, and the compose file uses named volumes and
healthcheck-gated startup; running it through native Windows Docker without the WSL 2
backend leads to permission and path failures that are not supported.

If you develop without Docker on Windows, use WSL 2 and follow
[Local development](#local-development-without-docker) inside it. The backend tests start
their own PostgreSQL, so no Windows-native PostgreSQL install is needed.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `SECRET_KEY` error on `docker compose up` | Compose refuses to start without a secret | `cp .env.example .env`, set `SECRET_KEY` to a long random string |
| `502` from `http://localhost:8080/api/...` | API container not healthy yet, or migrations failed | `docker compose logs api`: the api command runs `alembic upgrade head` before uvicorn |
| Login works but the session drops on refresh | Refresh cookie rejected | Serve over `http://localhost` in development; in production set `REFRESH_COOKIE_SECURE=true` and use HTTPS |
| Slow builds or `permission denied` on Windows | The repository sits on the Windows filesystem under `/mnt/c` | Move the repository into the WSL 2 filesystem (for example `~/bsocial`) and run Compose from there |
| Emails never arrive | Development email backend | They are logged and stored in `email_outbox`; read them at `/api/v1/dev/outbox` |
| `port is already allocated` | 8080 in use | Set `WEB_PORT=8081` in `.env` |
| `pytest` cannot connect to PostgreSQL | No local server | Run `python scripts/devdb.py` from `backend/` first (starts a bundled PostgreSQL), or point `DATABASE_URL` at your own |

## Project layout

```
backend/    FastAPI app, models, services, Alembic migrations, tests
frontend/   React app, design system, i18n, themes, tests
docs/       Architecture, database, roadmap, risks, decisions, API reference
```

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Database schema](docs/DATABASE.md)
- [Roadmap](docs/ROADMAP.md)
- [Technical risks](docs/RISKS.md)
- [Coding standards](docs/CODING_STANDARDS.md)
- [Engineering decisions](docs/DECISIONS.md)
- [API reference](docs/API.md)
- [Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md) · [Changelog](CHANGELOG.md)

---

Bsocial — Connect. Share. Belong. Developed by BurnMyWallet.
