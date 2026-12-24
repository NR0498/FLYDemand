"""SIMULATE: fare & booking observations on top of the *real* global route network.

There is no free, global, redistributable airfare feed, so fares are produced by a
transparent, parameterised market model. Every structural input is real:

* route network, carriers per route, low-cost vs full-service  (OpenFlights)
* great-circle distance, hemisphere, country                   (OurAirports)
* national income level -> price level                          (World Bank)
* public holidays in origin & destination countries             (`holidays` package)

Modelled effects (each one is something the analytics layer should be able to recover):
distance taper, carrier type, competition, cabin, hemisphere-aware seasonality,
day-of-week, holiday proximity, lead-time (booking curve), load-factor pressure,
log-normal noise and rare injected anomalies (flash sales / surges).

Every row carries ``source = 'simulated'`` so nothing downstream can mistake it for scraped data.
"""
from __future__ import annotations

import logging
from datetime import date, timedelta

import holidays as pyholidays
import numpy as np
import pandas as pd

log = logging.getLogger(__name__)

LEAD_DAYS = np.array([1, 3, 7, 14, 21, 30, 45, 60, 90, 120])
CONTINENT_QUOTA = {"EU": 0.22, "AS": 0.25, "NA": 0.19, "SA": 0.10, "AF": 0.10, "OC": 0.14}
INCOME_PRICE_LEVEL = {
    "High income": 1.00, "Upper middle income": 0.86, "Lower middle income": 0.78, "Low income": 0.85,
}
WEEKDAY_FACTOR = np.array([1.00, 0.94, 0.94, 1.02, 1.08, 0.98, 1.07])  # Mon..Sun
CABINS = {"Economy": 1.0, "Premium Economy": 1.7, "Business": 3.4}


# --------------------------------------------------------------------------- route selection
def select_routes(routes: pd.DataFrame, n_routes: int, max_per_airport: int = 6,
                  max_per_country: int | None = None) -> pd.DataFrame:
    """Pick a globally balanced sample of the most important routes."""
    deg = pd.concat([routes["origin"], routes["destination"]]).value_counts()
    r = routes[(routes["n_carriers"] > 0) & (routes["distance_km"] > 150)].copy()
    r["importance"] = (np.log1p(r["origin"].map(deg)) + np.log1p(r["destination"].map(deg))
                       + 0.6 * r["n_carriers"].clip(upper=6))
    r = r.sort_values("importance", ascending=False)

    max_per_country = max_per_country or max(4, n_routes // 40)
    picked: list[pd.DataFrame] = []
    for cont, share in CONTINENT_QUOTA.items():
        pool = r[r["o_continent"] == cont]
        # spread across airports so one mega-hub doesn't dominate a continent
        pool = pool[pool.groupby("origin").cumcount() < max_per_airport]
        pool = pool[pool.groupby("o_iso2").cumcount() < max_per_country]
        picked.append(pool.head(max(1, int(round(n_routes * share)))))
    sel = pd.concat(picked).drop_duplicates("route").head(n_routes)
    log.info("Selected %d routes across %d countries", len(sel), sel["o_iso2"].nunique())
    return sel.reset_index(drop=True)


def _offers(sel: pd.DataFrame, route_carriers: pd.DataFrame, rng: np.random.Generator) -> pd.DataFrame:
    """One row per (route, carrier, cabin) actually offered."""
    rc = route_carriers[~route_carriers["codeshare"] & route_carriers["active"]]
    rc = rc.merge(sel[["origin", "destination"]], on=["origin", "destination"])
    rc = rc.sort_values(["origin", "destination", "is_lcc", "carrier"]).groupby(["origin", "destination"]).head(4)
    # airline-specific pricing personality (stable per carrier)
    carriers = rc["carrier"].unique()
    personality = dict(zip(carriers, rng.normal(1.0, 0.06, len(carriers)).clip(0.85, 1.18)))
    rc = rc.assign(carrier_factor=rc["carrier"].map(personality))

    rc = rc.merge(sel[["origin", "destination", "distance_km"]], on=["origin", "destination"])
    rows = []
    for cabin, mult in CABINS.items():
        sub = rc.copy()
        if cabin != "Economy":
            sub = sub[~sub["is_lcc"]]
        if cabin == "Premium Economy":
            sub = sub[sub["distance_km"] > 2500]
        sub["cabin"] = cabin
        sub["cabin_factor"] = mult
        if cabin == "Business":  # short-haul business is "economy+"-like
            sub["cabin_factor"] = np.where(sub["distance_km"] < 1500, 2.2, mult)
        rows.append(sub)
    return pd.concat(rows, ignore_index=True).drop(columns=["distance_km"])


def _holiday_table(iso2s: list[str], start: date, end: date) -> pd.DataFrame:
    """(iso2, date) -> 1 if within +-2 days of a public holiday."""
    years = list(range(start.year, end.year + 1))
    out = []
    for iso2 in iso2s:
        try:
            hol = pyholidays.country_holidays(iso2, years=years)
        except (NotImplementedError, KeyError, AttributeError):
            continue
        days = set()
        for d in hol:
            for k in range(-2, 3):
                days.add(d + timedelta(days=k))
        if days:
            out.append(pd.DataFrame({"iso2": iso2, "date": pd.to_datetime(sorted(days))}))
    if not out:
        return pd.DataFrame(columns=["iso2", "date"])
    return pd.concat(out, ignore_index=True)


def _seasonality(doy: np.ndarray, lat: np.ndarray) -> np.ndarray:
    """Hemisphere-aware: northern peak ~mid July, southern peak ~mid January, Dec bump globally."""
    north = lat >= 0
    peak = np.where(north, 196, 15)
    amp = np.where(np.abs(lat) < 15, 0.05, 0.13)  # tropics are less seasonal
    s = 1 + amp * np.cos(2 * np.pi * (doy - peak) / 365.25)
    xmas = np.exp(-((doy - 358) ** 2) / (2 * 6 ** 2)) * 0.12
    return s + xmas


def simulate_fares(sel: pd.DataFrame, route_carriers: pd.DataFrame, countries: pd.DataFrame,
                   n_days: int, seed: int, today: date | None = None) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Returns (fares, capacity).

    fares    - one row per fare observation (search date x departure date x carrier x cabin)
    capacity - daily seats & expected passengers per route/carrier (demand proxy)
    """
    rng = np.random.default_rng(seed)
    today = today or date.today()
    offers = _offers(sel, route_carriers, rng)
    route_info = sel.set_index(["origin", "destination"])
    income = countries.set_index("iso2")["income_level"].to_dict()

    # Departure window: 60 days of history + the future, observed "as of today".
    dep0 = today - timedelta(days=60)
    dep_dates = pd.date_range(dep0, periods=n_days, freq="D")

    o_idx = pd.MultiIndex.from_frame(offers[["origin", "destination"]])
    ri = route_info.reindex(o_idx)
    offers = offers.assign(
        distance_km=ri["distance_km"].to_numpy(), n_carriers=ri["n_carriers"].to_numpy(),
        d_lat=ri["d_lat"].to_numpy(), o_iso2=ri["o_iso2"].to_numpy(), d_iso2=ri["d_iso2"].to_numpy(),
        importance=ri["importance"].to_numpy(),
    )
    offers["price_level"] = offers["o_iso2"].map(income).map(INCOME_PRICE_LEVEL).fillna(0.9).to_numpy()
    km = offers["distance_km"].to_numpy()
    base = 25 + 1.3 * km ** 0.70                                       # distance taper (USD)
    comp = 1.18 - 0.06 * np.minimum(offers["n_carriers"].to_numpy(), 5)  # competition
    lcc = np.where(offers["is_lcc"].to_numpy(), 0.66, 1.0)
    offers["base_fare"] = base * comp * lcc * offers["carrier_factor"] * offers["cabin_factor"] * offers["price_level"]

    # ---- capacity / demand (per offer, per departure day) ------------------------------
    imp = offers["importance"].to_numpy()
    imp_z = (imp - imp.mean()) / (imp.std() + 1e-9)
    flights_per_day = np.clip(np.round(1.5 + 1.2 * imp_z + rng.normal(0, 0.5, len(offers))), 1, 8)
    flights_per_day = np.where(offers["is_lcc"], np.maximum(1, flights_per_day - 1), flights_per_day)
    seats_per_flight = np.select([km < 1500, km < 4000], [180, 220], 300)
    cabin_share = offers["cabin"].map({"Economy": 0.82, "Premium Economy": 0.08, "Business": 0.10}).to_numpy()
    offers["seats_per_day"] = (flights_per_day * seats_per_flight * cabin_share).round()

    n_off, n_dep, n_lead = len(offers), len(dep_dates), len(LEAD_DAYS)
    log.info("Simulating %d offers x %d departure days x %d lead times = %s rows",
             n_off, n_dep, n_lead, f"{n_off * n_dep * n_lead:,}")

    # (offer, departure) grid
    oi = np.repeat(np.arange(n_off), n_dep)
    di = np.tile(np.arange(n_dep), n_off)
    dep = dep_dates[di]
    doy = dep.dayofyear.to_numpy()
    dow = dep.dayofweek.to_numpy()
    season = _seasonality(doy, offers["d_lat"].to_numpy()[oi])

    hol = _holiday_table(sorted(set(offers["o_iso2"]) | set(offers["d_iso2"])), dep_dates[0].date(),
                         dep_dates[-1].date())
    hol_keys = set(zip(hol["iso2"], hol["date"].dt.normalize()))
    o_iso = offers["o_iso2"].to_numpy()[oi]
    d_iso = offers["d_iso2"].to_numpy()[oi]
    dep_norm = dep.normalize()
    holiday = np.fromiter(((a, t) in hol_keys or (b, t) in hol_keys for a, b, t in zip(o_iso, d_iso, dep_norm)),
                          dtype=bool, count=len(oi))

    demand = season * WEEKDAY_FACTOR[dow] * np.where(holiday, 1.12, 1.0)
    demand *= np.exp(rng.normal(0, 0.05, len(oi)))
    final_lf = np.clip(0.62 + 0.9 * (demand - 1) + 0.04 * imp_z[oi], 0.40, 0.99)

    capacity = pd.DataFrame({
        "origin": offers["origin"].to_numpy()[oi], "destination": offers["destination"].to_numpy()[oi],
        "carrier": offers["carrier"].to_numpy()[oi], "cabin": offers["cabin"].to_numpy()[oi],
        "departure_date": dep, "seats": offers["seats_per_day"].to_numpy()[oi],
        "load_factor": final_lf.round(3), "is_holiday_window": holiday,
    })
    capacity["passengers"] = (capacity["seats"] * capacity["load_factor"]).round()

    # ---- fares: expand by lead time -------------------------------------------------------
    gi = np.repeat(np.arange(len(oi)), n_lead)
    lead = np.tile(LEAD_DAYS, len(oi))
    booked_frac = 1 / (1 + (lead / 30.0) ** 1.6)                      # booking curve
    lf_at_lead = final_lf[gi] * booked_frac
    lead_mult = 0.92 + 0.85 * np.exp(-lead / 9.0) + 0.0012 * np.maximum(0, lead - 55)
    pressure = 1 + 0.55 * (lf_at_lead - 0.45)
    noise = np.exp(rng.normal(0, 0.08, len(gi)))

    fare = offers["base_fare"].to_numpy()[oi][gi] * demand[gi] * lead_mult * pressure * noise
    event = np.full(len(gi), "", dtype=object)
    u = rng.random(len(gi))
    flash, surge = u < 0.004, (u >= 0.004) & (u < 0.007)
    fare = np.where(flash, fare * rng.uniform(0.40, 0.55, len(gi)), fare)
    fare = np.where(surge, fare * rng.uniform(1.7, 2.1, len(gi)), fare)
    event[flash], event[surge] = "flash_sale", "surge"

    dep_g = dep[gi]
    search_date = dep_g - pd.to_timedelta(lead, unit="D")
    seats_left = np.maximum(0, np.round(offers["seats_per_day"].to_numpy()[oi][gi] * (1 - lf_at_lead)))

    fares = pd.DataFrame({
        "search_date": search_date, "departure_date": dep_g, "lead_days": lead,
        "origin": offers["origin"].to_numpy()[oi][gi], "destination": offers["destination"].to_numpy()[oi][gi],
        "carrier": offers["carrier"].to_numpy()[oi][gi], "airline": offers["airline"].to_numpy()[oi][gi],
        "is_lcc": offers["is_lcc"].to_numpy()[oi][gi], "cabin": offers["cabin"].to_numpy()[oi][gi],
        "fare_usd": np.round(np.maximum(fare, 19), 2), "seats_available": seats_left.astype(int),
        "load_factor": lf_at_lead.round(3), "is_holiday_window": holiday[gi],
        "sim_event": event, "source": "simulated",
    })
    # Only keep what could have been observed by today.
    fares = fares[fares["search_date"] <= pd.Timestamp(today)].reset_index(drop=True)
    log.info("Generated %s fare observations", f"{len(fares):,}")
    return fares, capacity
