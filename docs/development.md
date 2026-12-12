# Development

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
compose.yaml              Local stack: PostgreSQL, RabbitMQ, GCS emulator, migrations, API, AI worker
Makefile                  Setup and day-to-day commands; run `make` to list them
```

## Conventions

- Unit tests (`*.spec.ts`) live next to their implementation. `test/e2e/` contains HTTP tests grouped by feature; `test/support/` contains their shared setup.
- Feature modules depend on the Prisma module directly, without dependencies on unrelated feature modules.
- Prisma is the source of persistence model types; input DTOs define request validation. Explicit public response DTOs will be introduced with access controls.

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

End-to-end HTTP tests use real PostgreSQL and require a **separate test database**. With the Compose database running, create it once, set its connection URL, apply migrations, then run the tests:

```sh
docker compose exec db sh -c 'createdb -U "$POSTGRES_USER" wildlife_test'

export TEST_DATABASE_URL='postgresql://wildlife:wildlife_local@localhost:5432/wildlife_test'
DATABASE_URL="$TEST_DATABASE_URL" npm run db:migrate:deploy
npm run test:e2e
```

Adjust the username, password, and port in `TEST_DATABASE_URL` if you changed the Compose settings. `TEST_DATABASE_URL` is necessary for end-to-end tests and must identify a database separate from development; tests create and clean up their own records and do not truncate tables.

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
- Docker image builds for every service, and publishing to GitHub Container Registry on `main`.
