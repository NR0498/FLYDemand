"""Run every analytics job and persist results as `mart_*` tables + `analytics_meta`."""
from __future__ import annotations

import json
import logging
import time
from datetime import datetime, timezone

import pandas as pd

from ..config import settings
from ..warehouse import connect, jsonable, write_table
from . import demand_index, descriptive, forecasting, ml, network, stats_tests

log = logging.getLogger("flydemand.analytics")


def run_all(path=None) -> dict:
    """path: warehouse file to read/write (defaults to the live warehouse)."""
    meta: dict = {"generated_at": datetime.now(timezone.utc).isoformat(), "timings": {}}

    def timed(name, fn, *a, **kw):
        t = time.perf_counter()
        res = fn(*a, **kw)
        meta["timings"][name] = round(time.perf_counter() - t, 2)
        log.info("analytics %-22s %6.2fs", name, meta["timings"][name])
        return res

    with connect(path=path) as con:
        routes = con.execute("SELECT * FROM dim_route").df()
        airports = con.execute("SELECT * FROM dim_airport").df()
        countries = con.execute("SELECT * FROM dim_country").df()
        route_carriers = con.execute("SELECT * FROM fact_route_carrier").df()
        panel = con.execute("SELECT * FROM fact_country_year").df()

        marts: dict[str, pd.DataFrame] = {}
        summary = timed("route_summary", descriptive.route_summary, con)
        summary = descriptive.add_route_volatility_rank(summary)
        marts["mart_route_daily"] = timed("route_daily", descriptive.route_daily, con)
        marts["mart_booking_curve"] = timed("booking_curve", descriptive.booking_curve, con)
        marts["mart_market_daily"] = timed("market_daily_stl", descriptive.market_daily, con)
        marts["mart_dow_effect"] = timed("dow_effect", descriptive.dow_effect, con)
        marts["mart_carrier"] = timed("carrier_summary", descriptive.carrier_summary, con)
        marts["mart_holiday_effect"] = timed("holiday_effect", descriptive.holiday_calendar_effect, con)

        net = timed("network_centrality", network.airport_network, routes, airports)
        marts["mart_airport_network"] = net
        conn = timed("country_connectivity", network.country_connectivity, routes, route_carriers, airports)
        marts["mart_country_connectivity"] = conn
        marts["mart_continent_flows"] = network.continent_flows(routes)
        marts["mart_degree_distribution"] = network.degree_distribution(net)

        fc_series, fc_quality = timed("forecasting_ets", forecasting.country_forecasts, panel)
        marts["mart_forecast"] = fc_series
        marts["mart_forecast_quality"] = fc_quality

        marts["mart_stat_tests"] = timed("stat_tests", stats_tests.run_tests, con, panel)

        model, importance, model_metrics = timed("fare_model", ml.train_fare_model, con, settings.data_dir / "models")
        marts["mart_fare_drivers"] = importance
        marts["mart_lead_pdp"] = ml.partial_dependence_lead(model, con)
        anomalies, anomaly_metrics = timed("anomalies", ml.detect_anomalies, con, model)
        marts["mart_fare_anomalies"] = anomalies.head(5000)

        seg, seg_profile, seg_meta = timed("segmentation", ml.segment_routes, summary)
        summary = summary.merge(seg, on="route", how="left")
        marts["mart_route_summary"] = summary
        marts["mart_segment_profile"] = seg_profile

        cidx = timed("country_demand_index", demand_index.country_index, panel, fc_quality, conn, countries)
        marts["mart_country_demand_index"] = cidx
        marts["mart_city_demand_index"] = demand_index.city_index(net, cidx, summary)

        meta["models"] = {"fare_model": model_metrics, "anomaly_detector": anomaly_metrics, "segmentation": seg_meta,
                          "forecast_median_backtest_mape": float(fc_quality["backtest_mape"].median())}
        meta["mart_rows"] = {k: int(len(v)) for k, v in marts.items()}
        for name, df in marts.items():
            write_table(con, name, df)
        con.execute("CREATE OR REPLACE TABLE analytics_meta (payload JSON)")
        con.execute("INSERT INTO analytics_meta VALUES (?)", [json.dumps(jsonable(meta))])
        # AI insight cache is keyed by a hash of the data context, so it self-invalidates.
    log.info("Analytics complete: %d marts", len(marts))
    return meta


def rerun_on_copy() -> dict:
    """Re-run analytics only: copy the live warehouse to a new version, update it, publish."""
    import shutil

    from ..warehouse import new_build_path, publish
    build = new_build_path()
    shutil.copyfile(settings.warehouse_path, build)
    meta = run_all(path=build)
    publish(build)
    return meta


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)-7s %(name)s: %(message)s")
    rerun_on_copy()
