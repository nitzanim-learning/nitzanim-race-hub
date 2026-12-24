#!/usr/bin/env bash
set -euo pipefail
bin="${PG_BIN:-$(find /usr/lib/postgresql -name initdb -print | sort -V | tail -n 1 | xargs -r dirname)}"
[[ -x "$bin/initdb" ]] || { echo "PostgreSQL server programs are required (set PG_BIN)." >&2; exit 1; }
tmp=$(mktemp -d)
cleanup() { "$bin/pg_ctl" -D "$tmp/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$tmp"; }
trap cleanup EXIT
"$bin/initdb" --auth=trust --no-locale --encoding=UTF8 -D "$tmp/data" >"$tmp/init.log" 2>&1 || { cat "$tmp/init.log"; exit 1; }
"$bin/pg_ctl" -D "$tmp/data" -l "$tmp/postgres.log" -o "-F -k $tmp -h ''" start
export PGHOST="$tmp" PGPORT=5432 PGDATABASE=postgres PGUSER="$(id -un)"
psql -X -v ON_ERROR_STOP=1 --quiet -f tests/realtime-stub.sql -f backend/schema.sql
"$@"
