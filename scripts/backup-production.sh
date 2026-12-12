#!/usr/bin/env bash
# READ-ONLY backup of the production database using PostgreSQL 17 tools from a Docker image.
# Nothing is written to the database. The connection string is read from a file OUTSIDE the repo
# (default ../backups/prod-db-url.txt) and is never printed or stored in the project.
#
# Usage:   bash scripts/backup-production.sh
# Env:     URL_FILE=<path>  BACKUP_OUT=<path to .dump>  IMAGE=<postgres image>
set -euo pipefail
export MSYS_NO_PATHCONV=1

IMAGE="${IMAGE:-public.ecr.aws/supabase/postgres:17.11.0.011}"
URL_FILE="${URL_FILE:-../backups/prod-db-url.txt}"
BACKUP_OUT="${BACKUP_OUT:-../backups/uomsa-production-backup.dump}"
LOCAL_DB="supabase_db_uomsa-jumua-attendance"

[ -s "$URL_FILE" ] || { echo "Missing $URL_FILE (put the connection string in it)."; exit 1; }
url="$(tr -d '\r\n ' < "$URL_FILE")"
# Percent-encode special characters in the password (e.g. $ % @ #) without printing anything.
url="$(URL_RAW="$url" node "$(dirname "$0")/encode-db-url.mjs")"
case "$url" in postgres://*|postgresql://*) ;; *) echo "URL file must contain a postgresql:// connection string."; exit 1;; esac

outdir="$(dirname "$BACKUP_OUT")"; mkdir -p "$outdir"
outdir_abs="$(cd "$outdir" && pwd -W 2>/dev/null || pwd)"
file="$(basename "$BACKUP_OUT")"
envfile="$outdir/.pgenv.tmp"
trap 'rm -f "$envfile"' EXIT
umask 077
printf 'PGURL=%s\n' "$url" > "$envfile"

run() { docker run --rm --env-file "$envfile" -v "$outdir_abs:/backups" "$IMAGE" "$@"; }

echo "== 1. Connection test (read-only)"
run sh -c 'psql "$PGURL" -v ON_ERROR_STOP=1 -tA -c "select current_database(), split_part(version(),'"' '"',2), current_setting('"'default_transaction_read_only'"')"'

echo "== 2. Remote migration history (read-only)"
run sh -c 'psql "$PGURL" -tA -c "select version, name from supabase_migrations.schema_migrations order by 1"' || echo "(could not read supabase_migrations.schema_migrations)"

echo "== 3. Row counts (read-only)"
run sh -c 'psql "$PGURL" -tA -F" " -c "select '"'sessions'"', count(*) from public.sessions union all select '"'attendance'"', count(*) from public.attendance union all select '"'admin_users'"', count(*) from public.admin_users"' | tee "$outdir/.counts.tmp"

echo "== 4. pg_dump (custom format)"
run sh -c "pg_dump \"\$PGURL\" --format=custom --no-owner --file=/backups/$file"
ls -l "$BACKUP_OUT"

echo "== 5. pg_restore --list"
run pg_restore --list "/backups/$file" > "$outdir/.list.tmp"
n=$(grep -c . "$outdir/.list.tmp"); echo "archive entries: $n"
grep -E "TABLE (DATA )?public (sessions|attendance|admin_users)" "$outdir/.list.tmp" || true

echo "== 6. Restore test into a scratch LOCAL database"
if docker ps --format '{{.Names}}' | grep -qx "$LOCAL_DB"; then
  docker exec "$LOCAL_DB" psql -U postgres -c "drop database if exists restore_test" -c "create database restore_test" >/dev/null
  docker cp "$BACKUP_OUT" "$LOCAL_DB:/tmp/restore.dump"
  docker exec "$LOCAL_DB" pg_restore -U postgres -d restore_test --no-owner --no-privileges /tmp/restore.dump 2>"$outdir/.restore-errors.tmp" || true
  echo "restore warnings/errors: $(grep -c . "$outdir/.restore-errors.tmp" || true) lines (inspect $outdir/.restore-errors.tmp)"
  docker exec "$LOCAL_DB" psql -U postgres -d restore_test -tA -F" " -c "select 'sessions', count(*) from public.sessions union all select 'attendance', count(*) from public.attendance union all select 'admin_users', count(*) from public.admin_users" | tee "$outdir/.restored-counts.tmp"
  if diff -q <(tr -d '\r' < "$outdir/.counts.tmp") <(tr -d '\r' < "$outdir/.restored-counts.tmp") >/dev/null; then
    echo "RESTORE TEST: row counts match production."
  else
    echo "RESTORE TEST: row counts DIFFER from production - investigate."; exit 2
  fi
  docker exec "$LOCAL_DB" sh -c "rm -f /tmp/restore.dump"
  docker exec "$LOCAL_DB" psql -U postgres -c "drop database restore_test" >/dev/null
else
  echo "Local Supabase container not running; skipped restore test (run: npx supabase start)."
fi
echo "BACKUP COMPLETE: $BACKUP_OUT"
