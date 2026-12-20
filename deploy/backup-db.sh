#!/usr/bin/env bash
# Dumps the Postgres database from the db container and uploads it to the backups bucket
set -euo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKUPS_BUCKET="${BACKUPS_BUCKET:?Set BACKUPS_BUCKET}"
COMPOSE_PROJECT="${COMPOSE_PROJECT:-wildlife-prod}"
COMPOSE_FILE="${COMPOSE_FILE:-$SCRIPT_DIR/compose.yaml}"

filename="wildlife-$(date -u +%Y%m%dT%H%M%SZ).dump"
tmp_dump="$(mktemp)"
trap 'rm -f "$tmp_dump"' EXIT

compose=(docker compose -p "$COMPOSE_PROJECT" -f "$COMPOSE_FILE")

# -Fc: custom format, already compressed. The shell runs inside db, where the POSTGRES_* vars exist
"${compose[@]}" exec -T db sh -c 'pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$tmp_dump"

[[ -s "$tmp_dump" ]] || { echo "Dump is empty: $filename" >&2; exit 1; }

# Structural check with the pg_restore inside db: the host needs no Postgres client
"${compose[@]}" exec -T db pg_restore --list < "$tmp_dump" > /dev/null

# if-generation-match=0: fail instead of overwriting an existing object
gcloud storage cp --if-generation-match=0 "$tmp_dump" "gs://${BACKUPS_BUCKET}/${filename}"

echo "Backup uploaded: ${filename} ($(stat -c %s "$tmp_dump") bytes)"
