"""Builds compact, factual context packs from the marts for the LLM (never raw rows)."""
from __future__ import annotations

import json
from typing import Any

from ..warehouse import jsonable, query_df, to_records


def _one(sql: str, params: list | None = None) -> dict:
    df = query_df(sql, params)
    return to_records(df)[0] if len(df) else {}


def _many(sql: str, params: list | None = None) -> list[dict]:
    return to_records(query_df(sql, params))


def analytics_meta() -> dict:
    df = query_df("SELECT payload FROM analytics_meta")
    return json.loads(df["payload"].iloc[0]) if len(df) else {}


def global_context() -> dict[str, Any]:
    return jsonable({
        "scope": "global",
        "data_notes": "Route network, airports, World Bank indicators and holidays are REAL. "
                      "Fares/seat loads are SIMULATED from a calibrated market model on the real network.",
        "kpis": _one("""
            SELECT count(*) AS routes, count(DISTINCT origin_iso2) AS origin_countries,
                   median(median_fare) AS median_economy_fare_usd, median(fare_per_100km) AS fare_per_100km,
                   median(savings_vs_last_minute) AS typical_saving_booking_early,
                   median(best_lead_days) AS typical_best_lead_days, avg(avg_load_factor) AS avg_load_factor
            FROM mart_route_summary"""),
        "world_forecast": _many("""SELECT indicator, basis, last_actual_year, last_actual, recovery_vs_2019,
                                   forecast_2030, cagr_to_2030, backtest_mape FROM mart_forecast_quality WHERE iso3='WLD'"""),
        "statistical_tests": _many("""SELECT test, question, method, effect, effect_label, p_value, significant, data
                                      FROM mart_stat_tests"""),
        "fare_drivers": _many("SELECT label, share FROM mart_fare_drivers ORDER BY share DESC LIMIT 6"),
        "booking_curve_economy": _many("""SELECT haul, carrier_type, lead_days, fare_index FROM mart_booking_curve
                                          WHERE lead_days IN (1,7,21,45,90) ORDER BY haul, carrier_type, lead_days"""),
        "day_of_week_index": _many("SELECT day, fare_index FROM mart_dow_effect"),
        "top_destination_countries": _many("""SELECT country, demand_index, tier, tourism_arrivals,
                tourism_cagr_to_2030, air_recovery_vs_2019, spend_per_visitor_usd
                FROM mart_country_demand_index ORDER BY rank LIMIT 12"""),
        "fastest_growing_tourism": _many("""SELECT country, tourism_cagr_to_2030, tourism_arrivals FROM mart_country_demand_index
                WHERE tourism_arrivals > 1e6 ORDER BY tourism_cagr_to_2030 DESC NULLS LAST LIMIT 8"""),
        "top_cities": _many("SELECT city, country, city_demand_index FROM mart_city_demand_index ORDER BY rank LIMIT 12"),
        "top_hubs": _many("SELECT iata, city, country, destinations, hub_score FROM mart_airport_network LIMIT 10"),
        "route_segments": _many("""SELECT segment, routes, distance_km, fare_per_100km, lcc_share, n_carriers, fare_cv
                                   FROM mart_segment_profile"""),
        "deals_detected": _one("""SELECT count(*) FILTER (WHERE kind='deal') AS deals,
                                         count(*) FILTER (WHERE kind='price_spike') AS spikes FROM mart_fare_anomalies"""),
        "model_quality": analytics_meta().get("models", {}),
    })


def country_context(iso2: str) -> dict[str, Any]:
    iso2 = iso2.upper()
    prof = _one("SELECT * FROM mart_country_demand_index WHERE iso2 = ?", [iso2])
    if not prof:
        prof = _one("SELECT iso2, country, continent_name FROM dim_country WHERE iso2 = ?", [iso2])
    if not prof:
        raise KeyError(iso2)
    iso3 = prof.get("iso3") or _one("SELECT iso3 FROM dim_country WHERE iso2=?", [iso2]).get("iso3")
    return jsonable({
        "scope": "country", "country": prof.get("country"), "iso2": iso2,
        "data_notes": "World Bank & network data are real; route fares are simulated.",
        "profile": prof,
        "connectivity": _one("SELECT * FROM mart_country_connectivity WHERE iso2 = ?", [iso2]),
        "forecasts": _many("SELECT * FROM mart_forecast_quality WHERE iso3 = ?", [iso3]),
        "history": _many("""SELECT year, air_passengers, tourism_arrivals, gdp_per_capita_usd FROM fact_country_year
                            WHERE iso3 = ? AND year >= 2010 ORDER BY year""", [iso3]),
        "top_hubs": _many("""SELECT iata, city, destinations, intl_countries_served, hub_score FROM mart_airport_network
                             WHERE iso2 = ? ORDER BY pagerank DESC LIMIT 5""", [iso2]),
        "top_cities": _many("""SELECT city, city_demand_index, rank FROM mart_city_demand_index WHERE iso2 = ?
                               ORDER BY rank LIMIT 5""", [iso2]),
        "simulated_routes": _many("""SELECT route, origin_city, destination_city, median_fare, best_lead_days,
                                     savings_vs_last_minute, pax_per_day, segment FROM mart_route_summary
                                     WHERE origin_iso2 = ? OR destination_iso2 = ? ORDER BY pax_per_day DESC LIMIT 10""",
                                  [iso2, iso2]),
    })


def route_context(route: str) -> dict[str, Any]:
    route = route.upper()
    s = _one("SELECT * FROM mart_route_summary WHERE route = ?", [route])
    if not s:
        raise KeyError(route)
    o, d = route.split("-")
    return jsonable({
        "scope": "route", "route": route, "data_notes": "Fares are simulated on the real route/carrier network.",
        "summary": s,
        "lead_time_curve": _many("""SELECT lead_days, median(fare_usd) AS median_fare FROM fact_fare
                                    WHERE origin=? AND destination=? AND cabin='Economy' GROUP BY 1 ORDER BY 1""", [o, d]),
        "carriers": _many("""SELECT carrier, any_value(airline) AS airline, any_value(is_lcc) AS is_lcc,
                             median(fare_usd) AS median_fare FROM fact_fare
                             WHERE origin=? AND destination=? AND cabin='Economy' GROUP BY 1 ORDER BY 4""", [o, d]),
        "cheapest_upcoming_days": _many("""SELECT departure_date, median_fare FROM mart_route_daily
                                           WHERE route=? AND departure_date >= current_date
                                           ORDER BY median_fare LIMIT 5""", [route]),
        "deals": _many("""SELECT carrier, cabin, departure_date, fare_usd, predicted_fare, pct_vs_expected
                          FROM mart_fare_anomalies WHERE route=? AND kind='deal' ORDER BY pct_vs_expected LIMIT 5""", [route]),
        "destination_city": _one("""SELECT city, country, city_demand_index, rank FROM mart_city_demand_index
                                    WHERE city = ?""", [s.get("destination_city")]),
    })


def build(scope: str, key: str | None = None) -> dict[str, Any]:
    if scope == "country" and key:
        return country_context(key)
    if scope == "route" and key:
        return route_context(key)
    return global_context()
