"""Descriptive marts computed in DuckDB SQL (fast over millions of fare rows)."""
from __future__ import annotations

import duckdb
import numpy as np
import pandas as pd
from statsmodels.tsa.seasonal import STL


def route_summary(con: duckdb.DuckDBPyConnection) -> pd.DataFrame:
    return con.execute("""
        WITH eco AS (SELECT * FROM fact_fare WHERE cabin = 'Economy'),
        lead AS (
            SELECT origin, destination, lead_days, median(fare_usd) AS med
            FROM eco GROUP BY ALL
        ),
        best AS (
            SELECT origin, destination, arg_min(lead_days, med) AS best_lead_days,
                   min(med) AS best_lead_fare, max(med) FILTER (WHERE lead_days <= 3) AS last_minute_fare
            FROM lead GROUP BY ALL
        ),
        wk AS (
            SELECT origin, destination,
                   median(fare_usd) FILTER (WHERE dayofweek(departure_date) IN (0, 5)) /
                   median(fare_usd) FILTER (WHERE dayofweek(departure_date) IN (2, 3)) - 1 AS peak_day_premium
            FROM eco WHERE lead_days = 30 GROUP BY ALL
        ),
        cap AS (
            SELECT origin, destination, avg(daily_pax) AS pax_per_day, avg(daily_seats) AS seats_per_day,
                   avg(lf) AS avg_load_factor
            FROM (SELECT origin, destination, departure_date, sum(passengers) AS daily_pax,
                         sum(seats) AS daily_seats, sum(passengers) / sum(seats) AS lf
                  FROM fact_capacity GROUP BY ALL) GROUP BY ALL
        ),
        agg AS (
            SELECT origin, destination,
                   count(*) AS observations, median(fare_usd) AS median_fare, min(fare_usd) AS min_fare,
                   quantile_cont(fare_usd, 0.9) AS p90_fare, stddev(fare_usd) / avg(fare_usd) AS fare_cv,
                   count(DISTINCT carrier) AS carriers_simulated, avg(is_lcc::INT) AS lcc_share
            FROM eco GROUP BY ALL
        )
        SELECT r.route, r.origin, r.destination, r.o_city AS origin_city, r.d_city AS destination_city,
               r.o_iso2 AS origin_iso2, r.d_iso2 AS destination_iso2, r.o_continent AS origin_continent,
               r.d_continent AS destination_continent, r.distance_km, r.haul, r.is_domestic,
               r.is_intercontinental, r.n_carriers, r.n_lcc, r.importance,
               agg.* EXCLUDE (origin, destination), agg.median_fare / r.distance_km * 100 AS fare_per_100km,
               best.best_lead_days, best.best_lead_fare, best.last_minute_fare,
               wk.peak_day_premium, cap.pax_per_day, cap.seats_per_day, cap.avg_load_factor
        FROM sim_route r
        JOIN agg USING (origin, destination)
        LEFT JOIN best USING (origin, destination)
        LEFT JOIN wk USING (origin, destination)
        LEFT JOIN cap USING (origin, destination)
        ORDER BY pax_per_day DESC
    """).df()


def route_daily(con: duckdb.DuckDBPyConnection) -> pd.DataFrame:
    """Daily economy fare series per route (fares quoted ~30 days out = comparable)."""
    return con.execute("""
        SELECT f.origin || '-' || f.destination AS route, f.departure_date,
               median(f.fare_usd) AS median_fare, min(f.fare_usd) AS min_fare,
               any_value(f.is_holiday_window) AS holiday, sum(c.passengers) AS passengers,
               sum(c.seats) AS seats
        FROM fact_fare f
        LEFT JOIN fact_capacity c USING (origin, destination, carrier, cabin, departure_date)
        WHERE f.cabin = 'Economy' AND f.lead_days = 30
        GROUP BY ALL ORDER BY route, departure_date
    """).df()


def booking_curve(con: duckdb.DuckDBPyConnection) -> pd.DataFrame:
    """Fare index vs lead time, per haul and carrier type (100 = cheapest lead time)."""
    df = con.execute("""
        SELECT r.haul, CASE WHEN f.is_lcc THEN 'Low-cost' ELSE 'Full-service' END AS carrier_type,
               f.lead_days, median(f.fare_usd) AS median_fare, count(*) AS n
        FROM fact_fare f JOIN sim_route r USING (origin, destination)
        WHERE f.cabin = 'Economy' GROUP BY ALL
    """).df()
    df["fare_index"] = 100 * df["median_fare"] / df.groupby(["haul", "carrier_type"])["median_fare"].transform("min")
    return df.sort_values(["haul", "carrier_type", "lead_days"]).reset_index(drop=True)


def market_daily(con: duckdb.DuckDBPyConnection) -> pd.DataFrame:
    """Global & per-destination-continent daily fare index + STL decomposition (weekly period)."""
    df = con.execute("""
        WITH base AS (
            SELECT r.d_continent AS continent, f.departure_date, f.origin, f.destination,
                   median(f.fare_usd) AS fare
            FROM fact_fare f JOIN sim_route r USING (origin, destination)
            WHERE f.cabin = 'Economy' AND f.lead_days = 30 GROUP BY ALL
        ),
        norm AS (  -- index each route to its own mean so expensive routes don't dominate
            SELECT *, fare / avg(fare) OVER (PARTITION BY origin, destination) * 100 AS idx FROM base
        )
        SELECT continent, departure_date, avg(idx) AS fare_index FROM norm GROUP BY ALL
        UNION ALL
        SELECT 'World', departure_date, avg(idx) FROM norm GROUP BY ALL
    """).df().sort_values(["continent", "departure_date"])
    out = []
    for cont, g in df.groupby("continent"):
        g = g.set_index("departure_date").asfreq("D")
        y = g["fare_index"].interpolate()
        if len(y) >= 21:
            res = STL(y, period=7, robust=True).fit()
            g["trend"], g["weekly"], g["residual"] = res.trend, res.seasonal, res.resid
        g["continent"] = cont
        out.append(g.reset_index())
    return pd.concat(out, ignore_index=True)


def dow_effect(con: duckdb.DuckDBPyConnection) -> pd.DataFrame:
    df = con.execute("""
        WITH b AS (
            SELECT origin, destination, dayofweek(departure_date) AS dow, fare_usd,
                   avg(fare_usd) OVER (PARTITION BY origin, destination) AS route_avg
            FROM fact_fare WHERE cabin = 'Economy' AND lead_days = 30
        )
        SELECT dow, avg(fare_usd / route_avg) * 100 AS fare_index FROM b GROUP BY dow ORDER BY dow
    """).df()
    names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]  # duckdb: 0 = Sunday
    df["day"] = df["dow"].map(lambda d: names[int(d)])
    return df


def carrier_summary(con: duckdb.DuckDBPyConnection) -> pd.DataFrame:
    return con.execute("""
        SELECT f.carrier, any_value(f.airline) AS airline, any_value(f.is_lcc) AS is_lcc,
               count(DISTINCT f.origin || f.destination) AS routes,
               median(f.fare_usd / r.distance_km * 100) FILTER (WHERE f.cabin = 'Economy') AS fare_per_100km,
               median(f.fare_usd) FILTER (WHERE f.cabin = 'Economy') AS median_economy_fare,
               avg(f.load_factor) FILTER (WHERE f.lead_days = 1) AS final_load_factor,
               any_value(a.country) AS home_country
        FROM fact_fare f JOIN sim_route r USING (origin, destination)
        LEFT JOIN (SELECT iata, any_value(country) AS country FROM dim_airline WHERE active GROUP BY iata) a
               ON a.iata = f.carrier
        GROUP BY f.carrier ORDER BY routes DESC
    """).df()


def holiday_calendar_effect(con: duckdb.DuckDBPyConnection) -> pd.DataFrame:
    return con.execute("""
        SELECT r.d_continent AS continent, f.is_holiday_window,
               median(f.fare_usd / r.distance_km * 100) AS fare_per_100km, count(*) AS n
        FROM fact_fare f JOIN sim_route r USING (origin, destination)
        WHERE f.cabin = 'Economy' AND f.lead_days = 30 GROUP BY ALL ORDER BY 1, 2
    """).df()


def add_route_volatility_rank(summary: pd.DataFrame) -> pd.DataFrame:
    summary = summary.copy()
    summary["volatility_rank"] = summary["fare_cv"].rank(pct=True).round(3)
    summary["savings_vs_last_minute"] = np.where(
        summary["last_minute_fare"] > 0, 1 - summary["best_lead_fare"] / summary["last_minute_fare"], np.nan)
    return summary
