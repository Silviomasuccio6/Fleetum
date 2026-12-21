#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy/backup/lib.sh
source "$SCRIPT_DIR/lib.sh"

UPLOADS_DIR="${UPLOADS_DIR:-/opt/fleetum/uploads}"
# Docker reports bind sources without trailing slashes.
while [[ "$UPLOADS_DIR" == */ && "$UPLOADS_DIR" != / ]]; do
  UPLOADS_DIR="${UPLOADS_DIR%/}"
done
BACKUP_DIR="${BACKUP_DIR:-/opt/fleetum/backups/uploads}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUTPUT_FILE="$BACKUP_DIR/fleetum-uploads-$TIMESTAMP.tar.gz"
TMP_FILE="$OUTPUT_FILE.tmp"
MIN_BACKUP_BYTES="${MIN_UPLOADS_BACKUP_BYTES:-128}"
ARCHIVE_ROOT="$(basename "$UPLOADS_DIR")"
REFERENCE_FILE=""
REFERENCE_STATUS=""

umask 077
mkdir -p "$BACKUP_DIR"
require_positive_int "RETENTION_DAYS" "$RETENTION_DAYS"
require_positive_int "MIN_UPLOADS_BACKUP_BYTES" "$MIN_BACKUP_BYTES"
require_offsite_config

[ -d "$UPLOADS_DIR" ] || fail "uploads directory not found: $UPLOADS_DIR"
command -v tar >/dev/null 2>&1 || fail "tar command not found"

cleanup() {
  rm -f "$TMP_FILE"
  if [ -n "$REFERENCE_FILE" ]; then
    rm -f "$REFERENCE_FILE"
  fi
}
trap cleanup EXIT

read_active_local_keys() {
  local sql options database_url
  sql="SELECT to_json(\"storageKey\") FROM \"StoredFileObject\" WHERE provider = 'local' AND \"deletedAt\" IS NULL"
  options='-c default_transaction_read_only=on -c statement_timeout=15000 -c lock_timeout=1500'
  database_url="${PG_DUMP_DATABASE_URL:-${DIRECT_URL:-}}"

  if [ -n "$database_url" ]; then
    docker run --rm --env "PGOPTIONS=$options" --env PGCLIENTENCODING=UTF8 --env PGCONNECT_TIMEOUT=5 \
      "${POSTGRES_IMAGE:-postgres:16-alpine}" psql -X -w -qAt -v ON_ERROR_STOP=1 -c "$sql" "$database_url"
  else
    docker exec --env "PGOPTIONS=$options" --env PGCLIENTENCODING=UTF8 --env PGCONNECT_TIMEOUT=5 \
      "${POSTGRES_CONTAINER_NAME:-fleetum_postgres}" psql -X -w -qAt -v ON_ERROR_STOP=1 \
      -U "${POSTGRES_USER:-fleetum}" -d "${POSTGRES_DB:-fleetum}" -c "$sql"
  fi
}

# The scheduled run checks references captured just before collecting files.
if [ "${1:-}" = "--check-references" ]; then
  if ! REFERENCE_FILE="$(mktemp "$BACKUP_DIR/.fleetum-upload-references.XXXXXX")" ||
     ! read_active_local_keys > "$REFERENCE_FILE" 2>/dev/null; then
    REFERENCE_STATUS="could not read active local references"
  fi
fi

archive_uploads() {
  local identity image
  if [[ "$UPLOADS_DIR" != /opt/fleetum/uploads ]]; then
    tar -czf - -C "$(dirname "$UPLOADS_DIR")" "$ARCHIVE_ROOT"
    return
  fi

  # Private objects are 0600 under the backend UID. Reuse its exact local
  # image, without the app environment, network or write access to uploads.
  [[ ! -L "$UPLOADS_DIR" ]] || return 1
  identity="$(docker inspect --type container --format \
    '{{.Image}}|{{.Config.User}}{{range .Mounts}}{{if eq .Destination "/app/backend/uploads"}}|{{.Type}}|{{.Source}}{{end}}{{end}}' \
    fleetum_backend)" || return 1
  image="${identity%%|*}"
  [[ "$image" =~ ^sha256:[0-9a-f]{64}$ && "$identity" = "$image|node|bind|$UPLOADS_DIR" ]] || return 1
  docker run --rm --pull=never --network=none --read-only --cap-drop=ALL \
    --security-opt=no-new-privileges --user=node \
    --mount "type=bind,src=$UPLOADS_DIR,dst=/app/backend/uploads,readonly" \
    --entrypoint /bin/tar "$image" -czf - -C /app/backend uploads
}

log "starting uploads backup: $OUTPUT_FILE"
# Do not put document paths in CI logs or alerts. Reject a partial stream
# before moving it into the backup set or attempting offsite replication.
archive_uploads > "$TMP_FILE" 2>/dev/null || fail "uploads tar failed"
tar -tzf "$TMP_FILE" >/dev/null 2>&1 || fail "uploads archive verification failed"
mv "$TMP_FILE" "$OUTPUT_FILE"
chmod 600 "$OUTPUT_FILE"
verify_backup_file "$OUTPUT_FILE" "$MIN_BACKUP_BYTES"
copy_to_offsite "$OUTPUT_FILE" "uploads"

if [ "${1:-}" = "--check-references" ]; then
  if [ -n "$REFERENCE_STATUS" ]; then
    fail "Uploads archive saved with unverified coverage: $REFERENCE_STATUS; retention skipped"
  fi
  if ! REFERENCE_STATUS="$(python3 "$SCRIPT_DIR/check-uploads-references.py" "$OUTPUT_FILE" "$ARCHIVE_ROOT" < "$REFERENCE_FILE" 2>/dev/null)"; then
    fail "Uploads archive saved with incomplete or unverified coverage: ${REFERENCE_STATUS:-reference check failed}; retention skipped"
  fi
  log "Uploads reference coverage: $REFERENCE_STATUS"
fi

prune_local_backups "$BACKUP_DIR" 'fleetum-uploads-*.tar.gz' "$RETENTION_DAYS"
prune_offsite_backups "uploads" "$RETENTION_DAYS"

SIZE_BYTES="$(file_size_bytes "$OUTPUT_FILE")"
log "Uploads backup completed: $OUTPUT_FILE (${SIZE_BYTES} bytes)"
notify_backup_success "Uploads backup completed: $OUTPUT_FILE (${SIZE_BYTES} bytes)"
