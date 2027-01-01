#!/usr/bin/env bash
# Install Hired on a Mac (or a Linux machine that already has Docker):
#
#   curl -fsSL https://hired.tools/install.sh | bash
#
# It makes ~/hired, downloads two files into it (docker-compose.yml and the
# `hired` command), starts the app beside its own Postgres and opens it in your
# browser with the first sign-in filled in. Running it again is safe: it keeps
# your data and settings, and picks up where a stopped install left off.
#
# hired.tools serves this file as it is in the repository; tools/build-site.mjs
# copies it there. The Windows twin is install.ps1.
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

# Ask with yes as the answer to a bare Enter. Standard input is this script when
# it is piped into bash, so the question goes to the terminal itself.
ask() {
  local answer=""
  printf '%s [Y/n] ' "$1"
  read -r answer 2>/dev/null </dev/tty || return 1
  case "$answer" in
    "" | y | Y | yes | Yes) return 0 ;;
    *) return 1 ;;
  esac
}

# The same download the OrbStack website hands out, put where dragging it would.
install_orbstack() {
  local arch="amd64" tmp apps="/Applications"
  [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = "1" ] && arch="arm64"
  [ -w "$apps" ] || { apps="$HOME/Applications"; mkdir -p "$apps"; }
  tmp="$(mktemp -d)"
  say "Downloading OrbStack."
  curl -fL --progress-bar "https://orbstack.dev/download/stable/latest/$arch" -o "$tmp/OrbStack.dmg" ||
    die "OrbStack didn't download. Check your internet and run this again."
  hdiutil attach -quiet -nobrowse -readonly -mountpoint "$tmp/disk" "$tmp/OrbStack.dmg" ||
    die "OrbStack's download wouldn't open. Get it from https://orbstack.dev and run this again."
  ditto "$tmp/disk/OrbStack.app" "$apps/OrbStack.app" || {
    hdiutil detach -quiet "$tmp/disk" || true
    die "OrbStack couldn't be copied into $apps. Get it from https://orbstack.dev and run this again."
  }
  hdiutil detach -quiet "$tmp/disk" || true
  rm -rf "$tmp"
}

need_docker() {
  export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:$HOME/.orbstack/bin"

  if ! command -v docker >/dev/null 2>&1 &&
    [ ! -d /Applications/OrbStack.app ] && [ ! -d "$HOME/Applications/OrbStack.app" ] &&
    [ ! -d /Applications/Docker.app ]; then
    [ "$(uname -s)" = "Darwin" ] ||
      die "Hired runs in Docker, which isn't installed. Get it from https://docs.docker.com/engine/install/ and run this again."
    say "Hired needs one free helper app, OrbStack. It keeps Hired and its database in"
    say "a box of their own on this Mac. It's free for personal use."
    ask "Install OrbStack?" ||
      die "Nothing was installed. Run this again when you're ready, or install Docker Desktop instead."
    install_orbstack
  fi

  if ! docker info >/dev/null 2>&1; then
    if [ "$(uname -s)" = "Darwin" ]; then
      if [ -d /Applications/OrbStack.app ] || [ -d "$HOME/Applications/OrbStack.app" ]; then
        open -a OrbStack
      elif [ -d /Applications/Docker.app ]; then
        open -a Docker
      fi
      say "Waiting for it to start. If a window pops up and asks you something, say yes to it."
      local tries=0
      until docker info >/dev/null 2>&1; do
        tries=$((tries + 1))
        [ "$tries" -lt 150 ] || die "It hasn't started. Open OrbStack (or Docker) from Applications, finish what it asks, then run this again."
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

  if [ ! -f .env ] && [ ! -f docker-compose.yml ]; then
    local port="${PORT:-3000}"
    if [ -z "${PORT:-}" ]; then
      while port_busy "$port"; do port=$((port + 1)); done
    fi
    (umask 077 && printf 'PORT=%s\n' "$port" > .env)
  fi

  curl -fsSL "$RAW/docker-compose.yml" -o docker-compose.yml.new
  curl -fsSL "$RAW/docker/hired" -o hired.new
  mv docker-compose.yml.new docker-compose.yml
  mv hired.new hired
  chmod +x hired

  # From here .env decides, not whatever this shell has set.
  unset PORT

  say "Downloading Hired. The first time takes a few minutes."
  ./hired fetch
  ./hired start

  ./hired welcome
  say "Everything lives in $DIR. For updates, backups and the rest: $DIR/hired"
}

main "$@"
