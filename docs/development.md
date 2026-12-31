# Development

## Repository layout

The repository uses npm workspaces. Root scripts (`npm run build`, `npm test`, `npm run lint`, `npm run typecheck`) run the matching script in every workspace; one `.env` at the root serves Compose and the API.

```text
apps/
  api/                    NestJS API (workspace @wildlife-monitor/api)
    src/
      main.ts             Application bootstrap, validation, Swagger (not in production)
      app.module.ts       Feature composition
      auth/               Sessions, login, password hashing, service-token guards
      sensors/            Physical device registration and lookup
      deployments/        Fixed installations and locations
      captures/           Photo upload: stores the image and queues it for the AI worker
      detections/         Classified capture events, response views, queue consumer
      storage/            Google Cloud Storage uploads and signed URLs
      rabbitmq/           Broker connection, publishing and consuming
      health/             Readiness check
      stats/              Public aggregates over identified detections
      pipeline/           Pipeline status for the staff System page
      metrics/            Prometheus metrics
      cli/                Command to create staff users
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
    nginx/                Production nginx config: /api proxy, rate limit, security headers
    Dockerfile            Builds the app and serves it with nginx
services/
  ai/                     Dockerized SpeciesNet worker, Dockerfile, and pytest unit tests
deploy/                   Production Compose files, observability config, secrets script, database backup, systemd units
infra/                    Terraform for the Google Cloud infrastructure (VM, load balancer, buckets, IAM, secrets)
.github/workflows/        CI: checks, tests, Terraform validation, image builds and publishing
docs/                     Domain rules, API contracts, diagrams, and wireframes
compose.yaml              Local stack: PostgreSQL, RabbitMQ, GCS emulator, migrations, API, AI worker
Makefile                  Setup and day-to-day commands; run `make` to list them
```

## Conventions

- Unit tests (`*.spec.ts`) live next to their implementation. `test/e2e/` contains HTTP tests grouped by feature; `test/support/` contains their shared setup.
- Feature modules depend on the Prisma module directly, without dependencies on unrelated feature modules.
- Prisma is the source of persistence model types; input DTOs define request validation. Detection responses are built by the view mappers in `detections/detection-views.ts`, which list every field explicitly, so a new column stays private until it is added there.

## Staff users

There is no sign-up route. Create a user from the repository root, after `make up` and with the migrations applied:

```sh
npm run build -w @wildlife-monitor/api
npm run user:create -w @wildlife-monitor/api -- \
  --email ada@example.com --name Ada --surname Nowak --role DEVELOPER
```

The role is `DEVELOPER` or `ADMINISTRATOR`. The password (12 to 1024 characters) is read from stdin: you are prompted for it without echo, or you can pipe it in. It is never accepted as an argument, which would leave it in the shell history and the process list.

In the production image, run `node dist/cli/create-user.js` with the same flags inside the API container, using `-it` so it can prompt.

## Tests and checks

```sh
npm run build
npm run lint
npm run typecheck
npm run format:check
npm test
```

`npm test` runs unit tests, which mock database access and need no running database.

### End-to-end tests

End-to-end HTTP tests use real PostgreSQL and require a **separate test database**, set as `TEST_DATABASE_URL` in `.env`. Run them with:

```sh
make test-e2e
```

It starts the base services, generates the Prisma Client, creates the test database if it is missing, applies migrations, and runs the tests. Object storage and RabbitMQ are stubbed in the tests.

`TEST_DATABASE_URL` must use the same username, password, and port as the Compose database, and name a database separate from development. Tests create and clean up their own records and do not truncate tables.

### AI worker tests

The Python unit tests are lightweight: no PyTorch or SpeciesNet download required.

```sh
python3 -m venv services/ai/.venv
services/ai/.venv/bin/pip install -r services/ai/requirements-dev.txt
services/ai/.venv/bin/pytest services/ai -v
```

## Continuous integration

GitHub Actions (`.github/workflows/ci.yml`) runs on pull requests and on pushes to `main`:

- code quality and unit tests (format, lint, typecheck, build, unit tests, Compose validation);
- database-backed HTTP tests against PostgreSQL;
- AI worker unit tests;
- Terraform formatting and validation for `infra/`;
- Docker image builds for every service, and publishing to GitHub Container Registry on `main` (tagged with the commit SHA).
