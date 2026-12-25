#!/usr/bin/env bash
set -euo pipefail
umask 077
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"

root="$HOME/imagine-platform"
bin="$root/runtime/postgres/bin"
units="$HOME/.config/systemd/user"
mkdir -p "$units" "$root/data/socket"
if [[ ! -x "$bin/postgres" || ! -x "$root/runtime/node/bin/node" ]]; then
  echo "Install PostgreSQL and Node in $root/runtime first." >&2
  exit 1
fi
if [[ ! -f "$root/data/postgres/PG_VERSION" ]]; then
  "$bin/initdb" -D "$root/data/postgres" --auth-local=peer --auth-host=scram-sha-256 --encoding=UTF8 --locale=C.UTF-8
fi
if [[ ! -f "$root/api.env" ]]; then
  {
    printf 'PGHOST=%s\nPGDATABASE=imagine\n' "$root/data/socket"
    printf 'IMAGINE_PROXY_KEY=%s\n' "$(openssl rand -hex 32)"
  } > "$root/api.env"
fi

cat > "$units/imagine-postgres.service" <<'UNIT'
[Unit]
Description=Imagine Platform PostgreSQL

[Service]
ExecStart=%h/imagine-platform/runtime/postgres/bin/postgres -D %h/imagine-platform/data/postgres -c listen_addresses= -c unix_socket_directories=%h/imagine-platform/data/socket -c unix_socket_permissions=0700
KillSignal=SIGINT
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
UNIT

cat > "$units/imagine-api.service" <<'UNIT'
[Unit]
Description=Imagine Platform API
Requires=imagine-postgres.service
After=imagine-postgres.service

[Service]
WorkingDirectory=%h/imagine-platform/current
EnvironmentFile=%h/imagine-platform/api.env
ExecStart=%h/imagine-platform/runtime/node/bin/node backend/server.mjs
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
UNIT

loginctl enable-linger "$USER"
systemctl --user daemon-reload
systemctl --user enable --now imagine-postgres.service
for attempt in {1..30}; do
  if "$bin/pg_isready" -q -h "$root/data/socket" -d postgres; then break; fi
  sleep 1
done
if [[ $("$bin/psql" -XAt -h "$root/data/socket" -d postgres -c "select 1 from pg_database where datname='imagine'") != 1 ]]; then
  "$bin/createdb" -h "$root/data/socket" imagine
fi
