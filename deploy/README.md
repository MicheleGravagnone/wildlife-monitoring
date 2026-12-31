# Production deployment

This folder holds everything a server needs to run Wildlife Monitor: the production Compose file, the observability overlay, the RabbitMQ setup script, the files that build `.env`, and the database backup job. The server doesn't need the source code. It pulls prebuilt images from GHCR, which CI publishes on every push to `main` (tagged with the full commit SHA and `main`).

| File | Purpose |
|---|---|
| `compose.yaml` | `db`, `rabbitmq`, `migrate`, `rabbitmq-init`, `api`, `ai`, and `web`. Only `web` publishes a port. |
| `compose.observability.yaml` | Overlay that adds Prometheus, Loki, Alloy, and Grafana. Its configuration is in `observability/`. Only Grafana publishes a port, bound to `127.0.0.1`. |
| `rabbitmq-init.sh` | Creates the RabbitMQ exchanges, queues, and per-service users. The local `compose.yaml` mounts the same script. |
| `.env.example` | Template for `.env`, which holds secrets and the image tag. `.env` is ignored by Git. |
| `config.env.example` | Template for `.env.config`: the non-secret half of `.env`. |
| `fetch-secrets.sh` | Builds `.env` from `.env.config` plus the secrets in Google Secret Manager. |
| `deploy.sh` | Deploys one image tag: the steps under "Deploy or update", used by the GitHub Actions deploy. |
| `backup-db.sh` | Dumps PostgreSQL and uploads the dump to the backups bucket. |
| `systemd/` | The timer and service that run `backup-db.sh` every 6 hours. |

## Prerequisites

- Docker Engine with the Compose v2 plugin (`docker compose version`)
- This folder copied to the server
- Access to the GHCR images. If the packages are private, run `docker login ghcr.io` first.

## Configure

There are two ways to get a `.env`. Both produce the same file.

### On the GCE VM: from Secret Manager

Secrets live in Secret Manager (created by `infra/secrets.tf`, 7 in total), so no password is typed or stored on disk by hand.

```sh
cp config.env.example .env.config   # edit: IMAGE_TAG, GCS_BUCKET, and the other non-secret values
./fetch-secrets.sh
```

The script copies `.env.config` into a temporary file, appends the 7 secrets, and moves the result to `.env` with mode 600. It fails without writing `.env` if the config file is missing, a secret can't be read, or a value is empty, spans several lines, or has characters other than letters, digits, `_` and `-`. Compose expands `$` in `.env`, and the passwords go unescaped into `postgresql://` and `amqp://` URLs, so a secret such as `openssl rand -hex 24` is safe and one with `@`, `/`, `:` or `$` is not. Every secret needs a version first: Terraform creates the secrets empty. The VM's service account needs access to them, which `infra/` grants.

Set `GCP_PROJECT` if `gcloud` has no default project. `CONFIG_FILE` and `OUT_FILE` change the input and output paths.

### By hand

```sh
cp .env.example .env
```

Then edit `.env`:

- **Passwords.** Replace every example value. Use only letters, digits, `_` and `-` (for example `openssl rand -hex 24`). The passwords are inserted into `postgresql://` and `amqp://` URLs and Compose expands `$` in `.env`.
- **`IMAGE_TAG`.** Use the full commit SHA of a `main` commit whose CI run published images. Pin a SHA rather than `main`, so you always know which code is running and can roll back.
- **`WEB_PORT`.** The host port for the web frontend and the `/api/` proxy. Defaults to 80.

`.env` is also the file `fetch-secrets.sh` produces, so re-run the script after changing a secret or `.env.config`, and don't edit `.env` directly on the VM.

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

## Automatic deploys

`.github/workflows/deploy.yml` runs after CI succeeds on `main`. It waits for your approval, copies this folder's tracked files to the server over Identity-Aware Proxy, and runs `deploy.sh <commit SHA>`. GitHub signs in to Google Cloud with a short-lived token, so no key is stored. The workflow does nothing until the repository variable `DEPLOY_ENABLED` is `true`.

`deploy.sh` runs the sequence above with the observability overlay, restarts the observability containers so they reread their configuration, and checks `/api/v1/health` through nginx. If it fails, it restores the previous `.env` and `.env.config`, but containers it already replaced stay on the new version.

### One-time setup

1. Create the infrastructure: `terraform apply` in `infra/`. Add a version to each secret.
2. Prepare the server. Connect with `gcloud compute ssh wildlife-vm --tunnel-through-iap`, install Docker Engine with the Compose plugin, check that `gcloud` is available, then copy this folder to `/opt/wildlife-monitor/deploy`.
3. On the server, create `.env.config` from `config.env.example` and deploy once by hand: `sudo /opt/wildlife-monitor/deploy/deploy.sh <SHA>`.
4. In GitHub, under Settings → Environments, create `production`. Add yourself as a required reviewer and allow deployments only from `main`.
5. Under Settings → Secrets and variables → Actions → Variables, add:

   | Variable | Value |
   |---|---|
   | `GCP_PROJECT_ID` | the project id |
   | `GCP_ZONE` | the zone of the VM |
   | `GCP_VM_NAME` | `terraform output -raw vm_name` |
   | `GCP_WORKLOAD_IDENTITY_PROVIDER` | `terraform output -raw workload_identity_provider` |
   | `GCP_DEPLOY_SERVICE_ACCOUNT` | `terraform output -raw deploy_service_account_email` |
   | `DEPLOY_ENABLED` | `true`, once everything above works |

To roll back, run the workflow by hand (Actions → Deploy → Run workflow) with the SHA of an earlier `main` commit. Migrations aren't rolled back, as described under "Roll back".

## Observability

The overlay adds Prometheus, Loki, Alloy, and Grafana to the same project. Set `GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD`, and `OBS_COMPOSE_PROJECT` (the project name Alloy collects logs from, `wildlife-prod` here) in `.env`, then run from this folder:

```sh
docker compose -p wildlife-prod -f compose.yaml -f compose.observability.yaml up -d
```

Grafana listens on `127.0.0.1:3001` (`GRAFANA_PORT` changes it), so reach it through an SSH tunnel.

## Edge protections

nginx in `web` is the public entry point, behind the GCP load balancer:

- **Client IP.** The load balancer sends `X-Client-IP`. nginx trusts that header only from the load balancer ranges (`130.211.0.0/22` and `35.191.0.0/16`), so a client can't spoof its own address. The API keeps `TRUST_PROXY_HOPS: 1`.
- **Login rate limit.** `POST /api/v1/auth/login` allows 5 requests per minute per client IP, with a burst of 5. Beyond that, nginx answers `429` without reaching the API. The API enforces its own limit of 5 per minute as well.
- **`/metrics`.** Returns `404` at the edge.
- **Upload size.** nginx allows request bodies up to 1 MB, except `POST /api/v1/captures`, which allows 6 MB for camera images (the API accepts up to 5 MB).
- **Content-Security-Policy.** Sent on every response. Detection photos are signed `storage.googleapis.com` URLs, so that origin is allowed in `img-src`.
- **TLS and HSTS.** The load balancer, not nginx, enforces TLS 1.2 or newer and sends `Strict-Transport-Security`, so a local `http://localhost` is never pinned to HTTPS.
- **Swagger.** The API serves `/api/docs` only outside production, so it is not reachable here.

The `real_ip` behaviour only works behind the load balancer. Testing the image locally, nginx ignores `X-Client-IP`, so all requests share one address.

## Database backups

A systemd timer runs `backup-db.sh` at 00:00, 06:00, 12:00, and 18:00 UTC, so a failure loses at most 6 hours of data. If the VM was off at a scheduled time, `Persistent=true` runs the missed backup at boot, and `RandomizedDelaySec=5m` spreads the start.

Each run:

1. Runs `pg_dump -Fc` inside the `db` container (custom format, already compressed) into a private temporary file.
2. Checks the file isn't empty and that `pg_restore --list` can read it, also inside `db`, so the host needs no PostgreSQL client.
3. Uploads it to `gs://$BACKUPS_BUCKET/wildlife-<UTC timestamp>.dump` with `--if-generation-match=0`, which fails instead of overwriting an existing object.
4. Logs the file name and size.

The VM's service account has `roles/storage.objectCreator` on the backups bucket, which can add objects but not replace or delete them. The bucket deletes objects after 60 days.

Set `BACKUPS_BUCKET` in `.env.config`. The service reads `.env.config` only, never `.env`, so systemd doesn't hand the application secrets to the job. `docker compose` still reads `.env` from this folder, because `compose.yaml` needs it. A failed run is retried up to 5 times in 10 minutes, because after a reboot the database may not be healthy yet.

Install and start the timer (once, on the VM):

```sh
sudo cp systemd/wildlife-backup.service systemd/wildlife-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now wildlife-backup.timer
systemctl list-timers wildlife-backup.timer
```

The units assume this folder is at `/opt/wildlife-monitor/deploy`. To run a backup now and read its log:

```sh
sudo systemctl start wildlife-backup.service
journalctl -u wildlife-backup -n 20
gcloud storage ls gs://$BACKUPS_BUCKET/
```

### Restore

A backup you haven't restored isn't a backup, so rehearse this once. To restore after losing the VM's disk:

1. On a new VM, build `.env` with `fetch-secrets.sh`, then start only the database: `docker compose -p wildlife-prod up -d --wait db`. This creates an empty database from the `POSTGRES_*` values.
2. Pick a dump with `gcloud storage ls gs://$BACKUPS_BUCKET/` and download it with `gcloud storage cp`.
3. Restore it into the running database:

   ```sh
   docker compose -p wildlife-prod exec -T db sh -c \
     'pg_restore --no-owner --clean --if-exists -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < wildlife-<timestamp>.dump
   ```

4. Run the deploy sequence above. `migrate` finds the schema already applied.

`pg_restore` reads dumps made by the same or an older PostgreSQL major version, so keep `db` on `postgres:17` or restore with the version that made the dump.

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
