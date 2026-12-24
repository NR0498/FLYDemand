"""TRANSFORM: clean, validate and conform raw sources into warehouse tables."""
from __future__ import annotations

import json
import logging
from pathlib import Path

import numpy as np
import pandas as pd

from .extract import WORLD_BANK_INDICATORS

log = logging.getLogger(__name__)

CONTINENTS = {
    "AF": "Africa", "AN": "Antarctica", "AS": "Asia", "EU": "Europe",
    "NA": "North America", "OC": "Oceania", "SA": "South America",
}

# Well-known low-cost carriers by IATA code (used for the fare model + analytics).
LOW_COST_CARRIERS = {
    "FR", "U2", "W6", "VY", "DY", "D8", "HV", "TO", "EW", "4U", "LS", "V7", "PC", "XQ", "BE", "W9", "5O",
    "JQ", "TT", "GK", "3K", "BL", "AK", "D7", "FD", "QZ", "Z2", "XJ", "6E", "SG", "G8", "IX", "I5", "QP",
    "5J", "DG", "TR", "MM", "BC", "7C", "LJ", "TW", "ZE", "BX", "RS", "VJ", "QH", "JT", "SL", "ID", "IW",
    "DD", "9C", "HO", "KN", "UO", "HX", "IT", "WN", "B6", "NK", "F9", "G4", "SY", "WS", "WG", "F8", "Y4",
    "VB", "G3", "AD", "H2", "JA", "JZ", "FZ", "G9", "3O", "E5", "XY", "J9", "OV", "FA", "MN", "8Q", "OD",
}


def haversine_km(lat1, lon1, lat2, lon2) -> np.ndarray:
    lat1, lon1, lat2, lon2 = map(np.radians, (lat1, lon1, lat2, lon2))
    a = np.sin((lat2 - lat1) / 2) ** 2 + np.cos(lat1) * np.cos(lat2) * np.sin((lon2 - lon1) / 2) ** 2
    return 6371.0088 * 2 * np.arcsin(np.sqrt(a))


class DQ:
    """Collects data-quality checks for the pipeline run report."""

    def __init__(self) -> None:
        self.rows: list[dict] = []

    def check(self, dataset: str, check: str, value: float, passed: bool, detail: str = "") -> None:
        self.rows.append({"dataset": dataset, "check": check, "value": float(value),
                          "passed": bool(passed), "detail": detail})
        lvl = logging.INFO if passed else logging.WARNING
        log.log(lvl, "DQ %-10s %-32s %12s %s", dataset, check, f"{value:,.0f}", "OK" if passed else "FAIL")

    def frame(self) -> pd.DataFrame:
        return pd.DataFrame(self.rows)


# --------------------------------------------------------------------------- countries
def build_countries(raw: dict[str, Path], dq: DQ) -> pd.DataFrame:
    oa = pd.read_csv(raw["countries.csv"], keep_default_na=False, na_values=[""])
    oa = oa.rename(columns={"code": "iso2", "name": "country"})[["iso2", "country", "continent"]]
    # "NA" (North America) must not be parsed as NaN -> keep_default_na=False above.
    wb = pd.DataFrame(json.loads(Path(raw["wb_countries"]).read_text()))
    wb = wb[wb["region"].map(lambda r: r.get("id") != "NA")]  # drop aggregates (World, EU, ...)
    wb = pd.DataFrame({
        "iso2": wb["iso2Code"], "iso3": wb["id"],
        "wb_region": wb["region"].map(lambda r: r["value"].strip()),
        "income_level": wb["incomeLevel"].map(lambda r: r["value"].strip()),
        "capital": wb["capitalCity"],
    })
    df = oa.merge(wb, on="iso2", how="left")
    df["continent_name"] = df["continent"].map(CONTINENTS)
    dq.check("countries", "rows", len(df), len(df) > 200)
    dq.check("countries", "matched_world_bank", df["iso3"].notna().sum(), df["iso3"].notna().mean() > 0.85)
    return df


# --------------------------------------------------------------------------- airports
def build_airports(raw: dict[str, Path], countries: pd.DataFrame, dq: DQ) -> pd.DataFrame:
    a = pd.read_csv(raw["airports.csv"], keep_default_na=False, na_values=[""], low_memory=False)
    dq.check("airports", "raw_rows", len(a), len(a) > 50_000)
    a = a[a["iata_code"].notna() & (a["iata_code"].str.len() == 3)]
    a = a[a["type"].isin(["large_airport", "medium_airport", "small_airport"])]
    a = a[a["scheduled_service"] == "yes"]
    # Some IATA codes are duplicated (closed/re-used). Keep the most significant record.
    rank = {"large_airport": 0, "medium_airport": 1, "small_airport": 2}
    a = a.assign(_r=a["type"].map(rank)).sort_values(["iata_code", "_r"]).drop_duplicates("iata_code")
    city = (a["municipality"].fillna(a["name"]).str.replace(r"\s*\(.*?\)", "", regex=True)
            .str.split(",").str[0].str.strip())
    out = pd.DataFrame({
        "iata": a["iata_code"], "name": a["name"], "city": city,
        "iso2": a["iso_country"], "region_code": a["iso_region"], "type": a["type"],
        "lat": a["latitude_deg"].astype(float), "lon": a["longitude_deg"].astype(float),
    })
    out = out.merge(countries[["iso2", "iso3", "country", "continent", "continent_name", "wb_region",
                               "income_level"]], on="iso2", how="left")
    dq.check("airports", "scheduled_iata_airports", len(out), len(out) > 3_000)
    dq.check("airports", "missing_coordinates", out[["lat", "lon"]].isna().any(axis=1).sum(),
             out[["lat", "lon"]].isna().any(axis=1).sum() == 0)
    return out.reset_index(drop=True)


# --------------------------------------------------------------------------- airlines
def build_airlines(raw: dict[str, Path], dq: DQ) -> pd.DataFrame:
    cols = ["airline_id", "name", "alias", "iata", "icao", "callsign", "country", "active"]
    al = pd.read_csv(raw["airlines.dat"], header=None, names=cols, na_values=["\\N", "", "-"],
                     keep_default_na=False, dtype=str)
    al["airline_id"] = pd.to_numeric(al["airline_id"], errors="coerce")
    al = al[al["airline_id"] > 0]
    al["active"] = al["active"].eq("Y")
    al["is_lcc"] = al["iata"].isin(LOW_COST_CARRIERS)
    dq.check("airlines", "rows", len(al), len(al) > 5_000)
    return al[["airline_id", "name", "iata", "icao", "country", "active", "is_lcc"]].reset_index(drop=True)


# --------------------------------------------------------------------------- routes
def build_routes(raw: dict[str, Path], airports: pd.DataFrame, airlines: pd.DataFrame,
                 dq: DQ) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Returns (route_carriers, routes).

    route_carriers: one row per (origin, destination, carrier)
    routes:         one row per directed airport pair with network features
    """
    cols = ["carrier", "airline_id", "origin", "origin_id", "destination", "dest_id", "codeshare", "stops",
            "equipment"]
    r = pd.read_csv(raw["routes.dat"], header=None, names=cols, na_values=["\\N"], dtype=str,
                    keep_default_na=False)
    dq.check("routes", "raw_rows", len(r), len(r) > 60_000)
    r["stops"] = pd.to_numeric(r["stops"], errors="coerce").fillna(0)
    r["airline_id"] = pd.to_numeric(r["airline_id"], errors="coerce")
    r["codeshare"] = r["codeshare"].eq("Y")
    before = len(r)
    r = r[(r["stops"] == 0) & (r["origin"] != r["destination"])]
    r = r[r["origin"].isin(airports["iata"]) & r["destination"].isin(airports["iata"])]
    dq.check("routes", "dropped_unknown_airport_or_stop", before - len(r), (before - len(r)) / before < 0.15)

    r = r.merge(airlines[["airline_id", "name", "active", "is_lcc"]].rename(columns={"name": "airline"}),
                on="airline_id", how="left")
    r["airline"] = r["airline"].fillna(r["carrier"])
    r["active"] = r["active"].fillna(True).astype(bool)
    r["is_lcc"] = r["is_lcc"].fillna(r["carrier"].isin(LOW_COST_CARRIERS)).astype(bool)
    r = r.drop_duplicates(["origin", "destination", "carrier"])
    rc = r[["origin", "destination", "carrier", "airline", "codeshare", "active", "is_lcc", "equipment"]]

    geo = airports.set_index("iata")[["lat", "lon", "iso2", "continent", "city", "country"]]
    operating = rc[~rc["codeshare"] & rc["active"]]
    agg = rc.groupby(["origin", "destination"]).agg(
        n_carriers_total=("carrier", "nunique"),
    ).join(operating.groupby(["origin", "destination"]).agg(
        n_carriers=("carrier", "nunique"),
        n_lcc=("is_lcc", "sum"),
    ), how="left").reset_index()
    agg[["n_carriers", "n_lcc"]] = agg[["n_carriers", "n_lcc"]].fillna(0).astype(int)

    o = geo.loc[agg["origin"]].reset_index(drop=True).add_prefix("o_")
    d = geo.loc[agg["destination"]].reset_index(drop=True).add_prefix("d_")
    routes = pd.concat([agg, o, d], axis=1)
    routes["distance_km"] = haversine_km(routes["o_lat"], routes["o_lon"], routes["d_lat"], routes["d_lon"]).round(1)
    routes["is_domestic"] = routes["o_iso2"] == routes["d_iso2"]
    routes["is_intercontinental"] = routes["o_continent"] != routes["d_continent"]
    routes["haul"] = pd.cut(routes["distance_km"], [0, 1500, 4000, 25000],
                            labels=["short", "medium", "long"]).astype(str)
    routes["route"] = routes["origin"] + "-" + routes["destination"]
    dq.check("routes", "directed_airport_pairs", len(routes), len(routes) > 30_000)
    dq.check("routes", "countries_covered", routes["o_iso2"].nunique(), routes["o_iso2"].nunique() > 200)
    dq.check("routes", "zero_distance_routes", (routes["distance_km"] < 1).sum(), (routes["distance_km"] < 1).sum() < 20)
    return rc.reset_index(drop=True), routes


# --------------------------------------------------------------------------- world bank
def build_country_indicators(raw: dict[str, Path], countries: pd.DataFrame, dq: DQ) -> pd.DataFrame:
    frames = []
    for name in WORLD_BANK_INDICATORS.values():
        rows = json.loads(Path(raw[name]).read_text())
        df = pd.DataFrame({
            "iso3": [x["countryiso3code"] for x in rows],
            "year": [int(x["date"]) for x in rows],
            "value": [x["value"] for x in rows],
        })
        df["indicator"] = name
        frames.append(df)
    long = pd.concat(frames, ignore_index=True)
    long = long[long["iso3"].isin(countries["iso3"].dropna())]
    wide = long.pivot_table(index=["iso3", "year"], columns="indicator", values="value", aggfunc="first")
    wide = wide.reset_index()
    wide.columns.name = None
    for name in WORLD_BANK_INDICATORS.values():
        if name not in wide:
            wide[name] = np.nan
    wide = wide.merge(countries[["iso3", "iso2", "country", "continent", "continent_name", "wb_region",
                                 "income_level"]].dropna(subset=["iso3"]), on="iso3", how="left")
    wide = wide.sort_values(["iso3", "year"]).reset_index(drop=True)
    cov = wide["air_passengers"].notna().groupby(wide["iso3"]).any().sum()
    dq.check("worldbank", "country_years", len(wide), len(wide) > 4_000)
    dq.check("worldbank", "countries_with_air_pax", cov, cov > 120)
    dq.check("worldbank", "latest_year", wide.dropna(subset=["air_passengers"])["year"].max(),
             wide.dropna(subset=["air_passengers"])["year"].max() >= 2021)
    return wide
