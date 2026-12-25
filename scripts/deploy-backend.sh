#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
host=${IMAGINE_SSH_HOST:-willyblah@96.9.213.246}
port=${IMAGINE_SSH_PORT:-2223}
remote=(ssh -p "$port" "$host")
release="$(date -u +%Y%m%dT%H%M%SZ)-$$"
target="imagine-platform/releases/$release"

"${remote[@]}" "umask 077; mkdir -p '$target'"
COPYFILE_DISABLE=1 tar --no-xattrs -czf - backend package.json package-lock.json |
  "${remote[@]}" "tar -xzf - -C '$target'"

"${remote[@]}" bash -s -- "$release" <<'REMOTE'
set -euo pipefail
umask 077
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
root="$HOME/imagine-platform"
exec 9>"$root/deploy.lock"
flock 9
cd "$root/releases/$1"
export PATH="$root/runtime/node/bin:$PATH"
bash backend/install-user-services.sh
npm ci --omit=dev --no-audit --no-fund
node --env-file="$root/api.env" backend/migrate.mjs

previous=$(readlink "$root/current" || true)
ln -s "releases/$1" "$root/.current-$1"
mv -Tf "$root/.current-$1" "$root/current"
systemctl --user enable imagine-api.service
systemctl --user restart imagine-api.service
for attempt in {1..15}; do
  if curl -fsS --max-time 2 http://127.0.0.1:17826/healthz 2>/dev/null; then
    printf '\nBackend release %s is healthy.\n' "$1"
    exit 0
  fi
  sleep 1
done

if [[ -n "$previous" ]]; then
  ln -s "$previous" "$root/.current-$1"
  mv -Tf "$root/.current-$1" "$root/current"
  systemctl --user restart imagine-api.service
fi
journalctl --user -u imagine-api.service -n 15 --no-pager >&2
exit 1
REMOTE
