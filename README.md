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

The same three commands work on Linux and, on Windows, inside a WSL 2 shell. See
[Running on Linux](#running-on-linux) and [Running on Windows](#running-on-windows).

```bash
cp .env.example .env          # then set SECRET_KEY
docker compose up --build
```

- Web app: **http://localhost:8080**
- API (through the web container's `/api` proxy): **http://localhost:8080/api/v1/health**
- Interactive API docs: **http://localhost:8080/api/docs** (development only; disabled in production)

Only the web container publishes a port. The API container is reachable on the Compose
network as `api:8000` and nginx forwards `/api/` to it, which keeps a single origin for
the browser (the refresh cookie stays `SameSite=Lax` and there is no CORS to configure).
Direct access to `:8000` belongs to local development, not to Compose.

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

Docker Compose is the supported path, and the only thing that has to be installed on the
host: PostgreSQL, the API and the web server all run as containers.

**Prerequisites**

- Docker Engine with the Compose v2 plugin. `docker compose version` must print a v2
  release: the compose file uses the v2 format (top-level `name:`), so the legacy
  `docker-compose` binary will not read it.
- Git, and enough memory for PostgreSQL plus the Node build.

**Steps**

```bash
git clone https://github.com/burnmywallet/bsocial.git
cd bsocial
cp .env.example .env
python3 -c "import secrets; print(secrets.token_urlsafe(48))"   # paste into SECRET_KEY in .env
docker compose up --build
```

The first start does this, in order:

1. `db` starts PostgreSQL 16 with `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB`
   from `.env` (all default to `bsocial`), and gets a healthcheck.
2. `api` waits for that healthcheck, runs `alembic upgrade head`, then starts uvicorn on
   port 8000 inside the Compose network.
3. `web` builds the SPA and serves it through nginx, which forwards `/api/` to `api:8000`.

Then open **http://localhost:8080**, create the first administrator with the seed command
above, and sign in.

**Values in `.env` that matter under Compose**

- `SECRET_KEY` is required. Compose refuses to start without it
  (`SECRET_KEY:?Set SECRET_KEY in your .env file`), and the API refuses to run with a
  value shorter than 32 characters.
- `PUBLIC_BASE_URL` and `CORS_ORIGINS` must match the address you open in the browser.
  `.env.example` ships `http://localhost:5173` because that is the local-development
  origin; under Compose set both to `http://localhost:8080` (or to
  `http://localhost:<WEB_PORT>` if you change the port).
- `DATABASE_URL` from `.env` is not used by Compose: the `api` service builds its own URL
  from the `POSTGRES_*` values with host `db`. It still matters for local development.

**Data and lifecycle**

```bash
docker compose stop        # stop the containers, keep the data
docker compose down        # remove the containers, keep the volumes
docker compose down -v     # remove the containers and both volumes (accounts and uploads are lost)
```

Accounts and uploads live in the `db_data` and `media_data` volumes. If port 8080 is
already in use, set `WEB_PORT=8081` in `.env` and update `PUBLIC_BASE_URL` and
`CORS_ORIGINS` to match.

## Local development (without Docker)

Needs Python 3.12, Node 22 (the version CI and the frontend image use) and a PostgreSQL 16
server. If you do not have one, `python scripts/devdb.py` from `backend/` starts a bundled
PostgreSQL and prints the `DATABASE_URL` to use.

Backend:

```bash
cd backend
python3.12 -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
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
proxying port 8000.

Emails (verification, password reset) are written to the log and to the `email_outbox` table in development; `GET /api/v1/dev/outbox` lists them and is never mounted in production.

## Tests

```bash
cd backend && pytest -q          # 91 tests against a real PostgreSQL database
cd frontend && npm test          # Vitest + React Testing Library
cd frontend && npm run e2e       # Playwright end-to-end (needs the stack running)
```

The backend suite starts its own PostgreSQL instance (via `pgserver`) and applies the Alembic migrations, so it exercises the same schema production uses.

## Running on Windows

Docker Compose inside WSL 2 is the supported path. The containers are Linux containers
either way, so the Windows route is the same commands as [Running on Linux](#running-on-linux),
run from a Linux shell.

1. Install **Docker Desktop** and enable the **WSL 2** backend: Settings → General →
   "Use the WSL 2 based engine". Install a WSL 2 distribution (Ubuntu) if you do not have
   one, and make sure Docker Desktop is running before you start.
2. Keep the repository in the Linux filesystem, for example `~/bsocial`, rather than under
   `/mnt/c/...`: file watching and volume permissions behave better there.
3. From the **WSL 2 shell**, follow the Linux steps exactly:

   ```bash
   git clone https://github.com/burnmywallet/bsocial.git ~/bsocial
   cd ~/bsocial
   cp .env.example .env
   python3 -c "import secrets; print(secrets.token_urlsafe(48))"   # paste into SECRET_KEY
   docker compose up --build
   ```

4. Open **http://localhost:8080** in the Windows browser. WSL 2 forwards localhost, and the
   web container publishes the port, so no extra Windows firewall rule is needed for the
   default setup.

**Native PowerShell / CMD without WSL 2 is not supported.** The stack relies on Unix paths
(`/app/var/media`), bind mounts and shell commands; running it through native Windows Docker
without the WSL 2 backend leads to permission and path failures that are not supported.

CI and the reference development environment are Linux, and the Windows instructions are
the Linux commands run inside WSL 2; nothing Windows-specific is required beyond Docker
Desktop itself. If a step fails on your machine, please open an issue with the
`docker compose logs` output.

If you develop without Docker on Windows, use WSL 2 and follow "Local development" inside
it. The backend tests start their own PostgreSQL, so no Windows-native PostgreSQL install
is needed.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `SECRET_KEY` error on `docker compose up` | Compose refuses to start without a secret | `cp .env.example .env`, set `SECRET_KEY` to a long random string |
| `502` from `http://localhost:8080/api/...` | API container not healthy yet, or migrations failed | `docker compose logs api`: the api command runs `alembic upgrade head` before uvicorn |
| Login works but the session drops on refresh | Refresh cookie rejected | Serve over `http://localhost` in development; in production set `REFRESH_COOKIE_SECURE=true` and use HTTPS |
| `permission denied` on the media volume (Windows) | Bind mount from a Windows path | Use the Compose named volume, or move the repo into the WSL 2 filesystem |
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
