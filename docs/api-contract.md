# API contract and implementation status

The machine-readable contract for implemented and planned routes is [openapi.yaml](openapi.yaml). Each operation is marked `x-status: implemented` or `x-status: planned`.

## Implemented

The API exposes `GET /<resource>`, `GET /<resource>/:id`, and `POST /<resource>` for `sensors`, `deployments`, and `detections`. [API endpoints](#api-endpoints) lists who may call each route. Records persist in PostgreSQL through Prisma. Unknown lookup IDs return `404`; malformed UUIDs and invalid DTOs return `400`. Unknown input properties are rejected. Unique constraint violations on creation return `409`. `POST /deployments` returns `422` for an unknown sensor, and `POST /detections` returns `422` when `capturedAt` is earlier than the deployment's `installedAt`; the detection consumer dead-letters such a message.

Sensor and deployment routes return the stored record. Detection reads use a public or an authenticated view, so `imageKey` never leaves the server; `POST /detections` returns the full record to the ingestion service. `captureId` is read-only: it is `null` unless a detection is linked to a capture, and `POST` rejects it. Dates serialize as ISO 8601 strings. Classification input and output use Prisma enum names: `IDENTIFIED`, `UNKNOWN`, and `NO_ANIMAL`; the lowercase values in the domain model are database mappings.

`GET /api/v1/health` is a public readiness check. It pings PostgreSQL and returns `200` with `{"status":"ok"}` when the database is reachable, or `503` with `{"status":"error"}` when it isn't. In both cases `details` lists each component as `up` or `down`. Failure messages are logged and never returned. Compose health checks use it to start dependent services only once the API can reach its database. Plain Docker does not restart unhealthy containers, so checking dependencies here doesn't cause restart loops during a database outage. An orchestrator that restarts on failed checks would need a separate liveness endpoint that checks only the process.

Resource routes are versioned in the URI under `/api/v1` (for example `GET /api/v1/sensors`); unprefixed paths return `404`. Swagger UI is served at `/api/docs` outside production; with `NODE_ENV=production` (the Docker image) it is not served. There is no root greeting route.

### Versioning policy

- Changes within `v1` are additive only: new endpoints, new optional request fields, and new response fields. Fields are never renamed, removed, or retyped within a version.
- A breaking change ships as a new version (`/api/v2/...`) for the affected routes only, while `v1` keeps serving existing clients. This matters most for ESP32 firmware, which cannot be updated as easily as the web frontend.
- A version is retired only after logs show no remaining callers.

## API endpoints

The API exposes the following endpoints:

- `GET /api/v1/sensors`: lists physical Sensors, newest first, one page at a time (`page`, default 1; `pageSize`, default 50, at most 200) as `{ items, page, pageSize, total }`; user authentication required.
- `GET /api/v1/sensors/:id`: returns a physical Sensor; user authentication required.
- `GET /api/v1/sensors/health`: each sensor with its latest deployment, status, alerts, latest heartbeat and captures since midnight in Warsaw, unhealthy first. Repeatable `status` filter; user authentication required.
- `GET /api/v1/sensors/:id/health`: the same for one sensor, with `batterySeries`, the last battery reading in each of the past 25 hours; user authentication required.
- `POST /api/v1/heartbeats`: stores an immutable telemetry reading for the sensor with that `deviceId` and returns `204`, or `422` for an unknown one; ingestion service credentials required. ESP32 firmware support is not agreed yet.
- `GET /api/v1/detections`: lists detections using the public or authenticated response view, depending on the caller's session. Filters: `from` (inclusive) and `to` (exclusive) as ISO 8601 UTC, `q`, repeatable `species` and `timeOfDay`, `parkName`. Staff also get `deploymentId`, `sensorId`, repeatable `classificationStatus` and `minConfidence`; visitors' copies of these are ignored and they always see `IDENTIFIED` only. `sort` is `newest` (default), `oldest`, `species` or `confidence` (staff only; visitors get `newest`). Ties are broken by `capturedAt` and `id`, and `total` counts the filtered set. Staff `q` also matches a sensor `deviceId` and a whole detection `id` or `eventId`. Unknown parameters, bad values and `from` not earlier than `to` return `400`.
- `GET /api/v1/detections/:id`: returns a detection using the appropriate response view. Records excluded from the public view return `404` to unauthenticated callers.
- `GET /api/v1/deployments`: lists Deployments, most recently installed first, paginated like the sensor list. `sensorId` limits it to one sensor's installation history; user authentication required.
- `GET /api/v1/deployments/:id`: returns a Deployment; user authentication required.
- `POST /api/v1/deployments`: registers a new immutable installation for an existing Sensor; provisioning service credentials required.
- `POST /api/v1/sensors`: registers a new immutable physical Sensor; provisioning service credentials required.
- `GET /api/v1/detections/:id/image`: returns `{ url, expiresAt }` for the detection's image, or `404` when the detection or its image is missing. The URL expires after 15 minutes (the local emulator's URL is unsigned and does not expire). User authentication required.
- `POST /api/v1/captures`: accepts raw captured image uploads (multipart/form-data) with capture metadata (`eventId`, `deploymentId`, `capturedAt`); persists to object storage, enqueues an inference task to RabbitMQ, and returns `202 Accepted`; ingestion service credentials required.
- `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`: staff sign-in, sign-out and current user, described below.
- `GET /metrics`: Prometheus metrics, served at the root without the `/api` prefix. Only Prometheus reaches it: the production nginx answers `404` for it.
- `POST /api/v1/detections`: creates an immutable classified capture event directly; ingestion service credentials required. In the asynchronous capture workflow, this persistence step is handled internally by consuming the `detections.classified` queue.
- `GET /api/v1/stats/summary`, `/species`, `/parks`, `/daily` and `/hourly-activity`: public aggregates over `IDENTIFIED` detections. `summary`, `species`, `parks` and `hourly-activity` accept `from` (inclusive) and `to` (exclusive). `species`, `daily` and `hourly-activity` take `tz`, an IANA zone name that defaults to `Europe/Warsaw`. The `parks` and `activeDeployments` figures in `summary` describe the installed network and ignore the range.
- `GET /api/v1/system/pipeline`: component health, queue depths, hourly throughput, latencies, storage use and model version; user authentication required. Queue depths and upload latency are read from Prometheus at `PROMETHEUS_URL`; without it `queues` is empty and `ingestLatencyP95Ms` is `null`.
- `GET /api/v1/detections/stream`: Server-Sent Events with each newly stored detection in the authenticated view; user authentication required. A `: ping` comment is sent every 25 seconds, and `Last-Event-ID` replays up to 500 missed detections. Subscribers are held in memory, so it assumes one API instance.

There are no `PUT`, `PATCH`, or `DELETE` endpoints for sensors, deployments, or detections.

Every operation in [openapi.yaml](openapi.yaml) is implemented. `GET /system/dead-letters` requires a session.

## Asynchronous messaging contract (RabbitMQ / AMQP)

The backend interacts with the external AI inference worker using RabbitMQ.

The AI worker is implemented in `services/ai`: it downloads each capture from the configured Google Cloud Storage bucket, runs the Google SpeciesNet ensemble, and publishes the classified message using the contract below. `POST /api/v1/captures` publishes these jobs, and the API consumes the classified results, linking each detection to the capture with the same `eventId`. The five `POST` routes for sensors, deployments, captures, detections and heartbeats require `Authorization: Bearer <token>`: `PROVISIONING_TOKEN` for sensors and deployments, `INGESTION_TOKEN` for captures, detections and heartbeats. A missing, malformed or wrong token returns `401`. The sensor, deployment and detection image `GET` routes require a session and return `401` without one; service tokens don't open them. The detection list and detail routes are public, and visitors get the public view.

Users sign in with `POST /api/v1/auth/login` (`{ email, password }`), which sets the HTTP-only `wm_session` cookie for 7 days and returns the user. `POST /api/v1/auth/logout` revokes the session and always returns `204`. `GET /api/v1/auth/me` returns the signed-in user or `401`. Login allows 5 attempts per minute per client address, then returns `429` with `Retry-After`.

### Topology and permissions

Both services publish to the `wildlife` topic exchange, which routes each message to a queue by routing key. Neither service declares anything: `rabbitmq-init` (`deploy/rabbitmq-init.sh`) creates the topology and the users through the management HTTP API on every start, and the services only publish and consume. A missing queue fails fast with `404 NOT_FOUND`, and a forbidden publish fails with `403 ACCESS_REFUSED`.

| Name                        | Kind           | Settings                                                                                       | Binding                                 |
| --------------------------- | -------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------- |
| `wildlife`                  | topic exchange | durable                                                                                        |                                         |
| `wildlife.dlx`              | topic exchange | durable                                                                                        |                                         |
| `captures.raw`              | queue          | durable, `x-queue-type: quorum`, `x-delivery-limit: 3`, `x-dead-letter-exchange: wildlife.dlx` | `wildlife` → `capture.raw`              |
| `detections.classified`     | queue          | same as `captures.raw`                                                                         | `wildlife` → `detection.classified`     |
| `captures.raw.dlq`          | queue          | durable, `x-queue-type: quorum`                                                                | `wildlife.dlx` → `capture.raw`          |
| `detections.classified.dlq` | queue          | durable, `x-queue-type: quorum`                                                                | `wildlife.dlx` → `detection.classified` |

A nack with `requeue=false` dead-letters the message immediately. `x-delivery-limit` counts failed deliveries, meaning deliveries lost because the consumer's connection closed while the message was unacked. It does not count a `nack` with `requeue=true`: on RabbitMQ 4.4.1 such a message is redelivered without limit and never dead-lettered, so a consumer that requeues on a persistent error loops forever unless it counts attempts itself. The API's detection consumer does: after an unexpected error it waits 2 seconds and requeues, and on the 5th failed attempt for the same `eventId` it nacks with `requeue=false`, so the message is dead-lettered. A database outage (server unreachable, connection closed or timed out, server shutting down or starting up) does not count as an attempt: the consumer requeues for as long as it lasts, pausing 2 seconds at first and doubling up to 30 seconds. The attempt and backoff counts are kept in memory, so a restart starts them again. Changing a queue's settings requires deleting the queue first, because RabbitMQ rejects a declaration whose arguments differ from the existing queue.

Each service connects as its own user. The administrator user is used only by `rabbitmq-init` and people.

| User  | configure | write      | read                                                                     | Routing keys it may publish to `wildlife` |
| ----- | --------- | ---------- | ------------------------------------------------------------------------ | ----------------------------------------- |
| `api` | none      | `wildlife` | `detections.classified`, `detections.classified.dlq`, `captures.raw.dlq` | `capture.raw`                             |
| `ai`  | none      | `wildlife` | `captures.raw`                                                           | `detection.classified`                    |

### Queue: `captures.raw`

Published by the backend upon receiving a new capture from an ESP32 camera trap.

- **Routing Key**: `capture.raw`
- **Delivery Mode**: Persistent (2)
- **Message Payload**:
  ```json
  {
    "eventId": "UUID",
    "deploymentId": "UUID",
    "capturedAt": "ISO-8601 UTC timestamp",
    "imageKey": "string"
  }
  ```
- **Consumer**: Python AI inference worker. Consumers must set a constrained `prefetch_count` to ensure backpressure and protect GPU VRAM.

### Queue: `detections.classified`

Published by the AI inference worker upon model evaluation.

- **Routing Key**: `detection.classified`
- **Delivery Mode**: Persistent (2)
- **Message Payload**:
  ```json
  {
    "eventId": "UUID",
    "deploymentId": "UUID",
    "capturedAt": "ISO-8601 UTC timestamp",
    "classificationStatus": "IDENTIFIED | UNKNOWN | NO_ANIMAL",
    "speciesLabel": "string | null",
    "confidence": "number | null",
    "imageKey": "string",
    "modelVersion": "string",
    "classifiedAt": "ISO-8601 UTC timestamp"
  }
  ```
- **Consumer**: Backend API, which validates the payload and writes the immutable `Detection` record to PostgreSQL via Prisma.

### Dead-Letter Exchange (DLX): `wildlife.dlx`

Malformed payloads, missing object-storage blobs, or repeated inference failures are dead-lettered to `wildlife.dlx`, either immediately or after the delivery limit is exceeded, without blocking the primary ingestion queues. The message keeps its original routing key, so failures from `captures.raw` land in `captures.raw.dlq` and failures from `detections.classified` land in `detections.classified.dlq`.

The API consumes both dead-letter queues and stores every message in the `DeadLetter` table, with the raw payload kept as text, the reason, count and time read from RabbitMQ's `x-death` header, and `eventId` and `deploymentId` read from the payload when it parses. Unreadable payloads are stored too, with `null` ids. The payload is stored as text with NUL bytes replaced by U+FFFD (Postgres rejects them) and cut at 64 Ki characters. `attempts` is RabbitMQ's `x-delivery-count` (1 when absent), because the `x-death` count only counts dead-letterings. A message is acknowledged only after its row is saved. A database failure requeues it after a 2 second pause, with a prefetch of 2, because the DLQs have no delivery limit and an immediate requeue would loop at full speed. The counter `dead_letters_stored_total{queue,reason}` counts new rows, since the DLQ depth in RabbitMQ stays at 0 once the API drains it. A redelivered copy of the same dead letter is recognised by a fingerprint and not stored twice. `GET /system/dead-letters` lists the rows, newest first.
