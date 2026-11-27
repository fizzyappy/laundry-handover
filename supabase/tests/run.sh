#!/usr/bin/env bash
# Runs the database rule tests against a throwaway local Postgres.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PGBIN=/usr/lib/postgresql/16/bin
TMP="$(mktemp -d)"
PORT=55432
cleanup() { "$PGBIN/pg_ctl" -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT
if [ "$(id -u)" = "0" ]; then RUNAS="runuser -u postgres --"; chown -R postgres "$TMP"; chmod 755 "$TMP"; else RUNAS=""; fi
$RUNAS "$PGBIN/initdb" -D "$TMP/data" -U postgres -A trust >/dev/null
$RUNAS "$PGBIN/pg_ctl" -D "$TMP/data" -o "-p $PORT -k $TMP -c listen_addresses=''" -l "$TMP/log" start >/dev/null
PSQL="psql -h $TMP -p $PORT -U postgres -v ON_ERROR_STOP=1 -q -X"
$PSQL -c "create database t" >/dev/null
$PSQL -d t -f "$HERE/stub.sql" >/dev/null
$PSQL -d t -f "$HERE/../schema.sql" >/dev/null
$PSQL -d t -f "$HERE/before_migration.sql" >/dev/null
for m in "$HERE"/../migrations/*.sql; do $PSQL -d t -f "$m" >/dev/null; done
$PSQL -d t -f "$HERE/grants.sql" >/dev/null
$PSQL -d t -f "$HERE/tests.sql"
