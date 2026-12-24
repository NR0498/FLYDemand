"""Destination Demand Index - where is travel demand strong & growing? (hospitality lens)

Composite of percentile ranks, so each component is unit-free and robust to outliers.
Country index uses REAL data only (World Bank + route network). City index adds airport
network centrality; simulated passenger volumes are reported but not scored.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

COUNTRY_WEIGHTS = {
    "tourism_scale": 0.25,      # latest international arrivals
    "tourism_growth": 0.20,     # forecast CAGR to 2030
    "air_recovery": 0.15,       # air passengers latest vs 2019
    "connectivity": 0.20,       # route network reach
    "spend_per_visitor": 0.20,  # tourism receipts / arrival
}


def _pct(s: pd.Series) -> pd.Series:
    return s.rank(pct=True)


def country_index(panel: pd.DataFrame, quality: pd.DataFrame, connectivity: pd.DataFrame,
                  countries: pd.DataFrame) -> pd.DataFrame:
    latest = {}
    # skip shock years so a country whose data stops in 2020 isn't scored on its crash
    normal = panel[~panel["year"].isin((2020, 2021))]
    for col in ["tourism_arrivals", "tourism_receipts_usd", "air_passengers", "population", "gdp_per_capita_usd"]:
        s = normal.dropna(subset=[col]).sort_values("year").groupby("iso3").tail(1).set_index("iso3")
        latest[col] = s[col]
        latest[f"{col}_year"] = s["year"]
    df = pd.DataFrame(latest)
    q = quality.set_index(["iso3", "indicator"])
    df["tourism_cagr_to_2030"] = q.xs("tourism_arrivals", level="indicator")["cagr_to_2030"] if len(q) else np.nan
    df["air_recovery_vs_2019"] = q.xs("air_passengers", level="indicator")["recovery_vs_2019"] if len(q) else np.nan
    df["air_cagr_to_2030"] = q.xs("air_passengers", level="indicator")["cagr_to_2030"] if len(q) else np.nan
    df = df.reset_index().rename(columns={"index": "iso3"})
    df = df.merge(countries[["iso3", "iso2", "country", "continent", "continent_name", "wb_region", "income_level"]],
                  on="iso3", how="left")
    df = df.merge(connectivity[["iso2", "connectivity_score", "countries_reached", "routes", "airlines"]],
                  on="iso2", how="left")
    df["spend_per_visitor_usd"] = df["tourism_receipts_usd"] / df["tourism_arrivals"]
    df["flights_per_capita"] = df["air_passengers"] / df["population"]

    comp = pd.DataFrame({
        "tourism_scale": _pct(np.log1p(df["tourism_arrivals"])),
        "tourism_growth": _pct(df["tourism_cagr_to_2030"]),
        "air_recovery": _pct(df["air_recovery_vs_2019"].clip(upper=2)),
        "connectivity": _pct(df["connectivity_score"]),
        "spend_per_visitor": _pct(df["spend_per_visitor_usd"]),
    })
    w = pd.Series(COUNTRY_WEIGHTS)
    avail = comp.notna()
    # weighted mean over the components that exist (needs >=3 of 5)
    df["demand_index"] = (comp.fillna(0) * w).sum(axis=1) / (avail * w).sum(axis=1) * 100
    df.loc[avail.sum(axis=1) < 3, "demand_index"] = np.nan
    for c in comp:
        df[f"score_{c}"] = (comp[c] * 100).round(1)
    df = df.dropna(subset=["demand_index"]).sort_values("demand_index", ascending=False)
    df["rank"] = np.arange(1, len(df) + 1)
    df["tier"] = pd.cut(df["demand_index"], [0, 40, 60, 75, 101], labels=["Emerging", "Moderate", "Strong", "Hotspot"]).astype(str)
    return df.reset_index(drop=True)


def city_index(network: pd.DataFrame, cindex: pd.DataFrame, route_summary: pd.DataFrame) -> pd.DataFrame:
    city = network.groupby(["city", "iso2"]).agg(
        airports=("iata", "nunique"), iatas=("iata", lambda s: ",".join(sorted(s))),
        pagerank=("pagerank", "sum"), inbound_routes=("inbound_routes", "sum"),
        intl_countries_served=("intl_countries_served", "max"), lat=("lat", "mean"), lon=("lon", "mean"),
        country=("country", "first"), continent=("continent", "first"),
    ).reset_index()
    city = city[city["inbound_routes"] >= 5]
    city = city.merge(cindex[["iso2", "demand_index", "tourism_arrivals"]].rename(
        columns={"demand_index": "country_demand_index"}), on="iso2", how="left")
    inbound = route_summary.groupby("destination_city").agg(
        sim_inbound_pax_per_day=("pax_per_day", "sum"), sim_median_inbound_fare=("median_fare", "median"))
    city = city.merge(inbound, left_on="city", right_index=True, how="left")
    score = (0.40 * _pct(city["pagerank"]) + 0.25 * _pct(city["intl_countries_served"])
             + 0.15 * _pct(city["inbound_routes"]) + 0.20 * (city["country_demand_index"].fillna(40) / 100))
    city["city_demand_index"] = (score * 100).round(1)
    city = city.sort_values("city_demand_index", ascending=False).reset_index(drop=True)
    city["rank"] = np.arange(1, len(city) + 1)
    return city
