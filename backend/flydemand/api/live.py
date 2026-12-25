"""Live global air traffic from OpenSky Network with automatic ADSB.lol live fallback.

OpenSky's credit budget is tight and it blocks anonymous requests from cloud provider
IPs (like Vercel/AWS). On cloud hosts without OpenSky credentials — or whenever OpenSky
is unreachable or rate-limited — we automatically fetch live community ADS-B radar data
from ADSB.lol across major global aviation hubs in parallel. One shared snapshot is
cached in memory + on disk, and clients dead-reckon positions smoothly between refreshes.
"""
from __future__ import annotations

import json
import logging
import os
import threading
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any

import requests
from fastapi import APIRouter, Query

from ..config import settings
from ..warehouse import query_df

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/live", tags=["live"])

STATES_URL = "https://opensky-network.org/api/states/all"
TOKEN_URL = "https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token"
ADSBLOL_URL = "https://api.adsb.lol/v2/point/{lat}/{lon}/250"

# Major global airspace hubs (250 nm radius each) queried in parallel for ADSB.lol live coverage.
GLOBAL_HUBS: list[tuple[float, float]] = [
    (40.7, -74.0),   # New York / US Northeast
    (41.9, -87.9),   # Chicago / Midwest
    (33.6, -84.4),   # Atlanta / US Southeast
    (32.9, -97.0),   # Dallas / Central US
    (33.9, -118.4),  # Los Angeles / US West
    (37.6, -122.4),  # San Francisco
    (25.8, -80.3),   # Miami / Caribbean
    (51.5, -0.1),    # London / UK
    (50.0, 8.6),     # Frankfurt / Central Europe
    (40.5, -3.6),    # Madrid / Iberia
    (41.2, 28.7),    # Istanbul / SE Europe
    (25.3, 55.4),    # Dubai / Gulf
    (19.1, 72.9),    # Mumbai / W India
    (28.6, 77.1),    # Delhi / N India
    (1.4, 103.9),    # Singapore / SE Asia
    (35.6, 139.8),   # Tokyo / Japan
    (22.3, 113.9),   # Hong Kong / Pearl River Delta
    (-33.9, 151.2),  # Sydney / Australia
    (-23.4, -46.5),  # Sao Paulo / Brazil
]

# Registration prefix -> country (longest prefix matched first)
_REG_PREFIX: list[tuple[str, str]] = sorted([
    ("A6-", "United Arab Emirates"), ("A7-", "Qatar"), ("A9C-", "Bahrain"), ("9V-", "Singapore"),
    ("9M-", "Malaysia"), ("9K-", "Kuwait"), ("9H-", "Malta"), ("4X-", "Israel"),
    ("VH-", "Australia"), ("VT-", "India"), ("ZK-", "New Zealand"), ("ZS-", "South Africa"),
    ("JA", "Japan"), ("HL", "South Korea"), ("HS-", "Thailand"), ("PK-", "Indonesia"),
    ("RP-", "Philippines"), ("VN-", "Vietnam"), ("TC-", "Turkey"), ("HZ-", "Saudi Arabia"),
    ("PH-", "Netherlands"), ("OO-", "Belgium"), ("HB-", "Switzerland"), ("OE-", "Austria"),
    ("EI-", "Ireland"), ("EC-", "Spain"), ("CS-", "Portugal"), ("SP-", "Poland"),
    ("SE-", "Sweden"), ("LN-", "Norway"), ("OY-", "Denmark"), ("OH-", "Finland"),
    ("OK-", "Czech Republic"), ("HA-", "Hungary"), ("YR-", "Romania"), ("SX-", "Greece"),
    ("YL-", "Latvia"), ("LY-", "Lithuania"), ("ES-", "Estonia"), ("TF-", "Iceland"),
    ("PR-", "Brazil"), ("PT-", "Brazil"), ("PP-", "Brazil"), ("PS-", "Brazil"),
    ("XA-", "Mexico"), ("XB-", "Mexico"), ("XC-", "Mexico"), ("CC-", "Chile"),
    ("LV-", "Argentina"), ("HK-", "Colombia"), ("HP-", "Panama"),
    ("G-", "United Kingdom"), ("D-", "Germany"), ("F-", "France"), ("I-", "Italy"),
    ("C-", "Canada"), ("B-", "China"), ("N", "United States"),
], key=lambda kv: -len(kv[0]))

# ICAO24 hex ranges fallback when registration is missing
_ICAO_RANGES: list[tuple[int, int, str]] = [
    (0xA00000, 0xADF7C7, "United States"), (0xC00000, 0xC3FFFF, "Canada"),
    (0x400000, 0x43FFFF, "United Kingdom"), (0x3C0000, 0x3FFFFF, "Germany"),
    (0x380000, 0x3BFFFF, "France"), (0x300000, 0x33FFFF, "Italy"),
    (0x340000, 0x37FFFF, "Spain"), (0x480000, 0x487FFF, "Netherlands"),
    (0x4CA000, 0x4CAFFF, "Ireland"), (0x4B0000, 0x4B7FFF, "Switzerland"),
    (0x4B8000, 0x4BFFFF, "Turkey"), (0x780000, 0x7BFFFF, "China"),
    (0x7C0000, 0x7FFFFF, "Australia"), (0x800000, 0x83FFFF, "India"),
    (0x840000, 0x87FFFF, "Japan"), (0x896000, 0x896FFF, "United Arab Emirates"),
    (0x768000, 0x76FFFF, "Singapore"), (0x718000, 0x71FFFF, "South Korea"),
    (0xE40000, 0xE7FFFF, "Brazil"), (0x0D0000, 0x0D7FFF, "Mexico"),
]

_lock = threading.Lock()
_state: dict[str, Any] = {
    "snapshot": None, "fetched_at": 0.0, "backoff_until": 0.0, "error": None,
    "token": None, "token_exp": 0.0, "remaining": None, "provider": "OpenSky",
}


def _cache_file():
    return settings.seed_writable("live/opensky_latest.json")


def _country_from_ac(hex_id: str, reg: str | None) -> str:
    if reg:
        r = reg.upper().strip()
        for pref, country in _REG_PREFIX:
            if r.startswith(pref):
                return country
    try:
        val = int(hex_id, 16)
        for lo, hi, country in _ICAO_RANGES:
            if lo <= val <= hi:
                return country
    except (ValueError, TypeError):
        pass
    return "International"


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


def _fetch_opensky() -> dict:
    headers = {"User-Agent": "FLYDemand/2.0", **_auth_header()}
    timeout = (4, 8) if os.environ.get("VERCEL") else 30
    r = requests.get(STATES_URL, headers=headers, timeout=timeout)
    _state["remaining"] = r.headers.get("X-Rate-Limit-Remaining")
    if r.status_code == 429:
        retry = int(r.headers.get("X-Rate-Limit-Retry-After-Seconds", 1800))
        _state["backoff_until"] = time.time() + min(retry, 6 * 3600)
        raise RuntimeError(f"OpenSky rate limit reached; retrying in {max(1, retry // 60)} min")
    r.raise_for_status()
    return _compact(r.json())


def _fetch_adsblol() -> dict:
    """Fetch live ADS-B traffic from ADSB.lol across global aviation hubs in parallel."""
    headers = {"User-Agent": "FLYDemand/2.0", "Accept": "application/json"}
    airlines = _airlines()
    now_s = int(time.time())
    by_hex: dict[str, list[Any]] = {}

    def _one(coord: tuple[float, float]) -> list[dict]:
        lat, lon = coord
        r = requests.get(ADSBLOL_URL.format(lat=lat, lon=lon), headers=headers, timeout=(3, 5))
        r.raise_for_status()
        return r.json().get("ac") or []

    with ThreadPoolExecutor(max_workers=10) as pool:
        futs = [pool.submit(_one, c) for c in GLOBAL_HUBS]
        for f in as_completed(futs):
            try:
                ac_list = f.result()
            except Exception:  # noqa: BLE001 - partial hub failure is fine
                continue
            for ac in ac_list:
                hex_id = (ac.get("hex") or "").strip().lower()
                lat, lon = ac.get("lat"), ac.get("lon")
                if not hex_id or lat is None or lon is None or hex_id in by_hex:
                    continue
                alt_raw = ac.get("alt_baro")
                on_ground = alt_raw == "ground"
                if on_ground:
                    alt_m = 0
                else:
                    alt_ft = alt_raw if isinstance(alt_raw, (int, float)) else (ac.get("alt_geom") or 0)
                    alt_m = max(0, round(float(alt_ft) * 0.3048))
                gs_kt = float(ac.get("gs") or 0)
                vel_ms = round(gs_kt * 0.514444, 1)
                hdg = round(float(ac.get("track") or ac.get("true_heading") or 0))
                vr_fpm = float(ac.get("baro_rate") or ac.get("geom_rate") or 0)
                vr_ms = round(vr_fpm * 0.00508, 1)
                callsign = (ac.get("flight") or "").strip()
                seen_pos = float(ac.get("seen_pos") or ac.get("seen") or 0)
                pos_time = int(now_s - min(seen_pos, 300))
                airline = airlines.get(callsign[:3]) if len(callsign) >= 4 and callsign[:3].isalpha() else None
                country = _country_from_ac(hex_id, ac.get("r"))
                by_hex[hex_id] = [
                    hex_id, callsign, country, round(float(lon), 4), round(float(lat), 4),
                    alt_m, vel_ms, hdg, vr_ms, on_ground, airline, pos_time,
                ]

    if not by_hex:
        raise RuntimeError("No aircraft returned from ADSB.lol")
    return {"time": now_s, "aircraft": list(by_hex.values())}


def _fetch() -> None:
    # On Vercel without authenticated OpenSky credentials, OpenSky blocks cloud egress IPs
    # with a TCP timeout, so go straight to live ADSB.lol for fast, reliable global coverage.
    prefer_adsblol = bool(os.environ.get("VERCEL")) and not (settings.opensky_client_id and settings.opensky_client_secret)
    sources = [("ADSB.lol", _fetch_adsblol), ("OpenSky", _fetch_opensky)] if prefer_adsblol else [
        ("OpenSky", _fetch_opensky), ("ADSB.lol", _fetch_adsblol)
    ]
    last_err: Exception | None = None
    for provider, fn in sources:
        try:
            snap = fn()
            _state.update(snapshot=snap, fetched_at=time.time(), error=None, provider=provider)
            try:
                _cache_file().write_text(json.dumps({"fetched_at": _state["fetched_at"], "provider": provider, **snap}))
            except OSError:
                pass
            log.info("%s snapshot: %d aircraft", provider, len(snap["aircraft"]))
            return
        except Exception as e:  # noqa: BLE001
            last_err = e
            log.warning("%s fetch failed: %s", provider, e)
    raise RuntimeError(f"Live radar feed temporarily unreachable ({type(last_err).__name__})")


def _load_disk() -> None:
    f = _cache_file()
    if _state["snapshot"] is None and f.exists():
        d = json.loads(f.read_text())
        _state.update(
            snapshot={"time": d["time"], "aircraft": d["aircraft"]},
            fetched_at=d["fetched_at"],
            provider=d.get("provider", "OpenSky"),
        )


def _refresh_interval_s() -> int:
    # ADSB.lol is free & fast — refresh every 90s; OpenSky anonymous uses configured interval
    if _state.get("provider") == "ADSB.lol":
        return 90
    return settings.opensky_refresh_s


def snapshot() -> dict:
    with _lock:
        _load_disk()
        refresh_s = _refresh_interval_s()
        age = time.time() - _state["fetched_at"]
        if age >= refresh_s and time.time() >= _state["backoff_until"]:
            try:
                _fetch()
            except Exception as e:  # noqa: BLE001 - serve the last good snapshot
                _state["error"] = "Live radar feed temporarily unreachable — showing last cached snapshot."
                _state["backoff_until"] = max(_state["backoff_until"], time.time() + 120)
                log.warning("Live flight fetch failed: %s", e)
        snap = _state["snapshot"] or {"time": None, "aircraft": []}
        refresh_s = _refresh_interval_s()
        age = time.time() - _state["fetched_at"] if _state["fetched_at"] else None
        next_in = max(refresh_s - (age or 0), _state["backoff_until"] - time.time(), 0)
        return {
            **snap, "fetched_at": _state["fetched_at"] or None,
            "age_s": round(age) if age is not None else None,
            "next_refresh_s": round(next_in),
            "stale": bool(_state["error"]),
            "error": _state["error"],
            "authenticated": bool(settings.opensky_client_id),
            "provider": _state.get("provider", "OpenSky"),
        }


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
    provider = snap.get("provider", "OpenSky")
    attr = ("Live data: ADSB.lol community ADS-B network, https://adsb.lol"
            if provider == "ADSB.lol" else "Live data: The OpenSky Network, https://opensky-network.org")
    return {
        **{k: snap[k] for k in ("time", "fetched_at", "age_s", "next_refresh_s", "stale", "error", "authenticated")},
        "provider": provider,
        "fields": FIELDS, "count": len(rows), "aircraft": rows[:limit],
        "stats": {"top_registration_countries": [{"country": c, "aircraft": n} for c, n in top],
                  "median_altitude_m": alts[len(alts) // 2],
                  "above_10km": sum(1 for a in alts if a > 10000)},
        "attribution": attr,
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
