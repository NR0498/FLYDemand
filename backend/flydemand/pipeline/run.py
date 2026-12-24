"""Pipeline orchestrator:  extract -> transform -> simulate -> load -> analytics.

    python -m flydemand.pipeline.run                # full run
    python -m flydemand.pipeline.run --force        # re-download raw sources
    python -m flydemand.pipeline.run --routes 800   # larger simulation
    python -m flydemand.pipeline.run --skip-analytics
"""
from __future__ import annotations

import argparse
import logging
import time
from datetime import datetime, timezone

import pandas as pd

from ..config import settings
from ..warehouse import connect, new_build_path, publish, write_table
from . import extract, simulate, transform

log = logging.getLogger("flydemand.pipeline")


def run(force: bool = False, n_routes: int | None = None, n_days: int | None = None,
        skip_analytics: bool = False) -> dict:
    t0 = time.perf_counter()
    started = datetime.now(timezone.utc)
    timings: dict[str, float] = {}
    dq = transform.DQ()

    def step(name: str, t: float) -> float:
        timings[name] = round(time.perf_counter() - t, 2)
        log.info("step %-10s %6.2fs", name, timings[name])
        return time.perf_counter()

    t = time.perf_counter()
    raw = extract.extract_all(force=force)
    t = step("extract", t)

    countries = transform.build_countries(raw, dq)
    airports = transform.build_airports(raw, countries, dq)
    airlines = transform.build_airlines(raw, dq)
    route_carriers, routes = transform.build_routes(raw, airports, airlines, dq)
    indicators = transform.build_country_indicators(raw, countries, dq)
    t = step("transform", t)

    sel = simulate.select_routes(routes, n_routes or settings.sim_routes)
    fares, capacity = simulate.simulate_fares(sel, route_carriers, countries, n_days or settings.sim_days,
                                              settings.sim_seed)
    dq.check("fares", "rows", len(fares), len(fares) > 10_000)
    dq.check("fares", "non_positive_fares", (fares["fare_usd"] <= 0).sum(), (fares["fare_usd"] <= 0).sum() == 0)
    dq.check("fares", "countries_covered", fares["origin"].map(airports.set_index("iata")["iso2"]).nunique(),
             True)
    t = step("simulate", t)

    tables = {
        "dim_country": countries, "dim_airport": airports, "dim_airline": airlines,
        "fact_route_carrier": route_carriers, "dim_route": routes, "fact_country_year": indicators,
        "sim_route": sel, "fact_fare": fares, "fact_capacity": capacity,
    }
    # Build a new versioned warehouse and publish it at the end, so a running API never
    # reads a half-built one. pipeline_runs history is carried over from the live file.
    live = settings.warehouse_path
    build = new_build_path()
    history = pd.DataFrame()
    if live.exists():
        try:
            with connect(read_only=True, path=live) as con:
                history = con.execute("SELECT * FROM pipeline_runs").df()
        except Exception:  # noqa: BLE001 - first run / old schema
            pass
    with connect(path=build) as con:
        if len(history):
            write_table(con, "pipeline_runs", history)
        for name, df in tables.items():
            write_table(con, name, df)
        write_table(con, "dq_report", dq.frame())
    t = step("load", t)

    if not skip_analytics:
        from ..analytics.run import run_all
        run_all(path=build)
        t = step("analytics", t)

    summary = {
        "started_at": started.isoformat(), "duration_s": round(time.perf_counter() - t0, 2),
        "rows": {k: int(len(v)) for k, v in tables.items()},
        "dq_passed": int(dq.frame()["passed"].sum()), "dq_total": int(len(dq.frame())),
        "timings": timings,
    }
    with connect(path=build) as con:
        run_row = pd.DataFrame([{"started_at": started, "duration_s": summary["duration_s"],
                                 "fare_rows": len(fares), "routes": len(sel),
                                 "dq_passed": summary["dq_passed"], "dq_total": summary["dq_total"]}])
        con.register("_r", run_row)
        con.execute("CREATE TABLE IF NOT EXISTS pipeline_runs AS SELECT * FROM _r WHERE 1=0")
        con.execute("INSERT INTO pipeline_runs SELECT * FROM _r")
    publish(build)
    log.info("Pipeline finished in %.1fs - DQ %d/%d passed", summary["duration_s"], summary["dq_passed"],
             summary["dq_total"])
    return summary


def main() -> None:
    p = argparse.ArgumentParser(description="FLYDemand data pipeline")
    p.add_argument("--force", action="store_true", help="re-download raw sources")
    p.add_argument("--routes", type=int, help="number of routes to simulate")
    p.add_argument("--days", type=int, help="number of departure days to simulate")
    p.add_argument("--skip-analytics", action="store_true")
    a = p.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)-7s %(name)s: %(message)s")
    run(force=a.force, n_routes=a.routes, n_days=a.days, skip_analytics=a.skip_analytics)


if __name__ == "__main__":
    main()
