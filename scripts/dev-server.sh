#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

host=${IMAGINE_SSH_HOST:-willyblah@96.9.213.246}
port=${IMAGINE_SSH_PORT:-2223}
temp_dir=$(mktemp -d /tmp/imagine-dev.XXXXXXXX)
ssh_cmd=(ssh -o BatchMode=yes -p "$port" -S "$temp_dir/ssh")

cleanup() {
  "${ssh_cmd[@]}" -O exit "$host" >/dev/null 2>&1 || true
  rmdir "$temp_dir"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

"${ssh_cmd[@]}" -o ExitOnForwardFailure=yes -o ConnectTimeout=10 -o ServerAliveInterval=30 \
  -fMNT -L 127.0.0.1:17827:127.0.0.1:17826 "$host"
proxy_key=$("${ssh_cmd[@]}" "$host" 'sed -n "s/^IMAGINE_PROXY_KEY=//p" "$HOME/imagine-platform/api.env"')
if [[ -z "$proxy_key" ]]; then
  echo "The server is missing its workspace proxy key." >&2
  exit 1
fi

VITE_WORKSPACE=1 IMAGINE_DEV_PROXY_KEY="$proxy_key" \
  node_modules/.bin/vite --host localhost "$@"
