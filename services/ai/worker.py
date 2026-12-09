"""RabbitMQ worker that runs Google's SpeciesNet over stored captures."""

from __future__ import annotations

import json
import logging
import os
import signal
import tempfile
import time
from datetime import datetime, timezone
from importlib.metadata import PackageNotFoundError, version
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import boto3
import pika
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from speciesnet import DEFAULT_MODEL, SpeciesNet

LOG = logging.getLogger("wildlife.ai")
QUEUE = "captures.raw"
EXCHANGE = "wildlife"
ROUTING_KEY = "detection.classified"
MODEL_NAME = os.getenv("SPECIESNET_MODEL", DEFAULT_MODEL)
MODEL_COUNTRY = os.getenv("SPECIESNET_COUNTRY", "POL")
PREFETCH_COUNT = max(1, int(os.getenv("AI_PREFETCH_COUNT", "1")))
RECONNECT_DELAY = max(1, int(os.getenv("RABBITMQ_RECONNECT_DELAY", "5")))
_shutdown = False


class InvalidMessage(ValueError):
    """The job cannot be processed and should go straight to the DLQ."""


def _handle_shutdown(_signum: int, _frame: Any) -> None:
    global _shutdown
    _shutdown = True


def _required_string(payload: dict[str, Any], key: str) -> str:
    value = payload.get(key)
    if not isinstance(value, str) or not value.strip():
        raise InvalidMessage(f"Missing or invalid {key}")
    return value.strip()


def parse_capture(body: bytes) -> dict[str, str]:
    try:
        payload = json.loads(body)
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise InvalidMessage("Message is not valid UTF-8 JSON") from exc
    if not isinstance(payload, dict):
        raise InvalidMessage("Message JSON must be an object")

    capture = {
        key: _required_string(payload, key)
        for key in ("eventId", "deploymentId", "capturedAt", "imageKey")
    }
    try:
        captured_at = datetime.fromisoformat(
            capture["capturedAt"].replace("Z", "+00:00")
        )
    except ValueError as exc:
        raise InvalidMessage("capturedAt must be an ISO-8601 timestamp") from exc
    if "T" not in capture["capturedAt"] or captured_at.tzinfo is None:
        raise InvalidMessage("capturedAt must include a time and timezone")
    return capture


def make_storage_client():
    endpoint = os.getenv("S3_ENDPOINT_URL") or os.getenv("AWS_ENDPOINT_URL")
    client_config = Config(
        connect_timeout=10,
        read_timeout=60,
        retries={"max_attempts": 3},
        **({"s3": {"addressing_style": "path"}} if endpoint else {}),
    )
    options: dict[str, Any] = {
        "region_name": os.getenv("AWS_DEFAULT_REGION", "eu-central-1"),
        "config": client_config,
    }
    if endpoint:
        options["endpoint_url"] = endpoint
    if os.getenv("AWS_ACCESS_KEY_ID"):
        options["aws_access_key_id"] = os.environ["AWS_ACCESS_KEY_ID"]
    if os.getenv("AWS_SECRET_ACCESS_KEY"):
        options["aws_secret_access_key"] = os.environ["AWS_SECRET_ACCESS_KEY"]
    return boto3.client("s3", **options)


def model_version() -> str:
    try:
        package_version = version("speciesnet")
    except PackageNotFoundError:
        package_version = "unknown"
    return f"speciesnet-{package_version}:{MODEL_NAME}"


def classification_from_prediction(
    prediction: dict[str, Any],
) -> tuple[str, str | None, float | None]:
    detections = prediction.get("detections") or []
    processed = next(
        (
            detection["processed_classification"]
            for detection in detections
            if isinstance(detection.get("processed_classification"), dict)
        ),
        None,
    )
    if processed is None:
        return "NO_ANIMAL", None, None

    raw_label = str(processed.get("class", "unknown")).strip()
    label = raw_label.rsplit(";", maxsplit=1)[-1].strip()
    score_value = processed.get("score")
    confidence = float(score_value) if isinstance(score_value, (int, float)) else None
    normalized_label = label.casefold().replace(" ", "_")
    source = str(processed.get("source", "")).casefold()

    if normalized_label in {"blank", "human", "vehicle"}:
        return "NO_ANIMAL", None, None
    if normalized_label in {"unknown", "animal"}:
        return "UNKNOWN", None, None
    if "rollup" in source and not source.endswith("rollup_to_species"):
        return "UNKNOWN", None, None
    if source in {"classifier", "classifier+rollup_to_species"}:
        if not label or confidence is None or not (0.0 <= confidence <= 1.0):
            return "UNKNOWN", None, None
        return "IDENTIFIED", label, confidence
    return "UNKNOWN", None, None


def classify_capture(
    capture: dict[str, str], storage, model: SpeciesNet
) -> dict[str, Any]:
    bucket = os.getenv("S3_BUCKET", "captures")
    suffix = Path(urlparse(capture["imageKey"]).path).suffix.lower()
    if suffix not in {".jpg", ".jpeg", ".png", ".webp", ".bmp"}:
        suffix = ".jpg"

    with tempfile.NamedTemporaryFile(prefix="capture-", suffix=suffix) as image_file:
        storage.download_fileobj(bucket, capture["imageKey"], image_file)
        image_file.flush()
        predictions = model.predict(
            instances_dict={
                "instances": [
                    {"filepath": image_file.name, "country": MODEL_COUNTRY}
                ]
            },
            run_mode="single_thread",
            progress_bars=False,
        )

    prediction_list = predictions.get("predictions")
    if not isinstance(prediction_list, list):
        raise RuntimeError("SpeciesNet returned an invalid predictions response")
    prediction = next(
        (
            item
            for item in prediction_list
            if isinstance(item, dict) and item.get("filepath") == image_file.name
        ),
        None,
    )
    if prediction is None and len(prediction_list) == 1:
        prediction = prediction_list[0]
    if not isinstance(prediction, dict):
        raise RuntimeError("SpeciesNet did not return a result for the input image")
    if prediction.get("failures"):
        raise RuntimeError(f"SpeciesNet inference failed: {prediction['failures']}")
    status, label, confidence = classification_from_prediction(prediction)
    return {
        **capture,
        "classificationStatus": status,
        "speciesLabel": label,
        "confidence": confidence,
        "imageKey": capture["imageKey"],
        "modelVersion": model_version(),
        "classifiedAt": (
            datetime.now(timezone.utc)
            .isoformat(timespec="milliseconds")
            .replace("+00:00", "Z")
        ),
    }


def on_capture(model: SpeciesNet, storage):
    def handle_message(channel, method, properties, body: bytes) -> None:
        try:
            capture = parse_capture(body)
        except InvalidMessage as exc:
            LOG.error("Rejecting malformed capture message: %s", exc)
            channel.basic_reject(delivery_tag=method.delivery_tag, requeue=False)
            return

        try:
            result = classify_capture(capture, storage, model)
            published = channel.basic_publish(
                exchange=EXCHANGE,
                routing_key=ROUTING_KEY,
                body=json.dumps(result, separators=(",", ":")).encode("utf-8"),
                properties=pika.BasicProperties(
                    content_type="application/json",
                    delivery_mode=pika.DeliveryMode.Persistent,
                    message_id=capture["eventId"],
                    correlation_id=properties.correlation_id,
                ),
                mandatory=True,
            )
            if published is False:
                raise RuntimeError("RabbitMQ did not confirm the classified result")
            channel.basic_ack(delivery_tag=method.delivery_tag)
            LOG.info(
                "Classified capture %s as %s",
                capture["eventId"],
                result["classificationStatus"],
            )
        except (BotoCoreError, ClientError, pika.exceptions.AMQPError, OSError, RuntimeError) as exc:
            LOG.exception(
                "Capture %s failed; returning it for retry: %s",
                capture["eventId"],
                exc,
            )
            channel.basic_nack(delivery_tag=method.delivery_tag, requeue=True)
        except Exception as exc:  # noqa: BLE001 - unexpected model errors should be retried and dead-lettered
            LOG.exception("Unexpected error processing capture %s: %s", capture["eventId"], exc)
            channel.basic_nack(delivery_tag=method.delivery_tag, requeue=True)

    return handle_message


def run_worker(model: SpeciesNet, storage) -> None:
    rabbit_url = os.getenv("RABBITMQ_URL", "amqp://guest:guest@localhost:5672/%2F")
    while not _shutdown:
        connection = None
        try:
            parameters = pika.URLParameters(rabbit_url)
            parameters.heartbeat = 600
            parameters.blocked_connection_timeout = 300
            connection = pika.BlockingConnection(parameters)
            channel = connection.channel()
            channel.confirm_delivery()
            channel.basic_qos(prefetch_count=PREFETCH_COUNT)
            channel.basic_consume(
                queue=QUEUE,
                on_message_callback=on_capture(model, storage),
                auto_ack=False,
            )
            LOG.info("Waiting for captures on %s (prefetch=%s)", QUEUE, PREFETCH_COUNT)
            while not _shutdown and connection.is_open:
                connection.process_data_events(time_limit=1)
        except pika.exceptions.AMQPError:
            if not _shutdown:
                LOG.exception(
                    "RabbitMQ connection failed; retrying in %s seconds",
                    RECONNECT_DELAY,
                )
                time.sleep(RECONNECT_DELAY)
        finally:
            if connection is not None and connection.is_open:
                connection.close()


def main() -> None:
    logging.basicConfig(
        level=os.getenv("LOG_LEVEL", "INFO").upper(),
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    signal.signal(signal.SIGTERM, _handle_shutdown)
    signal.signal(signal.SIGINT, _handle_shutdown)
    cache_dir = Path(os.getenv("KAGGLEHUB_CACHE", "/models/kaggle"))
    cache_dir.mkdir(parents=True, exist_ok=True)
    os.environ.setdefault("KAGGLEHUB_CACHE", str(cache_dir))

    LOG.info("Loading %s (country=%s)", MODEL_NAME, MODEL_COUNTRY)
    model = SpeciesNet(MODEL_NAME, geofence=True, multiprocessing=False)
    storage = make_storage_client()
    LOG.info("SpeciesNet worker ready")
    run_worker(model, storage)


if __name__ == "__main__":
    main()
