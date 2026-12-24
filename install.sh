#!/usr/bin/env bash
# Install Hired on a Mac (or a Linux machine that already has Docker):
#
#   curl -fsSL https://raw.githubusercontent.com/shifulaboratories/Hired/main/install.sh | bash
#
# It makes ~/hired, downloads two files into it (docker-compose.yml and the
# `hired` command), starts the app beside its own Postgres and prints your
# sign-in details. Running it again is safe: it keeps your data and settings.
#
#   HIRED_DIR   Somewhere other than ~/hired
#   PORT        A port other than 3000
#
# Written for the bash 3.2 that macOS ships. Everything is inside main() so a
# download cut off halfway runs nothing.
set -euo pipefail

RAW="${HIRED_RAW:-https://raw.githubusercontent.com/shifulaboratories/Hired/main}"
DIR="${HIRED_DIR:-$HOME/hired}"

say() { printf '%s\n' "$*"; }
die() { printf '\n%s\n' "$*" >&2; exit 1; }

port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

need_docker() {
  export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.orbstack/bin"

  if ! command -v docker >/dev/null 2>&1; then
    [ "$(uname -s)" = "Darwin" ] ||
      die "Hired runs in Docker, which isn't installed. Get it from https://docs.docker.com/engine/install/ and run this again."
    command -v brew >/dev/null 2>&1 ||
      die "Hired runs in Docker, which isn't installed. Install OrbStack (https://orbstack.dev, free for personal use) or Docker Desktop, open it once, and run this again."
    say "Hired runs in Docker, which isn't installed. This can install OrbStack with"
    say "Homebrew: a small Docker for Mac, free for personal use."
    printf 'Install OrbStack? [y/N] '
    local answer=""
    # Standard input is this script when it is piped into bash.
    read -r answer 2>/dev/null </dev/tty || true
    case "$answer" in
      y | Y | yes) brew install --cask orbstack ;;
      *) die "Nothing was installed. Install OrbStack or Docker Desktop and run this again." ;;
    esac
  fi

  if ! docker info >/dev/null 2>&1; then
    if [ "$(uname -s)" = "Darwin" ]; then
      if [ -d /Applications/OrbStack.app ]; then
        open -a OrbStack
      elif [ -d /Applications/Docker.app ]; then
        open -a Docker
      fi
      say "Waiting for Docker to start. If a window asks you something, answer it."
      local tries=0
      until docker info >/dev/null 2>&1; do
        tries=$((tries + 1))
        [ "$tries" -lt 90 ] || die "Docker didn't start. Open it by hand, then run this again."
        sleep 2
      done
    else
      die "Docker is installed but this user can't reach it. Start it, or add yourself to the docker group, and run this again."
    fi
  fi

  docker compose version >/dev/null 2>&1 ||
    die "This Docker has no 'docker compose'. Update Docker and run this again."
}

main() {
  need_docker

  mkdir -p "$DIR"
  cd "$DIR"
  local fresh=1
  [ -f docker-compose.yml ] && fresh=0

  curl -fsSL "$RAW/docker-compose.yml" -o docker-compose.yml.new
  curl -fsSL "$RAW/docker/hired" -o hired.new
  mv docker-compose.yml.new docker-compose.yml
  mv hired.new hired
  chmod +x hired

  if [ "$fresh" = 1 ] && [ ! -f .env ]; then
    local port="${PORT:-3000}"
    if [ -z "${PORT:-}" ]; then
      while port_busy "$port"; do port=$((port + 1)); done
    fi
    (umask 077 && printf 'PORT=%s\n' "$port" > .env)
  fi
  # From here .env decides, not whatever this shell has set.
  unset PORT

  say "Downloading Hired. The first time takes a few minutes."
  ./hired fetch
  ./hired start

  if [ "$fresh" = 1 ]; then
    ./hired banner
    say "Sign in with the details above; the first screen asks for your own."
  fi
  say "Everything lives in $DIR. For upgrades, backups and the rest: $DIR/hired"
}

main "$@"
