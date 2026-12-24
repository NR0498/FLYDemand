"""Statistical hypothesis tests (scipy) - turns eyeballed chart patterns into evidence."""
from __future__ import annotations

import duckdb
import numpy as np
import pandas as pd
from scipy import stats


def _row(name, question, method, statistic, p, effect, effect_label, n, data_kind):
    sig = p < 0.05
    return {
        "test": name, "question": question, "method": method,
        "statistic": float(statistic), "p_value": float(p), "significant": bool(sig),
        "effect": float(effect), "effect_label": effect_label, "n": int(n), "data": data_kind,
    }


def run_tests(con: duckdb.DuckDBPyConnection, panel: pd.DataFrame) -> pd.DataFrame:
    eco = con.execute("""
        SELECT f.fare_usd, f.is_lcc, f.is_holiday_window, dayofweek(f.departure_date) AS dow,
               r.distance_km, r.n_carriers, r.d_continent, f.fare_usd / r.distance_km * 100 AS fp100
        FROM fact_fare f JOIN sim_route r USING (origin, destination)
        WHERE f.cabin = 'Economy' AND f.lead_days = 30
    """).df()
    out = []

    # 1. Peak days (Fri/Sun) vs mid-week (Tue/Wed) - Welch t-test on log fare per km
    peak = np.log(eco.loc[eco["dow"].isin([0, 5]), "fp100"])
    mid = np.log(eco.loc[eco["dow"].isin([2, 3]), "fp100"])
    t, p = stats.ttest_ind(peak, mid, equal_var=False)
    out.append(_row("peak_vs_midweek", "Are Friday/Sunday departures pricier than Tue/Wed?", "Welch t-test (log fare/100km)",
                    t, p, np.exp(peak.mean() - mid.mean()) - 1, "premium", len(peak) + len(mid), "simulated"))

    # 2. Low-cost vs full-service - Mann-Whitney U on fare per 100 km
    lcc, fsc = eco.loc[eco["is_lcc"], "fp100"], eco.loc[~eco["is_lcc"], "fp100"]
    u, p = stats.mannwhitneyu(lcc, fsc, alternative="less")
    out.append(_row("lcc_vs_fsc", "Are low-cost carriers cheaper per km?", "Mann-Whitney U (one-sided)",
                    u, p, lcc.median() / fsc.median() - 1, "median difference", len(eco), "simulated"))

    # 3. Holiday windows - Welch t-test
    h, nh = np.log(eco.loc[eco["is_holiday_window"], "fp100"]), np.log(eco.loc[~eco["is_holiday_window"], "fp100"])
    t, p = stats.ttest_ind(h, nh, equal_var=False)
    out.append(_row("holiday_premium", "Do public-holiday windows raise fares?", "Welch t-test (log fare/100km)",
                    t, p, np.exp(h.mean() - nh.mean()) - 1, "premium", len(eco), "simulated"))

    # 4. Continents differ? Kruskal-Wallis on a sample
    samp = eco.groupby("d_continent").sample(n=4000, replace=True, random_state=1)
    groups = [g["fp100"].to_numpy() for _, g in samp.groupby("d_continent")]
    hstat, p = stats.kruskal(*groups)
    eps2 = (hstat - len(groups) + 1) / (len(samp) - len(groups))
    out.append(_row("continent_fare_levels", "Do fare levels differ by destination continent?", "Kruskal-Wallis H",
                    hstat, p, eps2, "epsilon-squared", len(samp), "simulated"))

    # 5. Competition - partial Spearman controlling for distance (fare/km falls with distance anyway)
    rl = eco.groupby(["distance_km", "n_carriers"], as_index=False)["fp100"].median()
    lx, ly = np.log(rl["distance_km"]), np.log(rl["fp100"])
    resid = ly - np.polyval(np.polyfit(lx, ly, 1), lx)
    rho, p = stats.spearmanr(rl["n_carriers"], resid)
    out.append(_row("competition_vs_price", "Holding distance constant, do routes with more carriers price lower?",
                    "Partial Spearman (distance-adjusted)", rho, p, rho, "rho", len(rl), "simulated"))

    # ---- REAL data (World Bank) ----
    latest = (panel.dropna(subset=["air_passengers", "population", "gdp_per_capita_usd"])
              .sort_values("year").groupby("iso3").tail(1))
    latest = latest[(latest["year"] >= 2018)]
    trips_pc = latest["air_passengers"] / latest["population"]
    rho, p = stats.spearmanr(np.log(latest["gdp_per_capita_usd"]), np.log(trips_pc))
    out.append(_row("wealth_vs_flying", "Do richer countries fly more per person?", "Spearman (log GDP pc vs log trips pc)",
                    rho, p, rho, "rho", len(latest), "real"))

    ta = panel.dropna(subset=["air_passengers", "tourism_arrivals"])
    ta = ta[(ta["year"] == 2019)]
    r, p = stats.pearsonr(np.log(ta["tourism_arrivals"]), np.log(ta["air_passengers"]))
    out.append(_row("tourism_vs_air", "Do countries with more tourists carry more air passengers? (2019)",
                    "Pearson (log-log)", r, p, r, "r", len(ta), "real"))

    pre = panel[panel["year"] == 2019].set_index("iso3")["air_passengers"]
    post = panel[panel["year"] == 2023].set_index("iso3")["air_passengers"]
    both = pd.concat([pre, post], axis=1, keys=["pre", "post"]).dropna()
    both = both[both["pre"] > 0]
    w, p = stats.wilcoxon(np.log(both["post"]), np.log(both["pre"]))
    out.append(_row("covid_recovery", "Have air passenger volumes recovered to 2019 levels (2023 vs 2019)?",
                    "Wilcoxon signed-rank (paired, log)", w, p, float(np.exp(np.median(np.log(both['post'] / both['pre'])))) - 1,
                    "median change vs 2019", len(both), "real"))
    return pd.DataFrame(out)
