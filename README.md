# Wildlife Monitor

A monorepo for wildlife monitoring: a NestJS REST API, a React web frontend (Trop), a Python AI worker, and the Terraform and Compose files that deploy them to Google Cloud, for wildlife observations from ESP32 camera and PIR sensors in parks around Łódź, Poland. Developed for the Research Based Workshop, AY 2026/27.

The domain separates physical **sensors**, fixed **deployments**, and classified **detections**, preserving observation locations when a sensor moves. The backend coordinates asynchronous photo capture ingestion with an AI vision service via **RabbitMQ** before persisting immutable observations to PostgreSQL.

![System architecture on Google Cloud: sensors and browsers reach an application load balancer (L7), which forwards to nginx and the NestJS API on a Compute Engine VM; the API uses PostgreSQL, Cloud Storage and RabbitMQ, the AI service classifies captures through RabbitMQ, a timer backs up the database to a bucket, and Prometheus, Loki and Grafana provide observability](docs/diagrams/architecture-gcp.svg)

See [Production deployment](deploy/README.md) for how the system runs on Google Cloud.

### AWS deployment designs

The project isn't deployed on AWS. These diagrams show how it could be, and would need changes to the code and Terraform first.

- [Single EC2 instance](docs/diagrams/architecture-aws.svg): the current Docker Compose stack behind an Application Load Balancer, with Amazon S3 and SSM Parameter Store.
- [Production-scale setup](docs/diagrams/architecture-aws-production.svg): CloudFront, ECS Fargate, RDS for PostgreSQL and SQS across multiple Availability Zones.

## Tech stack

| Area           | Technology                                                                                                                   |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| API            | NestJS, TypeScript, Prisma, PostgreSQL 17, Swagger UI (outside production)                                                   |
| Auth           | Cookie sessions with scrypt password hashes for staff; bearer tokens for the provisioning and ingestion services             |
| Frontend       | React, Vite, TypeScript, MapLibre GL                                                                                         |
| Edge           | nginx: static files, `/api` proxy, login rate limit, security headers                                                        |
| AI worker      | Python, Google SpeciesNet, pika (RabbitMQ), google-cloud-storage                                                             |
| Messaging      | RabbitMQ with quorum queues and dead-letter queues                                                                           |
| Storage        | Google Cloud Storage with signed image URLs (fake-gcs-server locally)                                                        |
| Observability  | Prometheus (metrics), Loki (logs) and Grafana (dashboards), with Grafana Alloy collecting logs                               |
| Infrastructure | Terraform on Google Cloud: Compute Engine, global Application Load Balancer, Cloud NAT, Identity-Aware Proxy, Secret Manager |
| Delivery       | GitHub Actions, GitHub Container Registry, Docker Compose, systemd timer for database backups                                |
| Tooling        | npm workspaces, Make                                                                                                         |
| Testing        | Vitest, database-backed HTTP tests, pytest                                                                                   |

## Quick start

Prerequisites: Node.js 24, npm, Docker Compose, GNU Make, and bash.

```sh
make setup   # create .env, start PostgreSQL, RabbitMQ and the GCS emulator, install, migrate
make dev     # API on :3000 and frontend on :5173, with hot reload
```

Swagger UI is at <http://localhost:3000/api/docs>. The frontend runs on a built-in mock API for the endpoints the backend doesn't serve yet. `make obs-up` adds Prometheus, Loki and Grafana (<http://localhost:3001>). Run `make` to list every target. Full instructions are in [Getting started](docs/getting-started.md).

## Status

**Working today**

- PostgreSQL persistence with Prisma and versioned migrations.
- Staff sign-in with session cookies (rate limited), a command to create staff users, and separate bearer tokens for the provisioning and ingestion services.
- Routes for sensors, deployments, and detections with request validation, page-based pagination, and idempotent retries on `eventId`. Detections have a public view (no coordinates or hardware details) and an authenticated view.
- The full capture pipeline: `POST /captures` stores the photo in Cloud Storage and queues it in RabbitMQ, the AI worker classifies it with SpeciesNet, and the API stores the result. Staff get short-lived signed URLs for photos.
- Public statistics endpoints: headline totals, figures per species and per park, and daily and hourly activity.
- A pipeline status view for staff: component health, queue depths, throughput, latency and storage use.
- A React frontend built against the API contract in [docs/openapi.yaml](docs/openapi.yaml).
- Observability: a Prometheus `/metrics` endpoint on the API, plus Prometheus, Loki, Alloy and Grafana.
- A production deployment on Google Cloud, defined in Terraform: HTTPS load balancer, a private VM running Docker Compose, secrets in Secret Manager, and a database backup to Cloud Storage every 6 hours. CI publishes the images to GitHub Container Registry.
- Unit tests, database-backed HTTP tests, and CI.

**Planned**

- A live detection stream, and sensor health and heartbeats. These are the operations marked `x-status: planned` in [docs/openapi.yaml](docs/openapi.yaml), and the frontend answers them with its mock API for now.
- A consumer for the dead-letter queues. Failed messages are collected there, but nothing reads them yet.

[API contract and status](docs/api-contract.md) lists which routes are implemented and which are planned.

## Documentation

| Document                                                         | What it covers                                                 |
| ---------------------------------------------------------------- | -------------------------------------------------------------- |
| [Getting started](docs/getting-started.md)                       | Running the stack, Make targets, services, configuration       |
| [Domain model](docs/domain-model.md)                             | Sensors, deployments, detections, and the rules between them   |
| [API contract and status](docs/api-contract.md)                  | Route status and the RabbitMQ messaging contract               |
| [openapi.yaml](docs/openapi.yaml)                                | Machine-readable API contract                                  |
| [Development](docs/development.md)                               | Repository layout, conventions, tests, CI                      |
| [Production deployment](deploy/README.md)                        | Deploying, secrets, observability, backups and restore         |
| [Web frontend](apps/web/README.md)                               | Running the frontend, the mock API, maps and credits           |
| [AI worker](services/ai/README.md)                               | How the worker classifies captures, configuration, tests       |
| [Local SpeciesNet pipeline test](docs/local-ai-pipeline-test.md) | Step-by-step smoke test with local images (Windows/PowerShell) |
