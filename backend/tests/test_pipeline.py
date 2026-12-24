from datetime import date

import numpy as np
import pandas as pd
import pytest

from flydemand.pipeline.simulate import select_routes, simulate_fares
from flydemand.pipeline.transform import DQ, haversine_km


def test_haversine_known_distances():
    # LHR -> JFK ~ 5,540 km ; SYD -> MEL ~ 705 km
    assert haversine_km(51.4706, -0.4619, 40.6413, -73.7781) == pytest.approx(5540, rel=0.01)
    assert haversine_km(-33.9461, 151.1772, -37.6733, 144.8433) == pytest.approx(705, rel=0.02)


def test_dq_collects_results():
    dq = DQ()
    dq.check("x", "rows", 10, True)
    dq.check("x", "nulls", 3, False)
    f = dq.frame()
    assert list(f["passed"]) == [True, False]


@pytest.fixture(scope="module")
def tiny_market():
    """Two routes: one competitive short-haul with an LCC, one long-haul full-service."""
    routes = pd.DataFrame([
        dict(origin="AAA", destination="BBB", route="AAA-BBB", n_carriers=3, n_carriers_total=3, n_lcc=1,
             distance_km=800.0, o_lat=51, o_lon=0, d_lat=48, d_lon=2, o_iso2="GB", d_iso2="FR",
             o_continent="EU", d_continent="EU", o_city="A", d_city="B", haul="short",
             is_domestic=False, is_intercontinental=False),
        dict(origin="CCC", destination="DDD", route="CCC-DDD", n_carriers=1, n_carriers_total=1, n_lcc=0,
             distance_km=9000.0, o_lat=40, o_lon=-74, d_lat=-33, d_lon=151, o_iso2="US", d_iso2="AU",
             o_continent="NA", d_continent="OC", o_city="C", d_city="D", haul="long",
             is_domestic=False, is_intercontinental=True),
    ])
    rc = pd.DataFrame([
        dict(origin="AAA", destination="BBB", carrier="FR", airline="Ryanair", codeshare=False, active=True, is_lcc=True),
        dict(origin="AAA", destination="BBB", carrier="BA", airline="British Airways", codeshare=False, active=True, is_lcc=False),
        dict(origin="AAA", destination="BBB", carrier="AF", airline="Air France", codeshare=False, active=True, is_lcc=False),
        dict(origin="CCC", destination="DDD", carrier="QF", airline="Qantas", codeshare=False, active=True, is_lcc=False),
    ])
    countries = pd.DataFrame({"iso2": ["GB", "FR", "US", "AU"], "income_level": ["High income"] * 4})
    sel = routes.assign(importance=[5.0, 4.0])
    fares, cap = simulate_fares(sel, rc, countries, n_days=120, seed=1, today=date(2026, 6, 1))
    return fares, cap


def test_fares_are_valid_and_labelled(tiny_market):
    fares, cap = tiny_market
    assert len(fares) > 1000
    assert (fares["fare_usd"] > 0).all()
    assert (fares["source"] == "simulated").all()
    assert (fares["search_date"] <= pd.Timestamp("2026-06-01")).all(), "no observations from the future"
    assert cap["load_factor"].between(0.4, 0.99).all()


def test_simulated_economics(tiny_market):
    fares, _ = tiny_market
    eco = fares[(fares["cabin"] == "Economy") & (fares["sim_event"] == "")]
    by_lead = eco.groupby("lead_days")["fare_usd"].median()
    assert by_lead[1] > 1.4 * by_lead[45], "last-minute must be clearly pricier"
    short = eco[eco["origin"] == "AAA"]
    assert short[short["is_lcc"]]["fare_usd"].median() < short[~short["is_lcc"]]["fare_usd"].median()
    long_ = eco[eco["origin"] == "CCC"]["fare_usd"].median()
    assert long_ > 2.5 * short["fare_usd"].median(), "long-haul fares must exceed short-haul"
    biz = fares[(fares["cabin"] == "Business") & (fares["origin"] == "CCC")]["fare_usd"].median()
    assert biz > 2.5 * long_
    assert not fares[fares["is_lcc"]]["cabin"].ne("Economy").any(), "LCCs sell economy only"


def test_anomalies_injected_at_low_rate(tiny_market):
    fares, _ = tiny_market
    rate = (fares["sim_event"] != "").mean()
    assert 0.002 < rate < 0.015


def test_route_selection_is_global():
    rng = np.random.default_rng(0)
    rows = []
    for cont, iso in [("EU", "FR"), ("AS", "JP"), ("NA", "US"), ("SA", "BR"), ("AF", "ZA"), ("OC", "AU")]:
        for i in range(30):
            rows.append(dict(origin=f"{iso}{i % 10}", destination=f"X{cont}{i}", route=f"{iso}{i}-{cont}",
                             n_carriers=int(rng.integers(1, 5)), distance_km=1000.0, o_continent=cont, o_iso2=iso))
    sel = select_routes(pd.DataFrame(rows), 60)
    assert sel["o_continent"].nunique() == 6
