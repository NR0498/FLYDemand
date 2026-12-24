"""Analytics chatbot: an LLM agent that answers questions by querying the warehouse.

Tools exposed to the model:
  * run_sql        - read-only SQL over documented mart tables (sandboxed DuckDB)
  * get_context    - curated fact packs for global / country / route scopes
"""
from __future__ import annotations

import json
import logging
import re
from typing import Any

from ..config import settings
from ..warehouse import query_df, to_records
from . import context as ctx
from . import llm

log = logging.getLogger(__name__)

MAX_TOOL_ROUNDS = 5
MAX_ROWS = 50

SCHEMA_DOC = """Tables (DuckDB SQL). Fractions are 0-1. Fares in USD.
- mart_route_summary(route 'SYD-MEL', origin, destination, origin_city, destination_city, origin_iso2, destination_iso2,
  origin_continent, destination_continent, distance_km, haul short|medium|long, is_domestic, n_carriers, n_lcc,
  median_fare, min_fare, p90_fare, fare_cv, fare_per_100km, best_lead_days, best_lead_fare, last_minute_fare,
  savings_vs_last_minute, peak_day_premium, pax_per_day, seats_per_day, avg_load_factor, segment)   [simulated fares]
- mart_route_daily(route, departure_date, median_fare, min_fare, holiday, passengers, seats)       [simulated]
- mart_booking_curve(haul, carrier_type, lead_days, median_fare, fare_index)                        [simulated]
- mart_fare_anomalies(route, carrier, airline, cabin, search_date, departure_date, lead_days, fare_usd, predicted_fare,
  pct_vs_expected, kind deal|price_spike)                                                           [simulated]
- mart_carrier(carrier, airline, is_lcc, routes, fare_per_100km, median_economy_fare, home_country)
- mart_country_demand_index(iso2, iso3, country, continent_name, demand_index 0-100, rank, tier, tourism_arrivals,
  tourism_cagr_to_2030, air_passengers, air_recovery_vs_2019, air_cagr_to_2030, spend_per_visitor_usd,
  gdp_per_capita_usd, population, connectivity_score)                                               [REAL]
- mart_city_demand_index(city, iso2, country, continent, iatas, city_demand_index, rank, inbound_routes,
  intl_countries_served)                                                                            [REAL]
- mart_airport_network(iata, name, city, iso2, country, continent, pagerank, betweenness, destinations,
  intl_countries_served, hub_score, global_rank)                                                    [REAL]
- mart_country_connectivity(iso2, routes, international_routes, countries_reached, airlines, lcc_route_share)  [REAL]
- mart_forecast(iso3, indicator air_passengers|tourism_arrivals, year, actual, forecast, lower, upper)   [REAL + ETS]
- mart_forecast_quality(iso3, indicator, basis, last_actual_year, last_actual, recovery_vs_2019, forecast_2030,
  cagr_to_2030, backtest_mape)
- fact_country_year(iso3, iso2, country, year, air_passengers, air_departures, tourism_arrivals,
  tourism_receipts_usd, gdp_per_capita_usd, population)                                             [REAL World Bank]
- dim_airport(iata, name, city, iso2, country, continent, lat, lon); dim_country(iso2, iso3, country, continent_name)
- dim_route(route, origin, destination, distance_km, n_carriers, is_domestic, o_iso2, d_iso2) - all 35k real routes
- mart_stat_tests(test, question, method, effect, p_value, significant, data)
Use ISO2 codes for countries (AU, US, GB, IN, JP...). Always add LIMIT."""

SYSTEM = f"""You are FLYDemand Copilot, an expert airline-market and travel-demand analyst.
Answer questions using the tools to fetch real numbers from the warehouse. Prefer one precise SQL query.
Rules: never invent numbers; say when fares are modelled/simulated; express fractions as percentages;
keep answers concise (use short bullet lists / small markdown tables); suggest a follow-up question when useful.
If a query fails, read the error, fix the SQL and retry.
Ranking growth rates: exclude tiny bases (e.g. tourism_arrivals > 1000000, air_passengers > 1000000) unless
the user asks otherwise, and mention the filter. Show every row you retrieved when presenting a table.
Sources you may cite: World Bank Open Data, OpenFlights, OurAirports, and the FLYDemand fare model - nothing else.

{SCHEMA_DOC}"""

TOOLS = [
    {"type": "function", "function": {
        "name": "run_sql",
        "description": "Run ONE read-only DuckDB SELECT query over the analytics tables. Returns up to 50 rows.",
        "parameters": {"type": "object", "properties": {"sql": {"type": "string"}}, "required": ["sql"]}}},
    {"type": "function", "function": {
        "name": "get_context",
        "description": "Curated fact pack. scope=global, or scope=country with key=ISO2, or scope=route with key like 'LHR-JFK'.",
        "parameters": {"type": "object", "properties": {
            "scope": {"type": "string", "enum": ["global", "country", "route"]},
            "key": {"type": "string"}}, "required": ["scope"]}}},
]

_FORBIDDEN = re.compile(
    r"\b(insert|update|delete|drop|create|alter|attach|detach|copy|export|import|install|load|pragma|set|call|"
    r"checkpoint|vacuum|read_csv\w*|read_parquet|read_json\w*|read_text|read_blob|glob|httpfs)\b", re.I)


def safe_sql(sql: str) -> list[dict]:
    sql = sql.strip().rstrip(";").strip()
    if ";" in sql:
        raise ValueError("Only a single statement is allowed.")
    if not re.match(r"^(select|with)\b", sql, re.I):
        raise ValueError("Only SELECT / WITH queries are allowed.")
    if _FORBIDDEN.search(sql):
        raise ValueError("Query uses a forbidden keyword or function.")
    # The shared reader is read-only, has external access disabled and its config locked.
    return to_records(query_df(f"SELECT * FROM ({sql}) AS q LIMIT {MAX_ROWS}"))


def _run_tool(name: str, args: dict) -> Any:
    try:
        if name == "run_sql":
            return {"rows": safe_sql(args.get("sql", ""))}
        if name == "get_context":
            return ctx.build(args.get("scope", "global"), args.get("key"))
        return {"error": f"unknown tool {name}"}
    except KeyError as e:
        return {"error": f"not found: {e}"}
    except Exception as e:  # noqa: BLE001 - feed errors back so the model can self-correct
        return {"error": f"{type(e).__name__}: {e}"}


def _offline_answer(question: str) -> str:
    """Helpful answer without an LLM: detect a route / country and summarise its facts."""
    q = question.upper()
    m = re.search(r"\b([A-Z]{3})\s*(?:-|TO|→|>)\s*([A-Z]{3})\b", q)
    if m:
        try:
            s = ctx.route_context(f"{m.group(1)}-{m.group(2)}")["summary"]
            return (f"**{s['route']}** ({s['origin_city']} → {s['destination_city']}, {s['distance_km']:.0f} km)\n"
                    f"- Median modelled economy fare: **${s['median_fare']:.0f}**\n"
                    f"- Best time to book: ~**{s['best_lead_days']} days** ahead "
                    f"(saves {100 * s['savings_vs_last_minute']:.0f}% vs last-minute)\n"
                    f"- {s['n_carriers']} carriers · segment: {s.get('segment')}\n\n"
                    "_AI chat is offline (no LLM key) - showing computed facts._")
        except KeyError:
            pass
    top = safe_sql("SELECT country, round(demand_index) AS idx, tier FROM mart_country_demand_index ORDER BY rank LIMIT 5")
    lines = "\n".join(f"- {r['country']}: {r['idx']:.0f}/100 ({r['tier']})" for r in top)
    return ("The AI copilot is unavailable right now (no LLM key configured, or the provider is busy).\n\n"
            f"Meanwhile, the top destination markets by Demand Index are:\n{lines}\n\n"
            "Tip: ask about a route like `LHR-JFK` to get its computed fare facts offline.")


def answer(question: str, history: list[dict] | None = None) -> dict:
    trace: list[dict] = []
    if not settings.llm_enabled:
        return {"answer": _offline_answer(question), "source": "offline", "tool_calls": trace}

    messages: list[dict] = [{"role": "system", "content": SYSTEM}]
    for h in (history or [])[-10:]:
        if h.get("role") in ("user", "assistant") and h.get("content"):
            messages.append({"role": h["role"], "content": str(h["content"])[:4000]})
    messages.append({"role": "user", "content": question})

    try:
        for _ in range(MAX_TOOL_ROUNDS):
            resp = llm.chat(messages, tools=TOOLS, temperature=0.2)
            msg = resp.choices[0].message
            if not msg.tool_calls:
                return {"answer": msg.content or "", "source": "llm", "model": getattr(resp, "model_used", None),
                        "tool_calls": trace}
            messages.append({"role": "assistant", "content": msg.content or "",
                             "tool_calls": [tc.model_dump() for tc in msg.tool_calls]})
            for tc in msg.tool_calls:
                try:
                    args = json.loads(tc.function.arguments or "{}")
                except json.JSONDecodeError:
                    args = {}
                result = _run_tool(tc.function.name, args)
                trace.append({"tool": tc.function.name, "args": args,
                              "ok": not (isinstance(result, dict) and "error" in result)})
                messages.append({"role": "tool", "tool_call_id": tc.id,
                                 "content": json.dumps(result, default=str)[:12000]})
        # ran out of tool rounds: ask for a final answer without tools
        resp = llm.chat(messages + [{"role": "user", "content": "Give your best final answer now."}])
        return {"answer": resp.choices[0].message.content or "", "source": "llm", "tool_calls": trace}
    except Exception as e:  # noqa: BLE001
        log.warning("chat failed: %s", e)
        return {"answer": _offline_answer(question), "source": "offline", "error": type(e).__name__,
                "tool_calls": trace}
