"""DuckDB analytical warehouse helpers.

Versioning: every build writes `warehouse-<timestamp>.duckdb` and then atomically flips the
small `CURRENT` pointer file. Readers keep one cached, sandboxed read-only connection and
reopen it when the pointer changes - so there is no per-request connect cost, and a
rebuild in another process never fights over a file lock (important on Windows).
"""
from __future__ import annotations

import json
import logging
import os
import threading
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

import duckdb
import numpy as np
import pandas as pd

from .config import settings

log = logging.getLogger(__name__)


@contextmanager
def connect(read_only: bool = False, path: Path | None = None) -> Iterator[duckdb.DuckDBPyConnection]:
    """Short-lived connection (used by the pipeline for writing)."""
    path = path or settings.warehouse_path
    path.parent.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect(str(path), read_only=read_only)
    try:
        yield con
    finally:
        con.close()


# --------------------------------------------------------------------------- versioned builds
def new_build_path() -> Path:
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%f")
    return settings.data_dir / f"warehouse-{stamp}.duckdb"


def publish(build: Path, keep: int = 2) -> None:
    """Point CURRENT at `build`, then best-effort delete older versions."""
    ptr = settings.warehouse_pointer
    tmp = ptr.with_suffix(".tmp")
    tmp.write_text(build.name)
    os.replace(tmp, ptr)
    log.info("Published warehouse %s", build.name)
    versions = sorted(settings.data_dir.glob("warehouse-*.duckdb"), key=lambda p: p.stat().st_mtime, reverse=True)
    for old in versions[keep:]:
        try:
            old.unlink()
            Path(str(old) + ".wal").unlink(missing_ok=True)
        except OSError:
            pass  # still open in a reader; cleaned up next time


# --------------------------------------------------------------------------- cached reader
_reader_lock = threading.Lock()
_reader: dict[str, Any] = {"path": None, "con": None}


def _reader_connection() -> duckdb.DuckDBPyConnection:
    path = settings.warehouse_path
    with _reader_lock:
        if _reader["con"] is None or _reader["path"] != path:
            if _reader["con"] is not None:
                try:
                    _reader["con"].close()
                except Exception:  # noqa: BLE001
                    pass
            if not path.exists():
                raise FileNotFoundError(f"Warehouse not built: {path}. Run the pipeline.")
            # Sandboxed: SQL cannot read local files or reach the network, and the
            # configuration cannot be changed afterwards (protects the chatbot SQL tool).
            con = duckdb.connect(str(path), read_only=True, config={"enable_external_access": False})
            con.execute("SET lock_configuration = true")
            _reader.update(path=path, con=con)
        return _reader["con"]


def close_reader() -> None:
    with _reader_lock:
        if _reader["con"] is not None:
            _reader["con"].close()
        _reader.update(path=None, con=None)


def query_df(sql: str, params: list[Any] | None = None) -> pd.DataFrame:
    cur = _reader_connection().cursor()  # cursors are safe to use one-per-thread
    try:
        return cur.execute(sql, params or []).df()
    finally:
        cur.close()


# --------------------------------------------------------------------------- utils
def write_table(con: duckdb.DuckDBPyConnection, name: str, df: pd.DataFrame) -> None:
    con.register("_df", df)
    con.execute(f'CREATE OR REPLACE TABLE "{name}" AS SELECT * FROM _df')
    con.unregister("_df")


def table_exists(con: duckdb.DuckDBPyConnection, name: str) -> bool:
    return bool(con.execute(
        "SELECT count(*) FROM information_schema.tables WHERE table_name = ?", [name]
    ).fetchone()[0])


def to_records(df: pd.DataFrame) -> list[dict[str, Any]]:
    """JSON-safe records (NaN -> None, numpy/timestamps -> python)."""
    return json.loads(df.to_json(orient="records", date_format="iso", default_handler=str))


def jsonable(obj: Any) -> Any:
    """Recursively convert numpy / pandas types into JSON-safe python values."""
    if isinstance(obj, dict):
        return {str(k): jsonable(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [jsonable(v) for v in obj]
    if isinstance(obj, pd.DataFrame):
        return to_records(obj)
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating, float)):
        return None if not np.isfinite(obj) else float(obj)
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    if isinstance(obj, (pd.Timestamp,)):
        return obj.isoformat()
    return obj
