# Getting started

How to run Wildlife Monitor on your machine, and what each local service is for.

Prerequisites: Node.js 24, npm, Docker Compose, GNU Make, and bash. The API runs on your machine and connects to the services in Docker through `localhost`.

## Quick start

```sh
make setup
make dev
```

`make setup` creates `.env` from `.env.example` if it doesn't exist and starts PostgreSQL, RabbitMQ, and the GCS emulator. It waits until they are healthy, then installs dependencies, generates the Prisma Client, and applies migrations. It is safe to run again. If your `.env` lacks keys that `.env.example` defines, it lists them.

`make dev` runs the API (<http://localhost:3000>) and the frontend (<http://localhost:5173>) with hot reload. Their output is prefixed with `[api]` and `[web]`, and Ctrl+C stops both. Run `make` on its own to list every target.

| Target          | What it does                                                               |
| --------------- | -------------------------------------------------------------------------- |
| `make setup`    | First-time setup, as above                                                 |
| `make dev`      | API and frontend with hot reload (`make dev-api` / `make dev-web` for one) |
| `make test-e2e` | Run the end-to-end tests on the test database                              |
| `make up`       | Start the base services and wait until they are healthy                    |
| `make stack`    | Build and start the full containerized stack                               |
| `make obs-up`   | Start Prometheus, Loki, Alloy and Grafana (`make obs-down` stops them)     |
| `make status`   | Every container with its state, health, and ports                          |
| `make logs`     | Follow logs of all services, or one with `make logs s=api`                 |
| `make down`     | Stop all containers; data in volumes is kept                               |
| `make reset`    | Delete all local data (volumes) and run setup again, after confirmation    |

Set `NO_COLOR=1` to turn off coloured output.

The API is available at <http://localhost:3000>; Swagger UI is at <http://localhost:3000/api/docs>. Resource routes are versioned under `/api/v1`, for example `/api/v1/sensors`, `/api/v1/detections`, and `/api/v1/auth/login`. Most routes need a staff session or a service token: see [API contract and status](api-contract.md) and, to sign in, [Staff users](development.md#staff-users).

## Without Make

The equivalent commands are:

```sh
cp .env.example .env
docker compose up -d --wait db rabbitmq gcs
docker compose run --rm rabbitmq-init
docker compose run --rm storage-init
npm ci
npm run db:generate
npm run db:migrate:deploy
npm run start:dev
```

The first command starts PostgreSQL, RabbitMQ, and the GCS emulator and returns once they are healthy. The one-off containers then run separately: `rabbitmq-init` creates the RabbitMQ exchanges, queues, and per-service users (see [the messaging contract](api-contract.md#asynchronous-messaging-contract-rabbitmq--amqp)), and `storage-init` creates the `captures` bucket. Both are idempotent. They run with `docker compose run` because `up --wait` doesn't report a one-off container's result reliably: it can fail on a one-off that exited successfully, and it doesn't check one that is still running when the long-running services become healthy. `run` returns the container's real exit code. A plain `docker compose up` also runs both one-offs, but doesn't stop if they fail.

## Running the whole backend in containers

To run the entire backend containerized, use `make stack`. After the steps above, it runs:

```sh
docker compose --profile app build
docker compose --profile app run --rm migrate
docker compose --profile app up -d --wait --no-deps api ai
```

This adds the API, the AI worker, and a one-off `migrate` container that applies pending Prisma migrations. `docker compose --profile app up -d --build` also works: the API starts only after `migrate` and `rabbitmq-init` succeed, and the AI worker after `rabbitmq-init` and `storage-init`.

On first startup the AI worker downloads the SpeciesNet model weights into the persistent `speciesnet_models` volume, so it needs internet access. Follow its logs with `docker compose logs -f ai`. For how the worker behaves and how to configure it, see the [AI worker README](../services/ai/README.md).

## Local services

| Service         | Profile | Purpose                                                                   | Address                                                                                |
| --------------- | ------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `db`            |         | PostgreSQL                                                                | `localhost:5432`                                                                       |
| `rabbitmq`      |         | Message broker with management UI                                         | AMQP `localhost:5672`, UI <http://localhost:15672> (`RABBITMQ_USER` / `RABBITMQ_PASS`) |
| `gcs`           |         | fake-gcs-server, standing in for Google Cloud Storage                     | <http://localhost:4443> (no credentials)                                               |
| `rabbitmq-init` |         | One-off: creates RabbitMQ exchanges, queues, and the `api` and `ai` users | none                                                                                   |
| `storage-init`  |         | One-off: creates the `captures` bucket if it is missing                   | none                                                                                   |
| `migrate`       | `app`   | One-off: applies pending Prisma migrations                                | none                                                                                   |
| `api`           | `app`   | NestJS API                                                                | <http://localhost:3000>                                                                |
| `ai`            | `app`   | AI inference worker                                                       | none                                                                                   |

`make obs-up` adds the observability containers from `deploy/compose.observability.yaml`. Prometheus only sees the API when it runs in a container (`make stack`), not under `make dev`:

| Service      | Purpose                                         | Address                                                                   |
| ------------ | ----------------------------------------------- | ------------------------------------------------------------------------- |
| `prometheus` | Scrapes the API and RabbitMQ metrics            | none                                                                      |
| `loki`       | Stores container logs                           | none                                                                      |
| `alloy`      | Collects container logs and sends them to Loki  | none                                                                      |
| `grafana`    | Dashboards over Prometheus, Loki and PostgreSQL | <http://localhost:3001> (`GRAFANA_ADMIN_USER` / `GRAFANA_ADMIN_PASSWORD`) |

Published ports are bound to `127.0.0.1`, so the services are reachable only from your machine. The `full` profile currently starts the same services as `app`.

## Configuration notes

- **`.env` vs Compose.** `.env` holds values for processes on your machine, such as `localhost` addresses in `DATABASE_URL` and `STORAGE_EMULATOR_HOST`. Containers reach each other by service name instead (`db`, `rabbitmq`, `gcs`), so `compose.yaml` sets those addresses directly.
- **Storage emulator.** `STORAGE_EMULATOR_HOST` points the Google client libraries at the emulator, which accepts requests without credentials. Leave it unset to use real Google Cloud Storage. `GCS_PUBLIC_ENDPOINT` is the address a browser uses to reach stored images.
- **Credentials apply on first creation.** PostgreSQL and RabbitMQ apply the credentials in `.env` only when their volume is first created. After changing a password, remove the volumes or change it inside the running service.
- **RabbitMQ users.** There are three. `RABBITMQ_USER` / `RABBITMQ_PASS` is the administrator, created with the volume and used only by `rabbitmq-init` and for the management UI. `rabbitmq-init` creates `api` (`RABBITMQ_API_PASS`) and `ai` (`RABBITMQ_AI_PASS`), each allowed only its own queues and routing keys. It sets their passwords on every run, so changing one in `.env` takes effect on the next `make up` without removing the volume. Keep these passwords URL-safe, because they are part of `amqp://` URLs. `RABBITMQ_URL` in `.env` connects as `api` for the API running on your machine. The script is `deploy/rabbitmq-init.sh`, shared by the local and production Compose files.
- **Port 5432 taken.** Set `POSTGRES_PORT` in `.env` to another port (for example 5433), then change the port in `DATABASE_URL` in `.env` to match. Containers still use PostgreSQL on port 5432 internally.
- **Schema changes.** Run `npm run db:migrate -- --name <migration-name>` to create and apply a migration. `npm run db:generate` regenerates the Prisma Client when needed; generated code lives in `apps/api/src/generated/prisma/` and is ignored by Git.

## Stopping and resetting

`make down` (`docker compose --profile app down`) stops the stack. Data remains in the named volumes. `make reset` (or `docker compose down -v`) also deletes the volumes and their data.
