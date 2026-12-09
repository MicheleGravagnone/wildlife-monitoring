# Local SpeciesNet Worker Smoke Test

This guide starts the local stack and manually verifies `.webp` image classification through the AI worker. Test images and `.env` stay local — the `testowowo/` directory is ignored by Git.

## 1. Check out the branch

If you already have the repository cloned:

```powershell
git fetch origin
git switch --track -c ai-test-range origin/ai-test-range
```

If the branch already exists locally:

```powershell
git switch ai-test-range
git pull
```

## 2. Prepare Docker Desktop and `.env`

Start Docker Desktop in Linux containers mode. From the repository root, create `.env` (and check for any missing keys) with:

```sh
make env
```

If you are on Windows without GNU Make / bash, copy `.env.example` in PowerShell instead:

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
```

If port `5432` is already in use or Windows refuses to bind it, set the following in `.env`:

```env
POSTGRES_PORT=5433
DATABASE_URL=postgresql://wildlife:wildlife_local@localhost:5433/wildlife
```

If you changed the RustFS credentials in `.env`, use the same values in the image upload step below.

## 3. Start the services

```powershell
docker compose up -d --wait db rabbitmq rustfs
docker compose run --rm rabbitmq-init
docker compose run --rm storage-init
docker compose --profile app build
docker compose --profile app run --rm migrate
docker compose --profile app up -d --wait --no-deps api ai
docker compose --profile app ps
```

If the bucket does not exist yet, `storage-init` may print `HeadBucket 404` followed by `make_bucket: captures`. That means it created the bucket successfully.

The first AI image build can take a few minutes. On first startup, the worker downloads the SpeciesNet weights into the persistent `speciesnet_models` volume. Wait for `SpeciesNet worker ready`:

```powershell
docker compose logs -f ai
```

The worker processes one message at a time (`prefetch=1`). On CPU, a single image can take several seconds to classify.

## 4. Upload `.webp` images to local storage

Place your test images in the `testowowo` directory at the repository root. You can upload the whole directory at once using the AWS CLI container — no local AWS CLI installation or AWS account is required:

```powershell
docker run --rm --mount "type=bind,source=$($PWD.Path),target=/work,readonly" -e AWS_ACCESS_KEY_ID=wildlife -e AWS_SECRET_ACCESS_KEY=wildlife_local -e AWS_DEFAULT_REGION=eu-central-1 amazon/aws-cli:2.42.5 --endpoint-url http://host.docker.internal:9000 s3 cp /work/testowowo/ s3://captures/smoke-tests/ --recursive
```

The default credentials above come from `.env.example`. After uploading, for example `testowowo/OIP.webp`, its `imageKey` is `smoke-tests/OIP.webp`.

## 5. Generate capture messages for the images

In a separate PowerShell window at the repository root, generate one JSON payload per `.webp` file:

```powershell
$deploymentId = [guid]::NewGuid().ToString()
$capturedAt = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')
Get-ChildItem -LiteralPath .\testowowo -File -Filter *.webp | Sort-Object Name | ForEach-Object {
    $payload = [ordered]@{
        eventId = [guid]::NewGuid().ToString()
        deploymentId = $deploymentId
        capturedAt = $capturedAt
        imageKey = "smoke-tests/$($_.Name)"
    }
    Write-Output "### $($_.Name)"
    Write-Output ($payload | ConvertTo-Json -Compress)
}
```

Each JSON payload gets a unique `eventId`. In this smoke test, the worker does not validate `deploymentId` because the API does not consume classification results yet. Once persistence is wired up, you will need the ID of an existing deployment.

## 6. Publish the messages in RabbitMQ

Open <http://localhost:15672> and sign in with `RABBITMQ_USER` and `RABBITMQ_PASS` from `.env` (defaults: `wildlife` / `wildlife_local`). For each generated JSON payload individually:

1. Go to **Exchanges → `wildlife` → Publish message**.
2. Set the routing key to `capture.raw`.
3. Paste a single JSON object into the payload field and click **Publish message**.

Do not paste multiple JSON objects into one message. The worker consumes them from `captures.raw` and publishes results to `detections.classified`.

## 7. Check the results

In the AI worker logs, you should see `Classified capture ... as ...`. You can also inspect the results under **Queues → `detections.classified` → Get messages** (choose a mode with `requeue true` so messages remain in the queue after inspection).

- `IDENTIFIED` — the model identified a species.
- `UNKNOWN` — the model did not reach a confident species-level identification; an animal may be present, but the prediction is too broad.
- `NO_ANIMAL` — no animal was detected (blank, human, or vehicle).

The API does not consume `detections.classified` yet, so results are not written to PostgreSQL. To stop the stack without deleting data or downloaded model weights:

```powershell
docker compose --profile app down
```
