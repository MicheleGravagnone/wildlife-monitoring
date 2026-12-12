#!/bin/sh
# Declares the RabbitMQ topology and the per-service users through the management HTTP API.
# Used by both compose.yaml (dev) and deploy/compose.yaml (prod), so dev and prod can't drift.
set -eu

: "${RABBITMQ_MGMT_URL:?}" "${RABBITMQ_ADMIN_USER:?}" "${RABBITMQ_ADMIN_PASS:?}"
: "${RABBITMQ_API_PASS:?}" "${RABBITMQ_AI_PASS:?}"

VHOST=%2F
QUORUM_WITH_DLX='{"durable":true,"arguments":{"x-queue-type":"quorum","x-delivery-limit":3,"x-dead-letter-exchange":"wildlife.dlx"}}'

# call METHOD PATH BODY: logs the method, path and HTTP status (never the body, which may hold a password).
# --fail-with-body exits non-zero on 4xx/5xx and still prints RabbitMQ's error reason.
call() {
  printf '%-6s %-52s ' "$1" "$2"
  curl -sS --fail-with-body \
    -u "$RABBITMQ_ADMIN_USER:$RABBITMQ_ADMIN_PASS" \
    -H 'content-type: application/json' \
    -X "$1" -d "$3" -w ' %{http_code}\n' \
    "$RABBITMQ_MGMT_URL/$2"
}

# user NAME PASSWORD CONFIGURE WRITE READ TOPIC_WRITE
# No tags, so service users can't log in to the management UI.
user() {
  call PUT "users/$1" "{\"password\":\"$2\",\"tags\":\"\"}"
  call PUT "permissions/$VHOST/$1" "{\"configure\":\"$3\",\"write\":\"$4\",\"read\":\"$5\"}"
  call PUT "topic-permissions/$VHOST/$1" "{\"exchange\":\"wildlife\",\"write\":\"$6\",\"read\":\"^\$\"}"
}

# 1. Exchanges and queues
call PUT "exchanges/$VHOST/wildlife" '{"type":"topic","durable":true}'
call PUT "exchanges/$VHOST/wildlife.dlx" '{"type":"topic","durable":true}'
call PUT "queues/$VHOST/captures.raw" "$QUORUM_WITH_DLX"
call PUT "queues/$VHOST/detections.classified" "$QUORUM_WITH_DLX"
call PUT "queues/$VHOST/captures.raw.dlq" '{"durable":true,"arguments":{"x-queue-type":"quorum"}}'
call PUT "queues/$VHOST/detections.classified.dlq" '{"durable":true,"arguments":{"x-queue-type":"quorum"}}'

# 2. Bindings
call POST "bindings/$VHOST/e/wildlife/q/captures.raw" '{"routing_key":"capture.raw"}'
call POST "bindings/$VHOST/e/wildlife/q/detections.classified" '{"routing_key":"detection.classified"}'
call POST "bindings/$VHOST/e/wildlife.dlx/q/captures.raw.dlq" '{"routing_key":"capture.raw"}'
call POST "bindings/$VHOST/e/wildlife.dlx/q/detections.classified.dlq" '{"routing_key":"detection.classified"}'

# 3. Service users. Regexes are JSON strings.
user api "$RABBITMQ_API_PASS" '^$' '^wildlife$' '^(detections\\.classified|detections\\.classified\\.dlq|captures\\.raw\\.dlq)$' '^capture\\.raw$'
user ai "$RABBITMQ_AI_PASS" '^$' '^wildlife$' '^captures\\.raw$' '^detection\\.classified$'

echo "RabbitMQ topology and users are in place"
