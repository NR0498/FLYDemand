"""Machine learning (scikit-learn): fare drivers, route segmentation, anomaly / deal detection."""
from __future__ import annotations

import logging
from pathlib import Path

import duckdb
import joblib
import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.ensemble import HistGradientBoostingRegressor, IsolationForest
from sklearn.inspection import permutation_importance
from sklearn.metrics import mean_absolute_percentage_error, r2_score, silhouette_score
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler

log = logging.getLogger(__name__)

CABIN_CODE = {"Economy": 0, "Premium Economy": 1, "Business": 2}
INCOME_CODE = {"Low income": 0, "Lower middle income": 1, "Upper middle income": 2, "High income": 3}
FEATURES = ["distance_km", "n_carriers", "is_lcc", "cabin_code", "lead_days", "dow", "month",
            "is_holiday_window", "dest_abs_lat", "dest_south", "is_intercontinental", "origin_income"]
# NB: load factor is deliberately excluded - a traveller can't observe it, and it absorbs
# (leaks) the seasonal / weekday / holiday effects we want the model to attribute.
FEATURE_LABELS = {
    "distance_km": "Distance", "n_carriers": "Competition (# carriers)", "is_lcc": "Low-cost carrier",
    "cabin_code": "Cabin class", "lead_days": "Days before departure", "dow": "Day of week",
    "month": "Month (season)", "is_holiday_window": "Public holiday window", "dest_abs_lat": "Destination latitude",
    "dest_south": "Southern hemisphere", "is_intercontinental": "Intercontinental",
    "origin_income": "Origin income level",
}


def _feature_frame(con: duckdb.DuckDBPyConnection, sample: int | None, seed: int) -> pd.DataFrame:
    tbl = f"(SELECT * FROM fact_fare USING SAMPLE {sample} ROWS (reservoir, {seed}))" if sample else "fact_fare"
    df = con.execute(f"""
        SELECT f.origin, f.destination, f.carrier, f.airline, f.cabin, f.departure_date, f.search_date,
               f.fare_usd, f.sim_event, f.lead_days, f.is_lcc::INT AS is_lcc,
               f.is_holiday_window::INT AS is_holiday_window, f.load_factor,
               dayofweek(f.departure_date) AS dow, month(f.departure_date) AS month,
               r.distance_km, r.n_carriers, abs(r.d_lat) AS dest_abs_lat, (r.d_lat < 0)::INT AS dest_south,
               r.is_intercontinental::INT AS is_intercontinental, c.income_level
        FROM {tbl} f JOIN sim_route r USING (origin, destination)
        LEFT JOIN dim_country c ON c.iso2 = r.o_iso2
    """).df()
    df["cabin_code"] = df["cabin"].map(CABIN_CODE)
    df["origin_income"] = df["income_level"].map(INCOME_CODE).fillna(2)
    return df


# --------------------------------------------------------------------------- drivers / predictor
def train_fare_model(con, model_dir: Path, sample: int = 300_000, seed: int = 42):
    df = _feature_frame(con, sample, seed)
    df = df[df["sim_event"] == ""]  # train on "normal" market behaviour
    X, y = df[FEATURES], np.log(df["fare_usd"])
    Xtr, Xte, ytr, yte = train_test_split(X, y, test_size=0.2, random_state=seed)
    model = HistGradientBoostingRegressor(max_iter=400, learning_rate=0.08, max_leaf_nodes=63,
                                          early_stopping=True, random_state=seed)
    model.fit(Xtr, ytr)
    pred = model.predict(Xte)
    metrics = {
        "r2_log": float(r2_score(yte, pred)),
        "mape": float(mean_absolute_percentage_error(np.exp(yte), np.exp(pred))),
        "train_rows": int(len(Xtr)), "test_rows": int(len(Xte)),
    }
    sub = Xte.sample(n=min(20_000, len(Xte)), random_state=seed)
    pi = permutation_importance(model, sub, yte.loc[sub.index], n_repeats=5, random_state=seed, n_jobs=1)
    imp = pd.DataFrame({"feature": FEATURES, "importance": pi.importances_mean, "std": pi.importances_std})
    imp["label"] = imp["feature"].map(FEATURE_LABELS)
    imp["share"] = imp["importance"].clip(lower=0) / imp["importance"].clip(lower=0).sum()
    imp = imp.sort_values("importance", ascending=False).reset_index(drop=True)

    model_dir.mkdir(parents=True, exist_ok=True)
    joblib.dump({"model": model, "features": FEATURES, "metrics": metrics}, model_dir / "fare_model.joblib")
    log.info("Fare model R2(log)=%.3f MAPE=%.1f%%", metrics["r2_log"], 100 * metrics["mape"])
    return model, imp, metrics


def partial_dependence_lead(model, con, seed: int = 42) -> pd.DataFrame:
    """How the model's predicted fare moves with lead time (all else equal)."""
    base = _feature_frame(con, 5_000, seed)
    rows = []
    for lead in [1, 3, 7, 14, 21, 30, 45, 60, 90, 120]:
        X = base[FEATURES].assign(lead_days=lead)
        rows.append({"lead_days": lead, "predicted_fare": float(np.exp(model.predict(X)).mean())})
    pdp = pd.DataFrame(rows)
    pdp["index"] = 100 * pdp["predicted_fare"] / pdp["predicted_fare"].min()
    return pdp


# --------------------------------------------------------------------------- anomalies
def detect_anomalies(con, model, seed: int = 42, sample: int = 400_000) -> tuple[pd.DataFrame, dict]:
    """Model residual + IsolationForest. Validated against the simulator's injected events."""
    df = _feature_frame(con, sample, seed + 1)
    df["predicted_fare"] = np.exp(model.predict(df[FEATURES]))
    df["residual"] = np.log(df["fare_usd"] / df["predicted_fare"])
    med = df["residual"].median()
    mad = 1.4826 * np.median(np.abs(df["residual"] - med))
    df["robust_z"] = (df["residual"] - med) / mad
    iso = IsolationForest(n_estimators=200, contamination=0.01, random_state=seed)
    feats = np.column_stack([df["robust_z"], df["lead_days"] / 120, df["load_factor"]])
    df["iforest_score"] = -iso.fit(feats).score_samples(feats)
    df["is_anomaly"] = (iso.predict(feats) == -1) & (df["robust_z"].abs() > 3)

    truth = df["sim_event"] != ""
    tp = int((df["is_anomaly"] & truth).sum())
    metrics = {
        "rows_scored": int(len(df)), "flagged": int(df["is_anomaly"].sum()),
        "precision": tp / max(1, int(df["is_anomaly"].sum())),
        "recall": tp / max(1, int(truth.sum())),
    }
    log.info("Anomaly detector precision=%.2f recall=%.2f", metrics["precision"], metrics["recall"])
    out = df[df["is_anomaly"]].copy()
    out["kind"] = np.where(out["residual"] < 0, "deal", "price_spike")
    out["pct_vs_expected"] = np.exp(out["residual"]) - 1
    out["route"] = out["origin"] + "-" + out["destination"]
    cols = ["route", "origin", "destination", "carrier", "airline", "cabin", "search_date", "departure_date",
            "lead_days", "fare_usd", "predicted_fare", "pct_vs_expected", "robust_z", "iforest_score", "kind"]
    return out[cols].sort_values("iforest_score", ascending=False).reset_index(drop=True), metrics


# --------------------------------------------------------------------------- segmentation
SEGMENT_FEATURES = ["distance_km", "fare_per_100km", "fare_cv", "n_carriers", "lcc_share", "avg_load_factor",
                    "peak_day_premium", "savings_vs_last_minute"]


TRAITS = {  # feature: (name if above typical, name if below typical)
    "distance_km": ("Long-haul", "Short-haul"),
    "lcc_share": ("Low-cost", "Full-service"),
    "n_carriers": ("Highly competitive", "Few carriers"),
    "fare_per_100km": ("Premium-priced", "Value-priced"),
    "fare_cv": ("Volatile", "Stable-priced"),
    "avg_load_factor": ("High-demand", "Spare capacity"),
}


def _segment_names(profile: pd.DataFrame, all_routes: pd.DataFrame) -> dict:
    """Name each cluster by its two most distinctive traits (robust z vs all routes)."""
    cols = list(TRAITS)
    med = all_routes[cols].median()
    iqr = (all_routes[cols].quantile(0.75) - all_routes[cols].quantile(0.25)).replace(0, 1)
    zs = {sid: ((row[cols] - med) / iqr).sort_values(key=abs, ascending=False) for sid, row in profile.iterrows()}

    def label(z, i):
        f = z.index[i]
        return TRAITS[f][0] if z[f] > 0 else TRAITS[f][1]

    names = {sid: f"{label(z, 0)} / {label(z, 1)}" for sid, z in zs.items()}
    counts = pd.Series(names).value_counts()
    for sid, z in zs.items():  # disambiguate collisions with the third trait
        if counts[names[sid]] > 1:
            names[sid] += f" / {label(z, 2)}"
    return names


def segment_routes(summary: pd.DataFrame, seed: int = 42) -> tuple[pd.DataFrame, pd.DataFrame, dict]:
    df = summary.dropna(subset=SEGMENT_FEATURES).copy()
    X = StandardScaler().fit_transform(np.column_stack([
        np.log(df["distance_km"]), np.log(df["fare_per_100km"]), *[df[c] for c in SEGMENT_FEATURES[2:]]]))
    scores = {}
    for k in range(3, 8):
        km = KMeans(n_clusters=k, n_init=10, random_state=seed).fit(X)
        scores[k] = silhouette_score(X, km.labels_)
    best_k = max(scores, key=scores.get)
    km = KMeans(n_clusters=best_k, n_init=10, random_state=seed).fit(X)
    df["segment_id"] = km.labels_
    prof = df.groupby("segment_id")[SEGMENT_FEATURES].median()
    names = _segment_names(prof, df)
    df["segment"] = df["segment_id"].map(names)
    prof = prof.assign(segment=prof.index.map(names), routes=df.groupby("segment_id").size()).reset_index()
    meta = {"k": best_k, "silhouette": float(scores[best_k]), "silhouette_by_k": {int(k): float(v) for k, v in scores.items()}}
    log.info("Route segmentation k=%d silhouette=%.3f", best_k, scores[best_k])
    return df[["route", "segment_id", "segment"]], prof, meta
