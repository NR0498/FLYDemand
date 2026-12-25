"""Vercel serverless entrypoint for the FLYDemand FastAPI backend."""
from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if os.environ.get("VERCEL"):
    os.environ.setdefault("HOME", "/tmp")
os.environ.setdefault("FLY_DATA_DIR", str(ROOT / "data"))

BACKEND_DIR = str(ROOT / "backend")
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

from flydemand.api.main import app  # noqa: E402, F401
