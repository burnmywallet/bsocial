#!/usr/bin/env bash
# run-first.sh - guided first run of Bsocial on this machine.
#
# It asks a few questions, writes the answers to .env (which git ignores), and starts
# the stack with Docker Compose. It never prints a secret, never sends anything
# anywhere, and never overwrites settings you already have unless you say so.
#
#   ./run-first.sh                 guided setup, then start
#   ./run-first.sh --check         show what it would do, change nothing
#   ./run-first.sh --no-start      write .env, do not start the containers
#   ./run-first.sh --yes           accept the current/default answers without asking
#   ./run-first.sh --force         allow rewriting settings that already exist
#
# Nothing here is a deployment: it is the local, single-machine setup.
# The full guide, from zero to a running stack, is RUN-FIRST.md in this directory.

set -euo pipefail

REPO_ROOT=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
ENV_FILE="$REPO_ROOT/.env"
EXAMPLE_FILE="$REPO_ROOT/.env.example"
COMPOSE_FILE="$REPO_ROOT/docker-compose.yml"

ASSUME_YES=0
NO_START=0
CHECK_ONLY=0
FORCE=0

usage() {
  sed -n '2,16p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

info() { printf '%s\n' "$*"; }
warn() { printf 'warning: %s\n' "$*" >&2; }
die() {
  printf 'error: %s\n' "$*" >&2
  exit 1
}

while [ $# -gt 0 ]; do
  case "$1" in
    -h | --help)
      usage
      exit 0
      ;;
    -y | --yes) ASSUME_YES=1 ;;
    --no-start) NO_START=1 ;;
    --check) CHECK_ONLY=1 ;;
    --force) FORCE=1 ;;
    *)
      die "unknown option: $1 (try --help)"
      ;;
  esac
  shift
done

# ---------------------------------------------------------------- small helpers
env_value() {
  # Read one KEY from .env without sourcing it: the file is data, not code.
  local key="$1"
  [ -f "$ENV_FILE" ] || return 0
  grep -E "^${key}=" "$ENV_FILE" 2>/dev/null | tail -n 1 | cut -d= -f2- || true
}

env_has() { [ -n "$(env_value "$1")" ]; }

set_env() {
  # Replace KEY=... in place, or append it. The value never goes through `eval`.
  local key="$1" value="$2"
  case "$value" in
    *'|'*) die "a value cannot contain '|' (used as the sed delimiter)" ;;
  esac
  if [ -f "$ENV_FILE" ] && grep -qE "^${key}=" "$ENV_FILE"; then
    sed -i "s|^${key}=.*|${key}=${value}|" "$ENV_FILE"
  else
    printf '%s=%s\n' "$key" "$value" >>"$ENV_FILE"
  fi
}

is_placeholder_secret() {
  local value="$1"
  [ -z "$value" ] && return 0
  [ "${#value}" -lt 32 ] && return 0
  local lowered
  lowered=$(printf '%s' "$value" | tr '[:upper:]' '[:lower:]')
  case "$lowered" in
    *change-me* | *changeme* | *change_me* | *insecure* | *dev-only* | *dev_only* | \
      *placeholder* | *your-secret* | *example-secret* | *please-change* | *replace-me*)
      return 0
      ;;
  esac
  return 1
}

generate_secret() {
  if command -v python3 >/dev/null 2>&1; then
    python3 -c 'import secrets; print(secrets.token_urlsafe(48))'
  elif command -v openssl >/dev/null 2>&1; then
    openssl rand -base64 48 | tr -d '\n=+/' | cut -c1-64
  else
    die "need python3 or openssl to generate a secret"
  fi
}

port_in_use() {
  local port="$1"
  command -v python3 >/dev/null 2>&1 || return 1
  python3 - "$port" <<'PY'
import socket
import sys

port = int(sys.argv[1])
sock = socket.socket()
sock.settimeout(0.3)
try:
    # A bind test is what Docker will do, so it answers the same question.
    sock.bind(("127.0.0.1", port))
except OSError:
    sys.exit(0)  # in use
finally:
    sock.close()
sys.exit(1)  # free
PY
}

free_port_from() {
  local candidate="$1"
  while [ "$candidate" -lt 65000 ]; do
    if ! port_in_use "$candidate"; then
      printf '%s\n' "$candidate"
      return 0
    fi
    candidate=$((candidate + 1))
  done
  die "could not find a free port"
}

with_port() {
  # Keep the host a person chose, change only the port.
  local url="$1" port="$2"
  printf '%s\n' "$url" | sed -E "s#^(https?://[^/:]+)(:[0-9]+)?#\1:${port}#"
}

machine_address() {
  # The first non-loopback IPv4 address, used only when binding to the whole LAN.
  if command -v hostname >/dev/null 2>&1; then
    hostname -I 2>/dev/null | tr ' ' '\n' | grep -E '^[0-9]+(\.[0-9]+){3}$' | grep -v '^127\.' | head -n 1 || true
  fi
}

ask() {
  # ask <variable-name> <question> <default>
  local var="$1" question="$2" default="$3" answer=""
  if [ "$ASSUME_YES" -eq 1 ] || [ ! -t 0 ]; then
    printf -v "$var" '%s' "$default"
    return 0
  fi
  printf '%s [%s]: ' "$question" "$default" >&2
  read -r answer || answer=""
  [ -z "$answer" ] && answer="$default"
  printf -v "$var" '%s' "$answer"
}

# ------------------------------------------------------------------- pre-flight
[ -f "$COMPOSE_FILE" ] || die "run this from the Bsocial checkout: $COMPOSE_FILE is missing"
command -v docker >/dev/null 2>&1 || die "Docker is not installed. See docs/LOCAL-UBUNTU.md for the install steps."
if ! docker compose version >/dev/null 2>&1; then
  die "Docker Compose v2 is missing. Install docker-compose-plugin (see docs/LOCAL-UBUNTU.md)."
fi

EXISTING_SECRET=$(env_value SECRET_KEY)
EXISTING_BIND=$(env_value WEB_BIND)
EXISTING_PORT=$(env_value WEB_PORT)
EXISTING_URL=$(env_value PUBLIC_BASE_URL)
EXISTING_ORIGINS=$(env_value CORS_ORIGINS)
EXISTING_DB_PASSWORD=$(env_value POSTGRES_PASSWORD)

# ------------------------------------------------------------------- questions
DEFAULT_BIND="${EXISTING_BIND:-127.0.0.1}"
DEFAULT_PORT="${EXISTING_PORT:-8080}"

if [ -n "$EXISTING_URL" ]; then
  DEFAULT_URL="$EXISTING_URL"
else
  DEFAULT_URL="http://127.0.0.1:${DEFAULT_PORT}"
fi

BIND="$DEFAULT_BIND"
PORT="$DEFAULT_PORT"
PUBLIC_URL="$DEFAULT_URL"

if [ "$FORCE" -eq 0 ] && [ -n "$EXISTING_PORT" ] && [ "$ASSUME_YES" -eq 1 ]; then
  # --yes means "accept what is already configured", not "rewrite it".
  info "Keeping the settings already in .env (use --force to change them)."
else
  ask BIND "Address to publish on (127.0.0.1 = this machine only, 0.0.0.0 = the whole network)" "$DEFAULT_BIND"
  ask PORT "Port" "$DEFAULT_PORT"
  if [ -n "$EXISTING_URL" ] && [ "$FORCE" -eq 0 ] && [ "$ASSUME_YES" -eq 0 ]; then
    ask PUBLIC_URL "Public address used in email links" "$EXISTING_URL"
  elif [ "$BIND" = "0.0.0.0" ]; then
    ADDRESS=$(machine_address)
    if [ -z "$ADDRESS" ]; then
      warn "no LAN address found; keeping 127.0.0.1 in the public address."
      ADDRESS="127.0.0.1"
    fi
    ask PUBLIC_URL "Public address used in email links" "http://${ADDRESS}:${PORT}"
  else
    ask PUBLIC_URL "Public address used in email links" "http://${BIND}:${PORT}"
  fi
fi

# Whatever happened above, the chosen port has to be free: a busy port is the failure
# people hit on a laptop that already runs something on 8080. The bind is never changed
# here, and nothing else in .env is touched.
if port_in_use "$PORT"; then
  FREE=$(free_port_from "$((PORT + 1))")
  warn "port $PORT is already in use on this machine; using $FREE instead."
  PUBLIC_URL=$(with_port "$PUBLIC_URL" "$FREE")
  PORT="$FREE"
fi

# The three values have to agree, or verification and reset links point at a dead port.
case "$PUBLIC_URL" in
  http://* | https://*) ;;
  *) die "the public address must start with http:// or https://" ;;
esac
if ! printf '%s' "$PUBLIC_URL" | grep -qE ":$PORT(/|$)"; then
  ADJUSTED=$(with_port "$PUBLIC_URL" "$PORT")
  if [ "$ADJUSTED" != "$PUBLIC_URL" ]; then
    warn "the public address did not use port $PORT; it is now $ADJUSTED."
    PUBLIC_URL="$ADJUSTED"
  else
    warn "the public address ($PUBLIC_URL) does not use port $PORT; email links will point elsewhere."
  fi
fi

# ------------------------------------------------------------------ .env writing
PLANNED_SECRET=""
if is_placeholder_secret "$EXISTING_SECRET"; then
  PLANNED_SECRET=$(generate_secret)
fi

if [ "$CHECK_ONLY" -eq 1 ]; then
  info ""
  info "Check only, nothing written."
  info "  bind            : $BIND"
  info "  port            : $PORT"
  info "  public address  : $PUBLIC_URL"
  info "  CORS origins    : $PUBLIC_URL"
  info "  SECRET_KEY      : $([ -n "$PLANNED_SECRET" ] && echo 'would be generated (hidden)' || echo 'already set (hidden)')"
  info "  .env            : $([ -f "$ENV_FILE" ] && echo 'exists, would be backed up' || echo 'would be created')"
  exit 0
fi

if [ -f "$ENV_FILE" ]; then
  BACKUP="${ENV_FILE}.backup.$(date +%Y%m%d-%H%M%S)"
  cp -p "$ENV_FILE" "$BACKUP"
  info "Existing settings backed up to $(basename "$BACKUP")."
else
  [ -f "$EXAMPLE_FILE" ] || die ".env.example is missing; cannot create .env"
  cp "$EXAMPLE_FILE" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  info "Created .env from .env.example."
fi

set_env WEB_BIND "$BIND"
set_env WEB_PORT "$PORT"
set_env PUBLIC_BASE_URL "$PUBLIC_URL"
set_env CORS_ORIGINS "$PUBLIC_URL"

if [ -n "$PLANNED_SECRET" ]; then
  set_env SECRET_KEY "$PLANNED_SECRET"
  info "Generated a new SECRET_KEY (not shown)."
else
  info "Kept the existing SECRET_KEY."
fi

# A database password is only generated for a brand new install: changing it later
# would lock the API out of the database that already exists on disk.
if [ -z "$EXISTING_DB_PASSWORD" ]; then
  if docker volume inspect bsocial_db_data >/dev/null 2>&1; then
    warn "a database volume already exists but POSTGRES_PASSWORD is empty; leaving it untouched."
  else
    set_env POSTGRES_PASSWORD "$(generate_secret | cut -c1-32)"
    info "Generated a database password (not shown)."
  fi
fi

chmod 600 "$ENV_FILE" 2>/dev/null || true

info ""
info "Configuration written to .env:"
info "  address : http://$BIND:$PORT"
info "  open at : $PUBLIC_URL"
info "  secrets : set, hidden (SECRET_KEY, database password)"
info "  next    : create your administrator account with"
info "            docker compose exec api python -m app.cli create-admin --email you@example.com --username you"

if [ "$NO_START" -eq 1 ]; then
  info ""
  info "Not starting the containers (--no-start)."
  exit 0
fi

# --------------------------------------------------------------------- starting
info ""
info "Starting Docker Compose (this builds the images on the first run)..."
docker compose --project-directory "$REPO_ROOT" up -d --build

HEALTH_URL="http://127.0.0.1:${PORT}/api/v1/health/ready"
info "Waiting for the API to become ready at $HEALTH_URL ..."
READY=0
for _ in $(seq 1 60); do
  if command -v curl >/dev/null 2>&1 && curl -fsS --max-time 2 "$HEALTH_URL" >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 2
done

info ""
if [ "$READY" -eq 1 ]; then
  info "Bsocial is up: $PUBLIC_URL"
else
  warn "the API did not report ready within two minutes."
  info "Check it with:"
  info "  docker compose ps"
  info "  docker compose logs --tail=100 api"
fi
# ---------------------------------------------------------- first administrator
# Offered here because it is the one step people forget, and because the first
# account to register is an ordinary user: without this there is no way into /admin.
if [ "$READY" -eq 1 ] && [ "$ASSUME_YES" -eq 0 ]; then
  info ""
  printf 'Create the first administrator now? [Y/n] '
  read -r CREATE_ADMIN
  case "${CREATE_ADMIN:-y}" in
    n | N) info "Skipped. Run it later with:"
           info "  docker compose exec api python -m app.cli create-admin --email you@example.com --username you" ;;
    *)
      printf 'Administrator email: '
      read -r ADMIN_EMAIL
      printf 'Administrator username: '
      read -r ADMIN_USERNAME
      if [ -n "$ADMIN_EMAIL" ] && [ -n "$ADMIN_USERNAME" ]; then
        # No -T on purpose: the password prompt needs the terminal, and the CLI asks
        # for it instead of taking it as an argument.
        docker compose --project-directory "$REPO_ROOT" exec api \
          python -m app.cli create-admin --email "$ADMIN_EMAIL" --username "$ADMIN_USERNAME" ||
          warn "the administrator was not created; run the command above again to see why."
      else
        warn "email and username are both required; nothing was created."
      fi
      ;;
  esac
fi

info ""
info "Useful next commands:"
info "  docker compose ps"
info "  docker compose logs -f api"
info "  docker compose down        # stops, keeps the database and uploads"
info ""
info "Plain HTTP is for testing: do not let real accounts sign in until it is behind"
info "HTTPS and EMAIL_BACKEND is set to smtp. See docs/LOCAL-UBUNTU.md."
