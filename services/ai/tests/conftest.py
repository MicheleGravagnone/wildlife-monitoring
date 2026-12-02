"""Pytest setup for lightweight unit tests without requiring GPU/SpeciesNet installs."""

from __future__ import annotations

import sys
import types
from pathlib import Path

AI_DIR = Path(__file__).resolve().parents[1]
if str(AI_DIR) not in sys.path:
    sys.path.insert(0, str(AI_DIR))

if "speciesnet" not in sys.modules:
    try:
        import speciesnet  # noqa: F401
    except ImportError:
        stub = types.ModuleType("speciesnet")
        stub.DEFAULT_MODEL = "kaggle:google/speciesnet/pyTorch/v4.0.3a/1"
        stub.SpeciesNet = object
        sys.modules["speciesnet"] = stub
