"""Live global air traffic from the OpenSky Network (https://opensky-network.org).

OpenSky's credit budget is tight (anonymous ~100 global snapshots/day, free account
~1000/day), so one shared snapshot is cached in memory + on disk and refreshed at most
every `settings.opensky_refresh_s`. Clients dead-reckon positions between snapshots
using each aircraft's velocity and heading, so planes keep moving smoothly.
"""
from __future__ import annotations

import json
import logging
import threading
import time
from typing import Any

import requests
from fastapi import APIRouter, Query

from ..config import settings
from ..warehouse import query_df

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/live", tags=["live"])

STATES_URL = "https://opensky-network.org/api/states/all"
TOKEN_URL = "https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token"

_lock = threading.Lock()
_state: dict[str, Any] = {"snapshot": None, "fetched_at": 0.0, "backoff_until": 0.0, "error": None,
                          "token": None, "token_exp": 0.0, "remaining": None}


def _cache_file():
    p = settings.data_dir / "live"
    p.mkdir(parents=True, exist_ok=True)
    return p / "opensky_latest.json"


def _auth_header() -> dict:
    if not (settings.opensky_client_id and settings.opensky_client_secret):
        return {}
    if _state["token"] and time.time() < _state["token_exp"] - 60:
        return {"Authorization": f"Bearer {_state['token']}"}
    r = requests.post(TOKEN_URL, timeout=15, data={
        "grant_type": "client_credentials", "client_id": settings.opensky_client_id,
        "client_secret": settings.opensky_client_secret})
    r.raise_for_status()
    tok = r.json()
    _state["token"], _state["token_exp"] = tok["access_token"], time.time() + tok.get("expires_in", 1800)
    return {"Authorization": f"Bearer {_state['token']}"}


_airline_by_icao: dict[str, str] | None = None


def _airlines() -> dict[str, str]:
    global _airline_by_icao
    if _airline_by_icao is None:
        try:
            df = query_df("""SELECT icao, any_value(name) AS name FROM dim_airline
                             WHERE icao IS NOT NULL AND length(icao) = 3 GROUP BY icao""")
            _airline_by_icao = dict(zip(df["icao"], df["name"]))
        except Exception:  # noqa: BLE001 - warehouse not built yet
            return {}
    return _airline_by_icao


def _compact(raw: dict) -> dict:
    """OpenSky state vectors -> compact rows (keeps payload ~5x smaller)."""
    airlines = _airlines()
    rows = []
    for s in raw.get("states") or []:
        lon, lat = s[5], s[6]
        if lon is None or lat is None:
            continue
        callsign = (s[1] or "").strip()
        rows.append([
            s[0], callsign, s[2], round(lon, 4), round(lat, 4),
            round(s[7] or s[13] or 0),          # barometric (or geometric) altitude, m
            round(s[9] or 0, 1),                # ground speed, m/s
            round(s[10] or 0),                  # true track, degrees
            round(s[11] or 0, 1),               # vertical rate, m/s
            bool(s[8]),                         # on ground
            airlines.get(callsign[:3]) if len(callsign) >= 4 and callsign[:3].isalpha() else None,
            s[3] or raw.get("time"),            # last position time (epoch s)
        ])
    return {"time": raw.get("time"), "aircraft": rows}


def _fetch() -> None:
    headers = {"User-Agent": "FLYDemand/2.0", **_auth_header()}
    r = requests.get(STATES_URL, headers=headers, timeout=30)
    _state["remaining"] = r.headers.get("X-Rate-Limit-Remaining")
    if r.status_code == 429:
        retry = int(r.headers.get("X-Rate-Limit-Retry-After-Seconds", 1800))
        _state["backoff_until"] = time.time() + min(retry, 6 * 3600)
        raise RuntimeError(f"OpenSky rate limit reached; retrying in {retry // 60} min")
    r.raise_for_status()
    snap = _compact(r.json())
    _state.update(snapshot=snap, fetched_at=time.time(), error=None)
    _cache_file().write_text(json.dumps({"fetched_at": _state["fetched_at"], **snap}))
    log.info("OpenSky snapshot: %d aircraft (credits remaining: %s)", len(snap["aircraft"]), _state["remaining"])


def _load_disk() -> None:
    f = _cache_file()
    if _state["snapshot"] is None and f.exists():
        d = json.loads(f.read_text())
        _state.update(snapshot={"time": d["time"], "aircraft": d["aircraft"]}, fetched_at=d["fetched_at"])


def snapshot() -> dict:
    with _lock:
        _load_disk()
        age = time.time() - _state["fetched_at"]
        if age >= settings.opensky_refresh_s and time.time() >= _state["backoff_until"]:
            try:
                _fetch()
            except Exception as e:  # noqa: BLE001 - serve the last good snapshot
                _state["error"] = str(e)
                _state["backoff_until"] = max(_state["backoff_until"], time.time() + 120)
                log.warning("OpenSky fetch failed: %s", e)
        snap = _state["snapshot"] or {"time": None, "aircraft": []}
        age = time.time() - _state["fetched_at"] if _state["fetched_at"] else None
        next_in = max(settings.opensky_refresh_s - (age or 0), _state["backoff_until"] - time.time(), 0)
        return {**snap, "fetched_at": _state["fetched_at"] or None, "age_s": round(age) if age is not None else None,
                "next_refresh_s": round(next_in), "stale": bool(_state["error"]), "error": _state["error"],
                "authenticated": bool(settings.opensky_client_id)}


FIELDS = ["icao24", "callsign", "origin_country", "lon", "lat", "altitude_m", "velocity_ms", "heading",
          "vertical_rate", "on_ground", "airline", "position_time"]


@router.get("/flights")
def live_flights(airborne_only: bool = True,
                 bbox: str | None = Query(None, description="minLon,minLat,maxLon,maxLat"),
                 limit: int = Query(20000, le=20000)):
    snap = snapshot()
    rows = snap["aircraft"]
    if airborne_only:
        rows = [r for r in rows if not r[9]]
    if bbox:
        try:
            x0, y0, x1, y1 = map(float, bbox.split(","))
            rows = [r for r in rows if x0 <= r[3] <= x1 and y0 <= r[4] <= y1]
        except ValueError:
            pass
    countries: dict[str, int] = {}
    for r in rows:
        countries[r[2]] = countries.get(r[2], 0) + 1
    top = sorted(countries.items(), key=lambda kv: -kv[1])[:10]
    alts = sorted(r[5] for r in rows) if rows else [0]
    return {
        **{k: snap[k] for k in ("time", "fetched_at", "age_s", "next_refresh_s", "stale", "error", "authenticated")},
        "fields": FIELDS, "count": len(rows), "aircraft": rows[:limit],
        "stats": {"top_registration_countries": [{"country": c, "aircraft": n} for c, n in top],
                  "median_altitude_m": alts[len(alts) // 2],
                  "above_10km": sum(1 for a in alts if a > 10000)},
        "attribution": "Live data: The OpenSky Network, https://opensky-network.org",
    }


@router.get("/summary")
def live_summary():
    """Counts only (no positions) - for dashboards that just need the headline number."""
    body = live_flights(airborne_only=True, bbox=None, limit=0)
    return {k: v for k, v in body.items() if k not in ("aircraft", "fields")}


@router.get("/today")
def todays_departures(limit: int = Query(400, le=2000)):
    """Analysed routes departing today (modelled schedule) with coordinates for map arcs."""
    from ..warehouse import to_records
    df = query_df(f"""
        SELECT s.route, s.origin, s.destination, s.origin_city, s.destination_city, r.o_lat, r.o_lon, r.d_lat, r.d_lon,
               s.distance_km, s.segment, d.median_fare, d.passengers, d.seats
        FROM mart_route_daily d
        JOIN mart_route_summary s USING (route)
        JOIN sim_route r USING (route)
        WHERE d.departure_date = current_date
        ORDER BY d.passengers DESC NULLS LAST LIMIT {int(limit)}""")
    return {"date": time.strftime("%Y-%m-%d"), "routes": to_records(df)}
