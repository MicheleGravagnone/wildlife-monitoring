"""Unit tests for the SpeciesNet RabbitMQ worker."""

from __future__ import annotations

import json
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pika
import pytest

import worker


VALID_CAPTURE = {
    "eventId": "11111111-1111-4111-8111-111111111111",
    "deploymentId": "22222222-2222-4222-8222-222222222222",
    "capturedAt": "2026-11-01T08:00:00.000Z",
    "imageKey": "smoke-tests/fox.webp",
}


class TestParseCapture:
    def test_accepts_valid_payload_and_trims_fields(self) -> None:
        raw = json.dumps(
            {
                "eventId": f"  {VALID_CAPTURE['eventId']}  ",
                "deploymentId": VALID_CAPTURE["deploymentId"],
                "capturedAt": "2026-11-01T08:00:00+01:00",
                "imageKey": "  smoke-tests/fox.webp ",
            }
        ).encode("utf-8")

        parsed = worker.parse_capture(raw)

        assert parsed == {
            "eventId": VALID_CAPTURE["eventId"],
            "deploymentId": VALID_CAPTURE["deploymentId"],
            "capturedAt": "2026-11-01T08:00:00+01:00",
            "imageKey": "smoke-tests/fox.webp",
        }

    @pytest.mark.parametrize(
        "body",
        [
            b"\xff\xfe",
            b"not json",
            b"[]",
            b"null",
        ],
    )
    def test_rejects_malformed_json_or_non_object(self, body: bytes) -> None:
        with pytest.raises(worker.InvalidMessage):
            worker.parse_capture(body)

    @pytest.mark.parametrize(
        "changes",
        [
            {"eventId": ""},
            {"eventId": "   "},
            {"eventId": None},
            {"deploymentId": 123},
            {"imageKey": ""},
            {"capturedAt": "not-a-date"},
            {"capturedAt": "2026-11-01"},
            {"capturedAt": "2026-11-01T08:00:00"},
        ],
    )
    def test_rejects_invalid_fields(self, changes: dict[str, object]) -> None:
        payload = {**VALID_CAPTURE, **changes}
        with pytest.raises(worker.InvalidMessage):
            worker.parse_capture(json.dumps(payload).encode("utf-8"))

    @pytest.mark.parametrize("missing_key", ["eventId", "deploymentId", "capturedAt", "imageKey"])
    def test_rejects_missing_required_key(self, missing_key: str) -> None:
        payload = {k: v for k, v in VALID_CAPTURE.items() if k != missing_key}
        with pytest.raises(worker.InvalidMessage):
            worker.parse_capture(json.dumps(payload).encode("utf-8"))


class TestClassificationFromPrediction:
    def test_empty_detections_returns_no_animal(self) -> None:
        assert worker.classification_from_prediction({"detections": []}) == (
            "NO_ANIMAL",
            None,
            None,
        )

    @pytest.mark.parametrize(
        "raw_class",
        [
            "f1856211-cfb7-4a5b-9158-c0f72fd09ee6;;;;;;blank",
            "990ae9dd-7a59-4344-afcb-1b7b21368000;mammalia;primates;hominidae;homo;sapiens;human",
            "e2895ed5-780b-48f6-8a11-9e27cb594511;;;;;;vehicle",
        ],
    )
    def test_blank_human_vehicle_return_no_animal_with_null_confidence(
        self, raw_class: str
    ) -> None:
        prediction = {
            "detections": [
                {
                    "processed_classification": {
                        "class": raw_class,
                        "score": 0.98,
                        "source": "classifier",
                    }
                }
            ]
        }
        assert worker.classification_from_prediction(prediction) == (
            "NO_ANIMAL",
            None,
            None,
        )

    @pytest.mark.parametrize(
        ("raw_class", "source"),
        [
            ("uuid;;;;;;unknown", "classifier"),
            ("uuid;;;;;;animal", "classifier"),
            ("uuid;mammalia;carnivora;canidae;;;canidae family", "classifier+rollup_to_family"),
            ("uuid;mammalia;carnivora;canidae;vulpes;vulpes;red fox", "unknown_source"),
        ],
    )
    def test_unknown_and_non_species_rollup_return_null_confidence(
        self, raw_class: str, source: str
    ) -> None:
        prediction = {
            "detections": [
                {
                    "processed_classification": {
                        "class": raw_class,
                        "score": 0.72,
                        "source": source,
                    }
                }
            ]
        }
        assert worker.classification_from_prediction(prediction) == (
            "UNKNOWN",
            None,
            None,
        )

    @pytest.mark.parametrize("source", ["classifier", "classifier+rollup_to_species"])
    def test_identified_species_returns_label_and_confidence(self, source: str) -> None:
        prediction = {
            "detections": [
                {
                    "processed_classification": {
                        "class": "uuid;mammalia;carnivora;canidae;vulpes;vulpes;red fox",
                        "score": 0.94,
                        "source": source,
                    }
                }
            ]
        }
        assert worker.classification_from_prediction(prediction) == (
            "IDENTIFIED",
            "red fox",
            0.94,
        )

    @pytest.mark.parametrize(
        ("raw_class", "score"),
        [
            ("uuid;;;;;;", 0.91),
            ("uuid;mammalia;...;red fox", None),
            ("uuid;mammalia;...;red fox", 1.5),
            ("uuid;mammalia;...;red fox", -0.1),
        ],
    )
    def test_identified_with_invalid_label_or_score_falls_back_to_unknown(
        self, raw_class: str, score: float | None
    ) -> None:
        prediction = {
            "detections": [
                {
                    "processed_classification": {
                        "class": raw_class,
                        "score": score,
                        "source": "classifier",
                    }
                }
            ]
        }
        assert worker.classification_from_prediction(prediction) == (
            "UNKNOWN",
            None,
            None,
        )


class TestClassifyCapture:
    def test_downloads_image_runs_model_and_builds_contract_payload(self) -> None:
        storage = MagicMock()
        model = MagicMock()

        def fake_predict(*, instances_dict, run_mode, progress_bars):
            filepath = instances_dict["instances"][0]["filepath"]
            assert run_mode == "single_thread"
            assert progress_bars is False
            return {
                "predictions": [
                    {
                        "filepath": filepath,
                        "detections": [
                            {
                                "processed_classification": {
                                    "class": "uuid;mammalia;carnivora;canidae;vulpes;vulpes;red fox",
                                    "score": 0.93,
                                    "source": "classifier",
                                }
                            }
                        ],
                    }
                ]
            }

        model.predict.side_effect = fake_predict

        result = worker.classify_capture(VALID_CAPTURE, storage, model)

        storage.bucket.assert_called_once_with("captures")
        storage.bucket.return_value.blob.assert_called_once_with(VALID_CAPTURE["imageKey"])
        blob = storage.bucket.return_value.blob.return_value
        blob.download_to_file.assert_called_once()
        assert result["eventId"] == VALID_CAPTURE["eventId"]
        assert result["deploymentId"] == VALID_CAPTURE["deploymentId"]
        assert result["capturedAt"] == VALID_CAPTURE["capturedAt"]
        assert result["imageKey"] == VALID_CAPTURE["imageKey"]
        assert result["classificationStatus"] == "IDENTIFIED"
        assert result["speciesLabel"] == "red fox"
        assert result["confidence"] == 0.93
        assert result["modelVersion"].startswith("speciesnet-")
        assert result["classifiedAt"].endswith("Z")

    def test_raises_on_model_failures(self) -> None:
        storage = MagicMock()
        model = MagicMock()
        model.predict.return_value = {
            "predictions": [{"failures": ["IMAGE_LOAD_ERROR"]}]
        }

        with pytest.raises(RuntimeError, match="SpeciesNet inference failed"):
            worker.classify_capture(VALID_CAPTURE, storage, model)


class TestOnCapture:
    def test_rejects_malformed_message_without_requeue(self) -> None:
        model = MagicMock()
        storage = MagicMock()
        channel = MagicMock()
        method = SimpleNamespace(delivery_tag=42)
        properties = SimpleNamespace(correlation_id="corr-1")

        handler = worker.on_capture(model, storage)
        handler(channel, method, properties, b"{bad json")

        channel.basic_reject.assert_called_once_with(delivery_tag=42, requeue=False)
        model.predict.assert_not_called()

    def test_publishes_classified_result_and_acks(self) -> None:
        storage = MagicMock()
        model = MagicMock()
        model.predict.return_value = {"predictions": [{"detections": []}]}
        channel = MagicMock()
        channel.basic_publish.return_value = None
        method = SimpleNamespace(delivery_tag=7)
        properties = SimpleNamespace(correlation_id="corr-7")

        handler = worker.on_capture(model, storage)
        handler(channel, method, properties, json.dumps(VALID_CAPTURE).encode("utf-8"))

        channel.basic_publish.assert_called_once()
        publish_kwargs = channel.basic_publish.call_args.kwargs
        assert publish_kwargs["exchange"] == "wildlife"
        assert publish_kwargs["routing_key"] == "detection.classified"
        assert publish_kwargs["mandatory"] is True
        assert publish_kwargs["properties"].delivery_mode == pika.DeliveryMode.Persistent
        assert publish_kwargs["properties"].message_id == VALID_CAPTURE["eventId"]
        assert publish_kwargs["properties"].correlation_id == "corr-7"

        published_body = json.loads(publish_kwargs["body"].decode("utf-8"))
        assert published_body["classificationStatus"] == "NO_ANIMAL"
        assert published_body["speciesLabel"] is None
        assert published_body["confidence"] is None

        channel.basic_ack.assert_called_once_with(delivery_tag=7)
        channel.basic_nack.assert_not_called()

    def test_rejects_with_requeue_after_a_pause_on_failure(self) -> None:
        storage = MagicMock()
        storage.bucket.return_value.blob.return_value.download_to_file.side_effect = OSError("temporary network glitch")
        model = MagicMock()
        channel = MagicMock()
        method = SimpleNamespace(delivery_tag=9)
        properties = SimpleNamespace(correlation_id=None)

        handler = worker.on_capture(model, storage)
        with patch.object(worker.time, "sleep") as sleep:
            handler(channel, method, properties, json.dumps(VALID_CAPTURE).encode("utf-8"))

        channel.basic_reject.assert_called_once_with(delivery_tag=9, requeue=True)
        sleep.assert_called_once_with(worker.REQUEUE_DELAY)
        channel.basic_ack.assert_not_called()
