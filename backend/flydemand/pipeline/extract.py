"""EXTRACT: download real, freely available reference datasets (cached on disk).

Sources
-------
* OurAirports (public domain)         - airports & countries, updated nightly
* OpenFlights (ODbL)                  - global route network & airline registry
* World Bank Open Data API (CC BY 4.0) - aviation, tourism and economic indicators
"""
from __future__ import annotations

import json
import logging
import time
from pathlib import Path

import requests

from ..config import settings

log = logging.getLogger(__name__)

FILE_SOURCES: dict[str, str] = {
    "airports.csv": "https://davidmegginson.github.io/ourairports-data/airports.csv",
    "countries.csv": "https://davidmegginson.github.io/ourairports-data/countries.csv",
    "routes.dat": "https://raw.githubusercontent.com/jpatokal/openflights/master/data/routes.dat",
    "airlines.dat": "https://raw.githubusercontent.com/jpatokal/openflights/master/data/airlines.dat",
}

WORLD_BANK_INDICATORS: dict[str, str] = {
    "IS.AIR.PSGR": "air_passengers",
    "IS.AIR.DPRT": "air_departures",
    "ST.INT.ARVL": "tourism_arrivals",
    "ST.INT.RCPT.CD": "tourism_receipts_usd",
    "NY.GDP.PCAP.CD": "gdp_per_capita_usd",
    "SP.POP.TOTL": "population",
}
WB_YEARS = "2000:2025"
WB_BASE = "https://api.worldbank.org/v2"

_session = requests.Session()
_session.headers["User-Agent"] = "FLYDemand-analytics/2.0"


def _is_fresh(path: Path) -> bool:
    if not path.exists() or path.stat().st_size == 0:
        return False
    age_days = (time.time() - path.stat().st_mtime) / 86400
    return age_days < settings.raw_max_age_days


def _get(url: str, params: dict | None = None, retries: int = 3) -> requests.Response:
    last: Exception | None = None
    for attempt in range(retries):
        try:
            r = _session.get(url, params=params, timeout=60)
            r.raise_for_status()
            return r
        except requests.RequestException as e:  # network hiccups / 5xx
            last = e
            wait = 2 ** attempt
            log.warning("GET %s failed (%s), retrying in %ss", url, e, wait)
            time.sleep(wait)
    raise RuntimeError(f"Failed to download {url}: {last}")


def download_files(force: bool = False) -> dict[str, Path]:
    settings.raw_dir.mkdir(parents=True, exist_ok=True)
    out: dict[str, Path] = {}
    for name, url in FILE_SOURCES.items():
        path = settings.raw_dir / name
        if force or not _is_fresh(path):
            log.info("Downloading %s", url)
            tmp = path.with_suffix(path.suffix + ".part")
            tmp.write_bytes(_get(url).content)
            tmp.replace(path)
        out[name] = path
    return out


def _wb_paged(url: str, params: dict) -> list[dict]:
    rows: list[dict] = []
    page, pages = 1, 1
    while page <= pages:
        payload = _get(url, {**params, "format": "json", "per_page": 20000, "page": page}).json()
        if not isinstance(payload, list) or len(payload) < 2 or payload[1] is None:
            break
        pages = int(payload[0].get("pages", 1))
        rows.extend(payload[1])
        page += 1
    return rows


def download_world_bank(force: bool = False) -> dict[str, Path]:
    settings.raw_dir.mkdir(parents=True, exist_ok=True)
    out: dict[str, Path] = {}

    meta_path = settings.raw_dir / "wb_countries.json"
    if force or not _is_fresh(meta_path):
        log.info("Downloading World Bank country metadata")
        meta_path.write_text(json.dumps(_wb_paged(f"{WB_BASE}/country", {})))
    out["wb_countries"] = meta_path

    for code, name in WORLD_BANK_INDICATORS.items():
        path = settings.raw_dir / f"wb_{name}.json"
        if force or not _is_fresh(path):
            log.info("Downloading World Bank indicator %s (%s)", code, name)
            rows = _wb_paged(f"{WB_BASE}/country/all/indicator/{code}", {"date": WB_YEARS})
            path.write_text(json.dumps(rows))
        out[name] = path
    return out


def extract_all(force: bool = False) -> dict[str, Path]:
    return {**download_files(force), **download_world_bank(force)}
