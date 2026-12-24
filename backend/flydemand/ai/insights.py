"""AI-generated market insights with caching and a deterministic, data-driven fallback.

Cache key = hash(scope, key, context). When the pipeline refreshes the data the context
changes, so stale insights are never served. Cache lives in a small SQLite file so it
never contends with the DuckDB warehouse lock.
"""
from __future__ import annotations

import hashlib
import json
import logging
import sqlite3
from datetime import datetime, timedelta, timezone
from typing import Any

from ..config import settings
from . import context as ctx
from . import llm

log = logging.getLogger(__name__)

SYSTEM = """You are a senior aviation & travel-market analyst. You write for three audiences:
travellers (when/where to fly cheaply), hospitality businesses such as hostels and hotels
(where demand is strong and growing), and airline/route planners.

Rules:
- Use ONLY the numbers in the provided context. Never invent figures. Quote numbers with units.
- Fractions in the context (e.g. 0.172) are ratios: present them as percentages (17.2%).
- The context says which data is REAL and which is SIMULATED. When an insight relies on simulated
  fares, say "modelled" fares. Statistical tests have p-values; only call an effect significant if p < 0.05.
- Round large numbers for readers (5.98 billion, 31.4 million, $1,240), never raw decimals.
- Be specific and actionable, no filler.
Return ONLY valid JSON matching this schema:
{"headline": str,
 "summary": str (2-3 sentences),
 "insights": [{"title": str, "category": "demand"|"pricing"|"seasonality"|"network"|"forecast"|"risk",
               "detail": str, "metric": str (key number), "confidence": "high"|"medium"|"low"}]  (5-7 items),
 "recommendations": [{"audience": "travellers"|"hospitality"|"airlines", "action": str, "rationale": str}] (3-6 items),
 "watch_outs": [str] (1-3 items)}"""


def _db() -> sqlite3.Connection:
    settings.data_dir.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(settings.data_dir / "ai_cache.sqlite")
    con.execute("""CREATE TABLE IF NOT EXISTS insight_cache (
        cache_key TEXT PRIMARY KEY, scope TEXT, key TEXT, payload TEXT, created_at TEXT)""")
    return con


def _hash(scope: str, key: str | None, context: dict) -> str:
    raw = json.dumps({"s": scope, "k": key, "c": context, "m": settings.llm_provider, "p": SYSTEM},
                     sort_keys=True, default=str)
    return hashlib.sha256(raw.encode()).hexdigest()[:32]


def _cached(cache_key: str) -> dict | None:
    with _db() as con:
        row = con.execute("SELECT payload, created_at FROM insight_cache WHERE cache_key=?", [cache_key]).fetchone()
    if not row:
        return None
    created = datetime.fromisoformat(row[1])
    if datetime.now(timezone.utc) - created > timedelta(hours=settings.insights_ttl_hours):
        return None
    return json.loads(row[0])


def _store(cache_key: str, scope: str, key: str | None, payload: dict) -> None:
    with _db() as con:
        con.execute("INSERT OR REPLACE INTO insight_cache VALUES (?,?,?,?,?)",
                    [cache_key, scope, key, json.dumps(payload), datetime.now(timezone.utc).isoformat()])


def _pct(x: Any, digits: int = 1) -> str:
    return "n/a" if x is None else f"{100 * float(x):.{digits}f}%"


# --------------------------------------------------------------------------- fallback
def rule_based(context: dict) -> dict:
    """Deterministic insights computed straight from the analytics (no LLM needed)."""
    scope = context.get("scope")
    ins: list[dict] = []
    recs: list[dict] = []
    if scope == "global":
        k = context["kpis"]
        tests = {t["test"]: t for t in context["statistical_tests"]}
        top = context["top_destination_countries"][:5]
        grow = context["fastest_growing_tourism"][:3]
        wf = {f["indicator"]: f for f in context["world_forecast"]}
        ins.append({"title": "Book ahead, not last-minute", "category": "pricing",
                    "detail": f"Across {k['routes']} modelled routes the cheapest booking window is typically "
                              f"~{k['typical_best_lead_days']:.0f} days out, saving {_pct(k['typical_saving_booking_early'])} "
                              "vs. booking within 3 days.", "metric": _pct(k["typical_saving_booking_early"]),
                    "confidence": "medium"})
        if "peak_vs_midweek" in tests:
            t = tests["peak_vs_midweek"]
            ins.append({"title": "Fly mid-week", "category": "seasonality",
                        "detail": f"Friday/Sunday departures carry a {_pct(t['effect'])} premium over Tue/Wed "
                                  f"(Welch t-test, p={t['p_value']:.1e}).", "metric": _pct(t["effect"]),
                        "confidence": "high" if t["significant"] else "low"})
        if "lcc_vs_fsc" in tests:
            t = tests["lcc_vs_fsc"]
            ins.append({"title": "Low-cost carriers undercut per km", "category": "pricing",
                        "detail": f"Median fare per 100 km is {_pct(abs(t['effect']))} lower on low-cost carriers.",
                        "metric": _pct(t["effect"]), "confidence": "high" if t["significant"] else "low"})
        if top:
            ins.append({"title": "Strongest destination markets", "category": "demand",
                        "detail": "Highest Destination Demand Index (real World Bank + network data): "
                                  + ", ".join(f"{c['country']} ({c['demand_index']:.0f})" for c in top) + ".",
                        "metric": f"{top[0]['demand_index']:.0f}/100", "confidence": "high"})
        if grow:
            ins.append({"title": "Fastest-growing tourism markets", "category": "forecast",
                        "detail": "Forecast tourism-arrival CAGR to 2030: "
                                  + ", ".join(f"{c['country']} {_pct(c['tourism_cagr_to_2030'])}" for c in grow) + ".",
                        "metric": _pct(grow[0]["tourism_cagr_to_2030"]), "confidence": "medium"})
        if "air_passengers" in wf:
            f = wf["air_passengers"]
            ins.append({"title": "Global air travel outlook", "category": "forecast",
                        "detail": f"World air passengers were at {_pct(f['recovery_vs_2019'], 0)} of 2019 in "
                                  f"{f['last_actual_year']}; ETS projects {_pct(f['cagr_to_2030'])}/yr to 2030 "
                                  f"(backtest MAPE {_pct(f['backtest_mape'])}).",
                        "metric": _pct(f["cagr_to_2030"]), "confidence": "medium"})
        recs = [
            {"audience": "travellers", "action": f"Book ~{k['typical_best_lead_days']:.0f} days ahead and prefer Tue/Wed departures.",
             "rationale": "Lead-time and day-of-week effects are the largest controllable fare drivers."},
            {"audience": "hospitality", "action": "Prioritise expansion in: " + ", ".join(c["country"] for c in top[:3]) + ".",
             "rationale": "Top Destination Demand Index scores combine scale, growth, connectivity and visitor spend."},
            {"audience": "airlines", "action": "Review thin long-haul routes with spare capacity for frequency or pricing changes.",
             "rationale": "Route segmentation isolates long-haul markets with lower load factors."},
        ]
        headline = f"Global demand is {_pct(wf.get('air_passengers', {}).get('recovery_vs_2019'), 0)} of 2019, and booking early saves about {_pct(k['typical_saving_booking_early'], 0)}"
        summary = (f"{k['routes']} routes across {k['origin_countries']} origin countries analysed. "
                   "Distance and cabin set the base price; lead time, weekday and holidays move it.")
    elif scope == "country":
        p = context.get("profile", {})
        name = context.get("country")
        for f in context.get("forecasts", []):
            ins.append({"title": f"{f['indicator'].replace('_', ' ').title()} outlook", "category": "forecast",
                        "detail": f"Last actual {f['last_actual']:,.0f} ({f['last_actual_year']}); forecast "
                                  f"{_pct(f['cagr_to_2030'])}/yr to 2030 ({f['basis']}).",
                        "metric": _pct(f["cagr_to_2030"]), "confidence": "medium"})
        if p.get("demand_index") is not None:
            ins.append({"title": "Destination Demand Index", "category": "demand",
                        "detail": f"{name} ranks #{p['rank']} globally ({p['tier']}), score {p['demand_index']:.0f}/100.",
                        "metric": f"{p['demand_index']:.0f}/100", "confidence": "high"})
        hubs = context.get("top_hubs", [])
        if hubs:
            ins.append({"title": "Gateway airports", "category": "network",
                        "detail": ", ".join(f"{h['iata']} ({h['destinations']} destinations)" for h in hubs[:3]),
                        "metric": str(hubs[0]["destinations"]), "confidence": "high"})
        headline = f"{name}: travel demand profile"
        summary = f"Real World Bank indicators and route-network data for {name}."
        recs = [{"audience": "hospitality", "action": f"Focus on cities near {hubs[0]['city'] if hubs else 'the main hub'}.",
                 "rationale": "Hub airports concentrate inbound connectivity."}]
    else:
        s = context["summary"]
        ins.append({"title": "Best time to book", "category": "pricing",
                    "detail": f"Cheapest median economy fare at ~{s['best_lead_days']} days out (${s['best_lead_fare']:.0f}) "
                              f"vs ${s['last_minute_fare']:.0f} last-minute.", "metric": _pct(s["savings_vs_last_minute"]),
                    "confidence": "medium"})
        ins.append({"title": "Market structure", "category": "network",
                    "detail": f"{s['n_carriers']} operating carriers, {s['distance_km']:.0f} km, segment '{s.get('segment')}'.",
                    "metric": f"{s['n_carriers']} carriers", "confidence": "high"})
        days = context.get("cheapest_upcoming_days", [])
        if days:
            ins.append({"title": "Cheapest upcoming departures", "category": "seasonality",
                        "detail": ", ".join(f"{d['departure_date'][:10]} (${d['median_fare']:.0f})" for d in days[:3]),
                        "metric": f"${days[0]['median_fare']:.0f}", "confidence": "medium"})
        headline = f"{context['route']}: book ~{s['best_lead_days']} days ahead to save {_pct(s['savings_vs_last_minute'], 0)}"
        summary = f"{s['origin_city']} to {s['destination_city']}, modelled fares on the real carrier network."
        recs = [{"audience": "travellers", "action": f"Book around {s['best_lead_days']} days before departure.",
                 "rationale": "Minimum of the route's lead-time curve."}]
    return {"headline": headline, "summary": summary, "insights": ins, "recommendations": recs,
            "watch_outs": ["Fares are simulated; treat price levels as indicative, not quotes."]}


# --------------------------------------------------------------------------- schema coercion
def _text(v: Any) -> str:
    """Flatten whatever the model produced (str / number / dict / list) into display text."""
    if v is None:
        return ""
    if isinstance(v, str):
        return v.strip()
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, dict):
        return " - ".join(t for t in (_text(x) for x in v.values()) if t)
    if isinstance(v, (list, tuple)):
        return "; ".join(t for t in (_text(x) for x in v) if t)
    return str(v)


def _list(v: Any) -> list:
    if v is None:
        return []
    if isinstance(v, dict):  # e.g. {"watch_outs": [...]} nested one level too deep
        inner = [x for x in v.values() if isinstance(x, list)]
        return inner[0] if len(inner) == 1 else [v]
    return v if isinstance(v, list) else [v]


AUDIENCES = {"travellers", "hospitality", "airlines"}
CATEGORIES = {"demand", "pricing", "seasonality", "network", "forecast", "risk"}


def normalize(payload: Any) -> dict:
    """Coerce an LLM reply into exactly the schema the UI renders. Free models drift from the
    requested JSON shape; one stray object must never reach the browser as a React child."""
    p = payload if isinstance(payload, dict) else {}
    insights = []
    for i in _list(p.get("insights")):
        if not isinstance(i, dict):
            i = {"detail": i}
        cat = _text(i.get("category")).lower()
        conf = _text(i.get("confidence")).lower()
        item = {"title": _text(i.get("title")) or "Insight", "category": cat if cat in CATEGORIES else "demand",
                "detail": _text(i.get("detail")), "metric": _text(i.get("metric")),
                "confidence": conf if conf in {"high", "medium", "low"} else "medium"}
        if item["detail"] or item["metric"]:
            insights.append(item)
    recs = []
    for r in _list(p.get("recommendations")):
        if not isinstance(r, dict):
            r = {"action": r}
        aud = _text(r.get("audience")).lower()
        rec = {"audience": aud if aud in AUDIENCES else "travellers", "action": _text(r.get("action")),
               "rationale": _text(r.get("rationale"))}
        if rec["action"]:
            recs.append(rec)
    watch = [t for t in (_text(w) for w in _list(p.get("watch_outs"))) if t]
    return {"headline": _text(p.get("headline")) or "Market insights", "summary": _text(p.get("summary")),
            "insights": insights[:8], "recommendations": recs[:6], "watch_outs": watch[:4]}


def _cached_valid(hit: dict) -> dict:
    """Re-normalise cached payloads too (entries written before validation existed)."""
    meta = {k: hit[k] for k in ("scope", "key", "generated_at", "source", "model", "provider") if k in hit}
    return {**normalize(hit), **meta}


# --------------------------------------------------------------------------- public
def generate(scope: str = "global", key: str | None = None, refresh: bool = False) -> dict:
    context = ctx.build(scope, key)
    cache_key = _hash(scope, key, context)
    if not refresh:
        hit = _cached(cache_key)
        if hit:
            return {**_cached_valid(hit), "cached": True}

    meta = {"scope": scope, "key": key, "generated_at": datetime.now(timezone.utc).isoformat()}
    try:
        resp = llm.chat([
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": "Context (JSON):\n" + json.dumps(context, default=str)},
        ], json_mode=True, temperature=0.4)
        payload = normalize(llm.parse_json(resp.choices[0].message.content or ""))
        if not payload["insights"]:
            raise ValueError("LLM reply had no usable insights")
        result = {**payload, **meta, "source": "llm", "model": getattr(resp, "model_used", None),
                  "provider": settings.llm_provider}
        _store(cache_key, scope, key, result)
        return {**result, "cached": False}
    except llm.LLMUnavailable as e:
        reason = str(e)
    except Exception as e:  # noqa: BLE001 - provider errors, bad JSON, rate limits
        log.warning("LLM insight generation failed, using rule-based fallback: %s", e)
        reason = f"LLM error: {type(e).__name__}"
    return {**rule_based(context), **meta, "source": "rules", "fallback_reason": reason, "cached": False}
