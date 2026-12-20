# AI worker

A RabbitMQ worker that runs Google's [SpeciesNet](https://github.com/google/cameratrapai) over stored captures. It has no HTTP API and no database access.

## How it works

1. Reads jobs from the `captures.raw` queue.
2. Validates the message and fetches the image's `imageKey` from the `captures` bucket in Google Cloud Storage.
3. Runs the SpeciesNet detector/classifier ensemble with the `POL` country geofence.
4. Maps the prediction to `IDENTIFIED`, `UNKNOWN` or `NO_ANIMAL`, and publishes the result to `detections.classified` (persistent, `mandatory`, `message_id` set to the `eventId`). The input message is acknowledged only after the publish is confirmed.

Malformed messages are rejected without requeue so they reach the dead-letter queue. Transient failures are requeued, the worker reconnects to RabbitMQ when the connection drops, and it shuts down cleanly on SIGTERM and SIGINT.

The message formats are specified in [the capture queue contract](../../docs/api-contract.md#queue-capturesraw). The API's `POST /api/v1/captures` route publishes these jobs and its consumer stores the results, so the worker runs as part of the whole stack. To exercise it alone, publish a message matching that contract. For a step-by-step Windows/PowerShell smoke test with local `.webp` images, see [the local SpeciesNet pipeline test guide](../../docs/local-ai-pipeline-test.md).

## Configuration

| Variable                   | Purpose                             | Default                                 |
| -------------------------- | ----------------------------------- | --------------------------------------- |
| `SPECIESNET_MODEL`         | SpeciesNet model to load            | SpeciesNet's default model              |
| `SPECIESNET_COUNTRY`       | Country used for geofencing         | `POL`                                   |
| `AI_PREFETCH_COUNT`        | Images processed at a time          | `1`                                     |
| `GCS_BUCKET`               | Bucket holding the captures         | `captures`                              |
| `STORAGE_EMULATOR_HOST`    | Emulator address                    | unset (real GCS)                        |
| `RABBITMQ_URL`             | Broker connection URL               | `amqp://guest:guest@localhost:5672/%2F` |
| `RABBITMQ_RECONNECT_DELAY` | Seconds to wait before reconnecting | `5`                                     |

Set these in `.env`. See [Getting started](../../docs/getting-started.md) for how the worker fits into the local stack.

## Running

Through Docker Compose (`make stack`), as described in [Getting started](../../docs/getting-started.md#running-the-whole-backend-in-containers). On first startup the worker downloads the model weights into the persistent `speciesnet_models` volume.

By default, `Dockerfile` installs CPU-only PyTorch wheels (`TORCH_INDEX_URL=https://download.pytorch.org/whl/cpu`). To build a CUDA-enabled image:

```sh
docker build --build-arg TORCH_INDEX_URL=https://download.pytorch.org/whl/cu126 services/ai
```

## Tests

The unit tests mock the broker, storage and the model, so they need no GPU, SpeciesNet download or network. From the repository root:

```sh
python3 -m venv services/ai/.venv
services/ai/.venv/bin/pip install -r services/ai/requirements-dev.txt
services/ai/.venv/bin/pytest services/ai -v
```
