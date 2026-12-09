# Wildlife Monitor

A monorepo for wildlife monitoring. It contains a NestJS REST API and a React web frontend, Trop, for wildlife observations from ESP32 camera and PIR sensors in parks around Łódź, Poland. Developed for the Research Based Workshop, AY 2026/27.

The domain separates physical **sensors**, fixed **deployments**, and classified **detections**, preserving observation locations when a sensor moves. The backend coordinates asynchronous photo capture ingestion with an external AI vision inference service via **RabbitMQ** before persisting immutable observations to PostgreSQL.

## Current scope

- PostgreSQL persistence with Prisma and a versioned initial migration.
- List, lookup, and creation endpoints for sensors, deployments, and detections.
- Request validation and Swagger UI.
- Vitest unit tests and database-backed HTTP end-to-end tests.
- A React web frontend built against the full API contract in [docs/openapi.yaml](docs/openapi.yaml), running on a mock API until the backend implements it.
- A Docker Compose stack with PostgreSQL, RabbitMQ, and RustFS (S3-compatible object storage). One-off containers apply database migrations and create the storage bucket.

Authentication, public response filtering, and API-side capture ingestion are planned. The Dockerized AI worker now consumes the documented RabbitMQ capture contract, reads images from S3-compatible storage, runs Google's SpeciesNet, and publishes classification results. The NestJS API does not yet publish or consume those messages. Current routes expose full database records. See [API contract and status](docs/api-contract.md) and [domain model](docs/domain-model.md) for more details.

## Architecture

The target system, sketched by hand. ESP32 traps and browsers reach the backend through NGINX over HTTPS. The backend stores images in object storage and publishes captures to RabbitMQ. The AI service consumes them, reads each image by key, and publishes classifications back. Failed messages go to a dead-letter queue that the backend consumes.

![Logical architecture: ESP32 and browser connect over HTTPS to NGINX, which forwards to the backend; the backend stores data in PostgreSQL and images in object storage, pushes captures to a RabbitMQ queue consumed by the AI service, which reads images by key and pushes classifications to a second queue consumed by the backend; both queues dead-letter to a DLQ consumed by the backend](docs/diagrams/architecture-logical.png)

Planned AWS deployment: the same services run with Docker Compose on one EC2 instance in a public subnet. S3 replaces object storage, an IAM instance role grants bucket access, and secrets live in SSM Parameter Store.

![AWS deployment: DNS record and Elastic IP lead through a security group to an EC2 instance running Docker Compose with NGINX, the NestJS backend, the Python AI service, RabbitMQ, and PostgreSQL on EBS; the backend and AI service access a private S3 bucket through an IAM instance role, and secrets are read from SSM Parameter Store](docs/diagrams/architecture-aws.png)

UI wireframes for the public overview and the logged-in live map are in [docs/wireframes](docs/wireframes/ui-wireframes.png).

## Run locally

Prerequisites: Node.js 24, npm, Docker Compose, GNU Make, and bash. The API runs on your machine and connects to the services in Docker through `localhost`.

```sh
make setup
make dev
```

`make setup` creates `.env` from `.env.example` if it doesn't exist and starts PostgreSQL, RabbitMQ, and RustFS. It waits until they are healthy, then installs dependencies, generates the Prisma Client, and applies migrations. It is safe to run again. If your `.env` lacks keys that `.env.example` defines, it lists them.

`make dev` runs the API (<http://localhost:3000>) and the frontend (<http://localhost:5173>) with hot reload. Their output is prefixed with `[api]` and `[web]`, and Ctrl+C stops both. Run `make` on its own to list every target.

| Target        | What it does                                                               |
| ------------- | -------------------------------------------------------------------------- |
| `make setup`  | First-time setup, as above                                                 |
| `make dev`    | API and frontend with hot reload (`make dev-api` / `make dev-web` for one) |
| `make up`     | Start the base services and wait until they are healthy                    |
| `make stack`  | Build and start the full containerized stack                               |
| `make status` | Every container with its state, health, and ports                          |
| `make logs`   | Follow logs of all services, or one with `make logs s=api`                 |
| `make down`   | Stop all containers; data in volumes is kept                               |
| `make reset`  | Delete all local data (volumes) and run setup again, after confirmation    |

Set `NO_COLOR=1` to turn off coloured output. Without Make, the equivalent commands are:

```sh
cp .env.example .env
docker compose up -d --wait db rabbitmq rustfs
docker compose run --rm rabbitmq-init
docker compose run --rm storage-init
npm ci
npm run db:generate
npm run db:migrate:deploy
npm run start:dev
```

The first command starts PostgreSQL, RabbitMQ, and RustFS and returns once they are healthy. The one-off containers then run separately: `rabbitmq-init` creates the RabbitMQ exchanges, queues, and per-service users (see [the messaging contract](docs/api-contract.md#asynchronous-messaging-contract-rabbitmq--amqp)), and `storage-init` creates the `captures` bucket. Both are idempotent. They run with `docker compose run` because `up --wait` doesn't report a one-off container's result reliably: it can fail on a one-off that exited successfully, and it doesn't check one that is still running when the long-running services become healthy. `run` returns the container's real exit code. A plain `docker compose up` also runs both one-offs, but doesn't stop if they fail.

Alternatively, to run the entire backend containerized, use `make stack`. After the steps above, it runs:

```sh
docker compose --profile app build
docker compose --profile app run --rm migrate
docker compose --profile app up -d --wait --no-deps api ai
```

This adds the API, the AI worker, and a one-off `migrate` container that applies pending Prisma migrations. `docker compose --profile app up -d --build` also works: the API starts only after `migrate` and `rabbitmq-init` succeed, and the AI worker after `rabbitmq-init` and `storage-init`. On first startup, the worker downloads the SpeciesNet model weights into the persistent `speciesnet_models` volume; it needs internet access for this initial download. Follow its startup and inference logs with `docker compose logs -f ai`.

The worker reads jobs from `captures.raw`, fetches the image's `imageKey` from the `captures` bucket, runs the SpeciesNet detector/classifier ensemble with the `POL` country geofence, then publishes the result to `detections.classified`. Its default prefetch is one image at a time (`AI_PREFETCH_COUNT=1`). The API's capture upload route and RabbitMQ consumer are still planned, so the worker can currently be exercised with a message matching [the capture queue contract](docs/api-contract.md#queue-capturesraw). To override the defaults, set `SPECIESNET_MODEL`, `SPECIESNET_COUNTRY`, or `AI_PREFETCH_COUNT` in `.env`. By default, `services/ai/Dockerfile` installs CPU-only PyTorch wheels (`TORCH_INDEX_URL=https://download.pytorch.org/whl/cpu`); pass `--build-arg TORCH_INDEX_URL=https://download.pytorch.org/whl/cu126` to build a CUDA-enabled image.

For a step-by-step Windows/PowerShell smoke test with local `.webp` images, see [the local SpeciesNet pipeline test guide](docs/local-ai-pipeline-test.md).

### Local services

| Service         | Profile | Purpose                                                                   | Address                                                                                              |
| --------------- | ------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `db`            |         | PostgreSQL                                                                | `localhost:5432`                                                                                     |
| `rabbitmq`      |         | Message broker with management UI                                         | AMQP `localhost:5672`, UI <http://localhost:15672> (`RABBITMQ_USER` / `RABBITMQ_PASS`)               |
| `rustfs`        |         | S3-compatible object storage, standing in for Amazon S3                   | S3 API `localhost:9000`, console <http://localhost:9001> (`RUSTFS_ACCESS_KEY` / `RUSTFS_SECRET_KEY`) |
| `rabbitmq-init` |         | One-off: creates RabbitMQ exchanges, queues, and the `api` and `ai` users | none                                                                                                 |
| `storage-init`  |         | One-off: creates the `captures` bucket if it is missing                   | none                                                                                                 |
| `migrate`       | `app`   | One-off: applies pending Prisma migrations                                | none                                                                                                 |
| `api`           | `app`   | NestJS API                                                                | <http://localhost:3000>                                                                              |
| `ai`            | `app`   | AI inference worker                                                       | none                                                                                                 |

Published ports are bound to `127.0.0.1`, so the services are reachable only from your machine. The `full` profile currently starts the same services as `app`.

The API is available at <http://localhost:3000>; Swagger UI is at <http://localhost:3000/api/docs>. Resource routes are versioned under `/api/v1`: `/api/v1/sensors`, `/api/v1/deployments`, and `/api/v1/detections`.

To stop the stack, run `make down` (`docker compose --profile app down`). Data remains in the named volumes. `make reset` (or `docker compose down -v`) also deletes the volumes and their data. PostgreSQL, RabbitMQ, and RustFS apply the credentials in `.env` only when their volume is first created. After changing a password, remove the volumes or change it inside the running service.

`.env` holds values for processes on your machine, such as `localhost` addresses in `DATABASE_URL` and `AWS_ENDPOINT_URL`. Containers reach each other by service name instead (`db`, `rabbitmq`, `rustfs`), so `compose.yaml` sets those addresses directly. `S3_REGION` is shared by RustFS and the AWS CLI so that bucket creation matches the server's region.

RabbitMQ has three users. `RABBITMQ_USER` / `RABBITMQ_PASS` is the administrator, created with the volume and used only by `rabbitmq-init` and for the management UI. `rabbitmq-init` creates `api` (`RABBITMQ_API_PASS`) and `ai` (`RABBITMQ_AI_PASS`), each allowed only its own queues and routing keys. It sets their passwords on every run, so changing one in `.env` takes effect on the next `make up` without removing the volume. Keep these passwords URL-safe, because they are part of `amqp://` URLs. `RABBITMQ_URL` in `.env` connects as `api` for the API running on your machine. The script is `deploy/rabbitmq-init.sh`, shared by the local and production Compose files.

If host port 5432 is unavailable, set `POSTGRES_PORT` in `.env` to another port (for example 5433), then change the port in `DATABASE_URL` in `.env` to match. Containers still use PostgreSQL on port 5432 internally. For local schema development, run `npm run db:migrate -- --name <migration-name>` to create and apply a migration. `npm run db:generate` regenerates the Prisma Client when needed; generated code lives in `apps/api/src/generated/prisma/` and is ignored by Git.

## Web frontend

The frontend (`apps/web`) is React, Vite and TypeScript. It follows the Trop design: a public overview and field journal, and staff pages for sensors, the capture pipeline and the LIVE 3D map.

To run it locally, from the repository root:

```sh
npm ci
npm run dev:web
```

Once dependencies are installed, `make dev-web` does the same. `make dev` runs the frontend together with the API.

Open <http://localhost:5173>. The API and database don't need to be running: the frontend uses its built-in mock API (see below). Code changes reload in the browser as you save. When the real API is used, the dev server proxies `/api` to it on port 3000 (override with `API_PROXY_TARGET`).

To run the production build in Docker instead:

```sh
docker build -f apps/web/Dockerfile -t wildlife-web .
docker run --rm -p 8080:8080 \
  --add-host=host.docker.internal:host-gateway \
  -e API_UPSTREAM=http://host.docker.internal:3000 \
  wildlife-web
```

Open <http://localhost:8080>. nginx serves the app and forwards `/api` to `API_UPSTREAM`. The `--add-host` flag is needed on Linux, where `host.docker.internal` isn't defined by default.

Most endpoints the frontend uses exist only in [docs/openapi.yaml](docs/openapi.yaml) so far, so by default the app answers them itself with a mock API (`apps/web/src/mocks`). The mock serves deterministic sample data, and new sightings keep arriving while the app is open. Any email and password sign in to the mock. Set `VITE_API_MOCKS=false` to use the real API instead.

- `?mocks=inpage` mocks requests in the page instead of through a service worker. The app falls back to this automatically if the worker can't start.
- `?mockUser=staff` starts the mock signed in.

Both are useful for headless screenshots.

The LIVE map uses MapLibre GL with vector tiles from [OpenFreeMap](https://openfreemap.org), which the viewer's browser loads directly. Species and park photographs come from Wikimedia Commons; their credits are in `apps/web/public/assets/CREDITS.md` and in the site footer.

## Repository layout

The repository uses npm workspaces. Root scripts (`npm run build`, `npm test`, `npm run lint`, `npm run typecheck`) run the matching script in every workspace; one `.env` at the root serves Compose and the API.

```text
apps/
  api/                    NestJS API (workspace @wildlife-monitor/api)
    src/
      main.ts             Application bootstrap, validation, Swagger
      app.module.ts       Feature composition
      sensors/            Physical device registration and lookup
      deployments/        Fixed installations and locations
      detections/         Classified capture events
      prisma/             Shared database provider and lifecycle
    prisma/               Schema and versioned migrations
    test/                 HTTP tests and shared test support
    examples/             HTTP requests for manual exploration
    Dockerfile            Built from the repository root; builder, migrate, prod-deps and runner stages
  web/                    React frontend (workspace @wildlife-monitor/web)
    src/
      api/                Types mirroring docs/openapi.yaml, fetch client, query hooks
      mocks/              Mock API for endpoints the backend doesn't serve yet
      shell/              App frame, navigation island, page transitions
      pages/              Overview, Journal, Sensors, System, LIVE
      components/         Bubbles, drawers, dropdowns and other shared UI
      lib/                Species and park reference data, time and sun helpers
    public/assets/        Colour-graded photographs and their credits
services/
  ai/                     Dockerized SpeciesNet worker, Dockerfile, and pytest unit tests
docs/                     Domain rules, API contracts, diagrams, and wireframes
compose.yaml              Local stack: PostgreSQL, RabbitMQ, RustFS, migrations, API, AI worker
Makefile                  Setup and day-to-day commands; run `make` to list them
```

Unit tests (`*.spec.ts`) live next to their implementation. `test/e2e/` contains HTTP tests grouped by feature; `test/support/` contains their shared setup. Feature modules depend on the Prisma module directly, without dependencies on unrelated feature modules. Prisma is the source of persistence model types; input DTOs define request validation. Explicit public response DTOs will be introduced with access controls.

## Tests and checks

```sh
npm run build
npm run lint
npm run typecheck
npm run format:check
npm test
```

`npm test` runs unit tests, which mock database access and need no running database. End-to-end HTTP tests use real PostgreSQL and require a **separate test database**. With the Compose database running, create it once, set its connection URL, apply migrations, then run the tests:

```sh
docker compose exec db sh -c 'createdb -U "$POSTGRES_USER" wildlife_test'

export TEST_DATABASE_URL='postgresql://wildlife:wildlife_local@localhost:5432/wildlife_test'
DATABASE_URL="$TEST_DATABASE_URL" npm run db:migrate:deploy
npm run test:e2e
```

Adjust the username, password, and port in `TEST_DATABASE_URL` if you changed the Compose settings. `TEST_DATABASE_URL` is necessary for end-to-end tests and must identify a database separate from development; tests create and clean up their own records and do not truncate tables. GitHub Actions runs these database-backed tests alongside the quality checks on pull requests.

To run the Python AI worker unit tests locally (lightweight — no PyTorch or SpeciesNet download required):

```sh
python3 -m venv services/ai/.venv
services/ai/.venv/bin/pip install -r services/ai/requirements-dev.txt
services/ai/.venv/bin/pytest services/ai -v
```

## Next milestones

- Service credentials and user authentication.
- Asynchronous capture ingestion and AI inference integration via RabbitMQ (AMQP).
- Object storage integration in the API for raw photo storage and presigned image URLs (RustFS locally, Amazon S3 in production).
- Public and authenticated response views and private image access.
- Idempotent ingestion and cross-field domain validation.
- Pagination.
