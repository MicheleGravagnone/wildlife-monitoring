# Wildlife Monitor

A monorepo for wildlife monitoring: a NestJS REST API, a React web frontend (Trop), and a Python AI worker for wildlife observations from ESP32 camera and PIR sensors in parks around Łódź, Poland. Developed for the Research Based Workshop, AY 2026/27.

The domain separates physical **sensors**, fixed **deployments**, and classified **detections**, preserving observation locations when a sensor moves. The backend coordinates asynchronous photo capture ingestion with an AI vision service via **RabbitMQ** before persisting immutable observations to PostgreSQL.

![Logical architecture: ESP32 and browser connect over HTTPS to NGINX, which forwards to the backend; the backend stores data in PostgreSQL and images in object storage, pushes captures to a RabbitMQ queue consumed by the AI service, which reads images by key and pushes classifications to a second queue consumed by the backend; both queues dead-letter to a DLQ consumed by the backend](docs/diagrams/architecture-logical.png)
**TO BE UPDATED AFTER RABBITMQ CHANGES**

See [Architecture](docs/architecture.md) for the planned AWS deployment and UI wireframes.

## Tech stack

| Area      | Technology                                                       |
| --------- | ---------------------------------------------------------------- |
| API       | NestJS, TypeScript, Prisma, PostgreSQL, Swagger UI               |
| Frontend  | React, Vite, TypeScript, MapLibre GL                             |
| AI worker | Python, Google SpeciesNet, pika (RabbitMQ), google-cloud-storage |
| Messaging | RabbitMQ with a dead-letter queue                                |
| Storage   | Google Cloud Storage (fake-gcs-server locally)                   |
| Tooling   | npm workspaces, Docker Compose, Make, GitHub Actions             |
| Testing   | Vitest, database-backed HTTP tests, pytest                       |

## Quick start

Prerequisites: Node.js 24, npm, Docker Compose, GNU Make, and bash.

```sh
make setup   # create .env, start PostgreSQL, RabbitMQ and the GCS emulator, install, migrate
make dev     # API on :3000 and frontend on :5173, with hot reload
```

Swagger UI is at <http://localhost:3000/api/docs>. The frontend runs on a built-in mock API for the endpoints the backend doesn't serve yet. Run `make` to list every target. Full instructions are in [Getting started](docs/getting-started.md).

## Status

**Working today**

- PostgreSQL persistence with Prisma and versioned migrations.
- List, lookup, and creation endpoints for sensors, deployments, and detections, with request validation.
- Page-based pagination on `GET /detections`, and idempotent `POST /detections` retries on `eventId`.
- A Dockerized AI worker that consumes the capture queue, reads images from Google Cloud Storage, runs SpeciesNet, and publishes classifications.
- A React frontend built against the full API contract in [docs/openapi.yaml](docs/openapi.yaml).
- A Docker Compose stack, unit tests, database-backed HTTP tests, and CI.

**Planned**

- Service credentials and user authentication.
- The API side of asynchronous capture ingestion: publishing captures and consuming classifications via RabbitMQ.
- Object storage integration in the API for raw photo storage and presigned image URLs.
- Public and authenticated response views and private image access.
- Cross-field domain validation.

Current routes expose full database records. [API contract and status](docs/api-contract.md) lists which routes are implemented and which are planned.

## Documentation

| Document                                                         | What it covers                                                 |
| ---------------------------------------------------------------- | -------------------------------------------------------------- |
| [Getting started](docs/getting-started.md)                       | Running the stack, Make targets, services, configuration       |
| [Architecture](docs/architecture.md)                             | System diagrams, AWS deployment plan, wireframes               |
| [Domain model](docs/domain-model.md)                             | Sensors, deployments, detections, and the rules between them   |
| [API contract and status](docs/api-contract.md)                  | Route status and the RabbitMQ messaging contract               |
| [openapi.yaml](docs/openapi.yaml)                                | Machine-readable API contract                                  |
| [Development](docs/development.md)                               | Repository layout, conventions, tests, CI                      |
| [Web frontend](apps/web/README.md)                               | Running the frontend, the mock API, maps and credits           |
| [AI worker](services/ai/README.md)                               | How the worker classifies captures, configuration, tests       |
| [Local SpeciesNet pipeline test](docs/local-ai-pipeline-test.md) | Step-by-step smoke test with local images (Windows/PowerShell) |
