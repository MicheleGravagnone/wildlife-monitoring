# Production deployment

This folder holds everything a server needs to run Wildlife Monitor: the production Compose file, the RabbitMQ setup script, and an example environment file. The server doesn't need the source code. It pulls prebuilt images from GHCR, which CI publishes on every push to `main` (tagged with the full commit SHA and `main`).

| File | Purpose |
|---|---|
| `compose.yaml` | `db`, `rabbitmq`, `migrate`, `rabbitmq-init`, `api`, `ai`, and `web`. Only `web` publishes a port. |
| `rabbitmq-init.sh` | Creates the RabbitMQ exchanges, queues, and per-service users. The local `compose.yaml` mounts the same script. |
| `.env.example` | Template for `.env`, which holds secrets and the image tag. `.env` is ignored by Git. |

## Prerequisites

- Docker Engine with the Compose v2 plugin (`docker compose version`)
- This folder copied to the server
- Access to the GHCR images. If the packages are private, run `docker login ghcr.io` first.

## Configure

```sh
cp .env.example .env
```

Then edit `.env`:

- **Passwords.** Replace every example value. Keep `RABBITMQ_API_PASS` and `RABBITMQ_AI_PASS` URL-safe, because they are inserted into `amqp://` URLs.
- **`IMAGE_TAG`.** Use the full commit SHA of a `main` commit whose CI run published images. Pin a SHA rather than `main`, so you always know which code is running and can roll back.
- **`WEB_PORT`.** The host port for the web frontend and the `/api/` proxy. Defaults to 80.

PostgreSQL and RabbitMQ apply `POSTGRES_*` and `RABBITMQ_USER` / `RABBITMQ_PASS` only when their volume is first created. Changing them later has no effect unless you change the password inside the service or delete the volume, which deletes its data. `RABBITMQ_API_PASS` and `RABBITMQ_AI_PASS` are the exception: `rabbitmq-init` sets them again on every run.

## Deploy or update

Run these from this folder. The same sequence works for a first deploy and for an update: every step is idempotent.

```sh
docker compose -p wildlife-prod config -q
docker compose -p wildlife-prod pull
docker compose -p wildlife-prod up -d --wait db rabbitmq
docker compose -p wildlife-prod run --rm rabbitmq-init
docker compose -p wildlife-prod run --rm migrate
docker compose -p wildlife-prod up -d --wait --no-deps api ai web
```

1. **`config -q`** validates `compose.yaml` and `.env` without starting anything. A missing variable fails here with its `Set ... in .env` message.
2. **`pull`** downloads every image for `IMAGE_TAG` before anything is stopped, so a wrong tag or a registry problem fails while the old version is still running.
3. **`up -d --wait db rabbitmq`** starts the stateful services and waits until their healthchecks pass. If their configuration hasn't changed, Compose leaves the running containers alone.
4. **`run --rm rabbitmq-init`** creates or updates the exchanges, queues, users, and permissions through the RabbitMQ management API. It stops on the first error and prints RabbitMQ's reason.
5. **`run --rm migrate`** applies pending Prisma migrations. Prisma takes a lock in PostgreSQL, so two concurrent runs can't both apply the same migration.
6. **`up -d --wait --no-deps api ai web`** replaces the application containers with the new images and waits until they are healthy. `--no-deps` stops Compose from starting the one-offs again through `depends_on`, because steps 4 and 5 already ran them and checked their results.

The one-offs run with `run --rm` rather than as part of `up --wait`, because `up --wait` doesn't report a one-off container's result reliably. It can fail when a one-off exits successfully, and it doesn't check a one-off that is still running when the other services become healthy. `run` returns the container's real exit code, so a failed migration stops the sequence before the new API starts.

Always use the same project name (`-p wildlife-prod`). Compose prefixes volume names with it, so a different name starts a new stack with empty volumes and no data.

## Check the deployment

```sh
docker compose -p wildlife-prod ps
curl -i localhost/api/v1/health
docker compose -p wildlife-prod logs --tail 50 api
```

- `ps` shows `api`, `ai`, and `web` on the new tag, and `db`, `rabbitmq`, and `api` as `healthy`.
- `/api/v1/health` returns `200` with `{"status":"ok",...}`. A `503` means the API is running but the database isn't reachable.

To check the RabbitMQ setup:

```sh
docker compose -p wildlife-prod exec rabbitmq rabbitmqctl -q list_queues name type arguments
docker compose -p wildlife-prod exec rabbitmq rabbitmqctl -q list_permissions
```

## Roll back

Set `IMAGE_TAG` back to the previous SHA and run the deploy sequence again. Migrations aren't rolled back, so the older images run against the newer schema. This only works if each migration is backward compatible with the previous release, for example adding a nullable column rather than renaming or dropping one.

## Restarts and the API address

Long-running services use `restart: unless-stopped`. Docker restarts them when the process exits, even with exit code 0, and after the Docker daemon restarts. It doesn't restart a container that was stopped by hand (`docker stop`, `docker kill`, or `docker compose stop`/`kill`). To test the policy, end the process from inside instead:

```sh
docker exec wildlife-prod-api-1 kill 1
docker inspect -f '{{.RestartCount}}' wildlife-prod-api-1   # increases by 1
```

A replaced `api` container can get a new IP address. nginx in `web` looks up `api` through Docker's DNS (`resolver 127.0.0.11 valid=10s`) and caches the answer for at most 10 seconds, so it follows the new address without a `web` restart. To test this, give the old address to another container before recreating `api`:

```sh
docker compose -p wildlife-prod stop api
docker run -d --rm --name ipthief --network wildlife-prod_default alpine:3 sleep 600
docker compose -p wildlife-prod up -d --wait --force-recreate --no-deps api
curl -i localhost/api/v1/health   # 200, and web wasn't restarted
docker stop ipthief
```

## Logs

Every service uses the `json-file` driver with rotation: at most 3 files of 10 MB each per container.

```sh
docker compose -p wildlife-prod logs -f --tail 100 api
```
