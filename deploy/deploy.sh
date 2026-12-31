#!/usr/bin/env bash
# Deploys the images of one commit on this server. Usage: deploy.sh <full commit SHA>
set -euo pipefail

tag="${1:-}"
if [[ ! "$tag" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Usage: $0 <40-character commit SHA>" >&2
  exit 2
fi

cd "$(dirname "${BASH_SOURCE[0]}")"
if [[ ! -f .env.config ]]; then
  echo ".env.config not found (copy config.env.example to .env.config)" >&2
  exit 1
fi

# One deploy at a time, including one started by hand
exec 9> .deploy.lock
if ! flock -n 9; then
  echo "Another deploy is running" >&2
  exit 1
fi

# A failed deploy must not leave the configuration naming a tag that isn't running
backup="$(mktemp -d)"
cp -p .env.config "$backup/"
if [[ -f .env ]]; then cp -p .env "$backup/"; fi
finish() {
  status=$?
  if [[ $status -ne 0 ]]; then
    cp -p "$backup/.env.config" .env.config
    if [[ -f "$backup/.env" ]]; then cp -p "$backup/.env" .env; fi
    echo "Deploy of $tag failed: restored the previous configuration" >&2
  fi
  rm -rf "$backup"
}
trap finish EXIT

if grep -q '^IMAGE_TAG=' .env.config; then
  sed -i "s/^IMAGE_TAG=.*/IMAGE_TAG=$tag/" .env.config
else
  printf '\nIMAGE_TAG=%s\n' "$tag" >> .env.config
fi
./fetch-secrets.sh

compose=(docker compose -p wildlife-prod -f compose.yaml -f compose.observability.yaml)
observability=(prometheus loki alloy grafana)

"${compose[@]}" config -q
"${compose[@]}" pull
"${compose[@]}" up -d --wait db rabbitmq
"${compose[@]}" run --rm rabbitmq-init
"${compose[@]}" run --rm migrate
"${compose[@]}" up -d --wait --no-deps api ai web
"${compose[@]}" up -d "${observability[@]}"
# Compose doesn't notice a changed config file, so they reread it on restart
"${compose[@]}" restart "${observability[@]}"

port="$(sed -n 's/^WEB_PORT=//p' .env)"
curl -fsS --retry 5 --retry-delay 3 --retry-all-errors "http://localhost:${port:-80}/api/v1/health"
echo
echo "Deployed $tag"
