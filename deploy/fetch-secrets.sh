#!/usr/bin/env bash
# Builds .env from the non-secret config file plus the secrets in Secret Manager
set -euo pipefail
umask 077

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CONFIG_FILE="${CONFIG_FILE:-$SCRIPT_DIR/.env.config}"
OUT_FILE="${OUT_FILE:-$SCRIPT_DIR/.env}"

if [[ ! -f "$CONFIG_FILE" ]]; then
  echo "Config file not found: $CONFIG_FILE (copy config.env.example to .env.config)" >&2
  exit 1
fi

# Same directory as the target, so the final mv is a same-filesystem atomic rename
tmp_file="$(mktemp "$OUT_FILE.XXXXXX")"
trap 'rm -f "$tmp_file"' EXIT

cat "$CONFIG_FILE" > "$tmp_file"
# Guarantee a newline between the config and the appended secrets
[[ -z "$(tail -c1 "$tmp_file")" ]] || echo >> "$tmp_file"

project_args=()
if [[ -n "${GCP_PROJECT:-}" ]]; then project_args+=(--project="$GCP_PROJECT"); fi

secrets=(
  "wildlife-postgres-pass:POSTGRES_PASS"
  "wildlife-rabbitmq-pass:RABBITMQ_PASS"
  "wildlife-rabbitmq-api-pass:RABBITMQ_API_PASS"
  "wildlife-rabbitmq-ai-pass:RABBITMQ_AI_PASS"
  "wildlife-provisioning-token:PROVISIONING_TOKEN"
  "wildlife-ingestion-token:INGESTION_TOKEN"
  "wildlife-grafana-pass:GRAFANA_ADMIN_PASSWORD"
)

for entry in "${secrets[@]}"; do
  secret_id="${entry%%:*}"
  var_name="${entry##*:}"
  value="$(gcloud secrets versions access latest --secret="$secret_id" "${project_args[@]}")"
  if [[ -z "$value" ]]; then
    echo "Secret $secret_id is empty" >&2
    exit 1
  fi
  if [[ "$value" == *$'\n'* ]]; then
    echo "Secret $secret_id has more than one line" >&2
    exit 1
  fi
  # Compose expands $ in .env, and passwords end up raw inside postgresql:// and amqp:// URLs
  if [[ ! "$value" =~ ^[A-Za-z0-9_-]+$ ]]; then
    echo "Secret $secret_id may only contain letters, digits, _ and - (try: openssl rand -hex 24)" >&2
    exit 1
  fi
  printf '%s=%s\n' "$var_name" "$value" >> "$tmp_file"
done

chmod 600 "$tmp_file"
mv "$tmp_file" "$OUT_FILE"
echo "Wrote $OUT_FILE (mode 600)"
