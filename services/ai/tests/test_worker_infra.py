"""Unit tests for the worker's infrastructure helpers (storage, versioning, loop, startup)."""

from __future__ import annotations

import signal
from importlib.metadata import PackageNotFoundError
from unittest.mock import MagicMock

import pika
import pytest

import worker

ENV_KEYS = [
    "S3_ENDPOINT_URL",
    "AWS_ENDPOINT_URL",
    "AWS_DEFAULT_REGION",
    "AWS_ACCESS_KEY_ID",
    "AWS_SECRET_ACCESS_KEY",
]


@pytest.fixture(autouse=True)
def clean_env(monkeypatch: pytest.MonkeyPatch) -> None:
    for key in ENV_KEYS:
        monkeypatch.delenv(key, raising=False)


@pytest.fixture
def boto_client(monkeypatch: pytest.MonkeyPatch) -> MagicMock:
    mock = MagicMock()
    monkeypatch.setattr(worker.boto3, "client", mock)
    return mock


@pytest.fixture(autouse=True)
def reset_shutdown(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(worker, "_shutdown", False)


class TestMakeStorageClient:
    def test_defaults_without_endpoint_or_credentials(self, boto_client: MagicMock) -> None:
        worker.make_storage_client()

        args, kwargs = boto_client.call_args
        assert args == ("s3",)
        assert kwargs["region_name"] == "eu-central-1"
        assert "endpoint_url" not in kwargs
        assert "aws_access_key_id" not in kwargs
        assert "aws_secret_access_key" not in kwargs
        assert kwargs["config"].s3 is None

    def test_custom_endpoint_uses_path_addressing(
        self, boto_client: MagicMock, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("S3_ENDPOINT_URL", "http://minio:9000")

        worker.make_storage_client()

        kwargs = boto_client.call_args.kwargs
        assert kwargs["endpoint_url"] == "http://minio:9000"
        assert kwargs["config"].s3 == {"addressing_style": "path"}

    def test_falls_back_to_aws_endpoint_url(
        self, boto_client: MagicMock, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("AWS_ENDPOINT_URL", "http://localstack:4566")

        worker.make_storage_client()

        assert boto_client.call_args.kwargs["endpoint_url"] == "http://localstack:4566"

    def test_s3_endpoint_takes_precedence_over_aws_endpoint(
        self, boto_client: MagicMock, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("S3_ENDPOINT_URL", "http://minio:9000")
        monkeypatch.setenv("AWS_ENDPOINT_URL", "http://other:1")

        worker.make_storage_client()

        assert boto_client.call_args.kwargs["endpoint_url"] == "http://minio:9000"

    def test_passes_region_and_credentials_from_env(
        self, boto_client: MagicMock, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("AWS_DEFAULT_REGION", "us-east-1")
        monkeypatch.setenv("AWS_ACCESS_KEY_ID", "key")
        monkeypatch.setenv("AWS_SECRET_ACCESS_KEY", "secret")

        worker.make_storage_client()

        kwargs = boto_client.call_args.kwargs
        assert kwargs["region_name"] == "us-east-1"
        assert kwargs["aws_access_key_id"] == "key"
        assert kwargs["aws_secret_access_key"] == "secret"

    def test_returns_the_boto_client(self, boto_client: MagicMock) -> None:
        assert worker.make_storage_client() is boto_client.return_value


class TestModelVersion:
    def test_includes_package_version_and_model_name(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(worker, "version", lambda _name: "5.0.2")
        monkeypatch.setattr(worker, "MODEL_NAME", "kaggle:model/1")

        assert worker.model_version() == "speciesnet-5.0.2:kaggle:model/1"

    def test_falls_back_to_unknown_when_package_missing(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        def missing(_name: str) -> str:
            raise PackageNotFoundError

        monkeypatch.setattr(worker, "version", missing)
        monkeypatch.setattr(worker, "MODEL_NAME", "m")

        assert worker.model_version() == "speciesnet-unknown:m"


class TestHandleShutdown:
    def test_sets_shutdown_flag(self) -> None:
        assert worker._shutdown is False

        worker._handle_shutdown(signal.SIGTERM, None)

        assert worker._shutdown is True


class TestRunWorker:
    @pytest.fixture
    def pika_mocks(self, monkeypatch: pytest.MonkeyPatch) -> MagicMock:
        mocks = MagicMock()
        mocks.AMQPError = pika.exceptions.AMQPError
        monkeypatch.setattr(worker.pika, "URLParameters", mocks.URLParameters)
        monkeypatch.setattr(worker.pika, "BlockingConnection", mocks.BlockingConnection)
        return mocks

    def test_declares_consumer_and_closes_connection_on_shutdown(
        self, pika_mocks: MagicMock, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        connection = pika_mocks.BlockingConnection.return_value
        connection.is_open = True
        channel = connection.channel.return_value

        def stop(**_kwargs: object) -> None:
            monkeypatch.setattr(worker, "_shutdown", True)

        connection.process_data_events.side_effect = stop
        monkeypatch.setenv("RABBITMQ_URL", "amqp://u:p@host:5672/%2F")
        model, storage = MagicMock(), MagicMock()

        worker.run_worker(model, storage)

        pika_mocks.URLParameters.assert_called_once_with("amqp://u:p@host:5672/%2F")
        params = pika_mocks.URLParameters.return_value
        assert params.heartbeat == 600
        assert params.blocked_connection_timeout == 300
        channel.confirm_delivery.assert_called_once()
        channel.basic_qos.assert_called_once_with(prefetch_count=worker.PREFETCH_COUNT)
        consume = channel.basic_consume.call_args.kwargs
        assert consume["queue"] == worker.QUEUE
        assert consume["auto_ack"] is False
        assert callable(consume["on_message_callback"])
        connection.close.assert_called_once()

    def test_reconnects_after_amqp_error(
        self, pika_mocks: MagicMock, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        good = MagicMock()
        good.is_open = True

        def stop(**_kwargs: object) -> None:
            monkeypatch.setattr(worker, "_shutdown", True)

        good.process_data_events.side_effect = stop
        pika_mocks.BlockingConnection.side_effect = [
            pika.exceptions.AMQPConnectionError("down"),
            good,
        ]
        sleep = MagicMock()
        monkeypatch.setattr(worker.time, "sleep", sleep)
        monkeypatch.setattr(worker, "RECONNECT_DELAY", 3)

        worker.run_worker(MagicMock(), MagicMock())

        assert pika_mocks.BlockingConnection.call_count == 2
        sleep.assert_called_once_with(3)

    def test_does_not_sleep_when_error_occurs_during_shutdown(
        self, pika_mocks: MagicMock, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        def fail(*_args: object, **_kwargs: object) -> None:
            monkeypatch.setattr(worker, "_shutdown", True)
            raise pika.exceptions.AMQPConnectionError("down")

        pika_mocks.BlockingConnection.side_effect = fail
        sleep = MagicMock()
        monkeypatch.setattr(worker.time, "sleep", sleep)

        worker.run_worker(MagicMock(), MagicMock())

        sleep.assert_not_called()

    def test_returns_immediately_if_already_shut_down(
        self, pika_mocks: MagicMock, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setattr(worker, "_shutdown", True)

        worker.run_worker(MagicMock(), MagicMock())

        pika_mocks.BlockingConnection.assert_not_called()


class TestMain:
    @pytest.fixture
    def main_mocks(
        self, monkeypatch: pytest.MonkeyPatch, tmp_path
    ) -> MagicMock:
        mocks = MagicMock()
        monkeypatch.setattr(worker, "SpeciesNet", mocks.SpeciesNet)
        monkeypatch.setattr(worker, "make_storage_client", mocks.make_storage_client)
        monkeypatch.setattr(worker, "run_worker", mocks.run_worker)
        monkeypatch.setattr(worker.signal, "signal", mocks.signal)
        monkeypatch.setattr(worker.logging, "basicConfig", mocks.basicConfig)
        monkeypatch.setenv("KAGGLEHUB_CACHE", str(tmp_path / "cache"))
        return mocks

    def test_wires_model_storage_and_runs_worker(self, main_mocks: MagicMock) -> None:
        worker.main()

        main_mocks.SpeciesNet.assert_called_once_with(
            worker.MODEL_NAME, geofence=True, multiprocessing=False
        )
        main_mocks.run_worker.assert_called_once_with(
            main_mocks.SpeciesNet.return_value,
            main_mocks.make_storage_client.return_value,
        )

    def test_registers_signal_handlers(self, main_mocks: MagicMock) -> None:
        worker.main()

        main_mocks.signal.assert_any_call(signal.SIGTERM, worker._handle_shutdown)
        main_mocks.signal.assert_any_call(signal.SIGINT, worker._handle_shutdown)

    def test_creates_model_cache_directory(
        self, main_mocks: MagicMock, tmp_path
    ) -> None:
        worker.main()

        assert (tmp_path / "cache").is_dir()

    def test_configures_logging_from_env(
        self, main_mocks: MagicMock, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        monkeypatch.setenv("LOG_LEVEL", "debug")

        worker.main()

        assert main_mocks.basicConfig.call_args.kwargs["level"] == "DEBUG"
