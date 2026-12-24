"""Country-level demand forecasting on real World Bank series (statsmodels ETS).

COVID years (2020-2022) are a structural shock, not signal. They are masked and
interpolated before fitting so the trend reflects the underlying growth path, and the
dashboard shows the real values alongside. A 3-year pre-COVID backtest (train <=2016,
test 2017-2019) gives an honest accuracy estimate per country.
"""
from __future__ import annotations

import logging
import warnings

import numpy as np
import pandas as pd
from statsmodels.tsa.exponential_smoothing.ets import ETSModel

log = logging.getLogger(__name__)
COVID_YEARS = (2020, 2021, 2022)
HORIZON_END = 2030
INDICATORS = ("air_passengers", "tourism_arrivals")


def _fit_forecast(y: pd.Series, horizon: int) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Damped additive-trend ETS on log values; returns (mean, lower95, upper95) in levels."""
    ly = np.log(y.astype(float))
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        model = ETSModel(ly, error="add", trend="add", damped_trend=True).fit(disp=False, maxiter=500)
        pred = model.get_prediction(start=len(ly), end=len(ly) + horizon - 1)
        sf = pred.summary_frame(alpha=0.05)
    return np.exp(sf["mean"].to_numpy()), np.exp(sf["pi_lower"].to_numpy()), np.exp(sf["pi_upper"].to_numpy())


def _clean_series(g: pd.DataFrame, col: str) -> pd.Series | None:
    s = g.set_index("year")[col].astype(float)
    s = s[s > 0].dropna()
    if len(s) < 12:
        return None
    s = s.reindex(range(s.index.min(), s.index.max() + 1))
    if s.index.max() >= 2023:  # recovery visible -> mask the shock and interpolate through it
        s.loc[s.index.isin(COVID_YEARS)] = np.nan
    else:  # series ends inside the shock -> forecast from the pre-COVID baseline
        s = s[s.index <= 2019]
    if len(s.dropna()) < 12:
        return None
    return s.interpolate(limit_direction="both")


def _world_series(panel: pd.DataFrame, col: str) -> pd.DataFrame:
    """Coverage-consistent world total: fixed panel of countries reporting >=90% of years."""
    wide = panel.pivot_table(index="iso3", columns="year", values=col)
    counts = wide.notna().sum()
    years = [y for y in wide.columns if counts[y] >= 0.6 * counts.max()]
    wide = wide[years]
    keep = wide.notna().mean(axis=1) >= 0.9
    wide = wide[keep].interpolate(axis=1, limit_direction="both")
    return pd.DataFrame({"year": years, col: wide.sum().to_numpy()})


def _backtest_mape(s: pd.Series) -> float | None:
    train = s[s.index <= 2016]
    test = s[(s.index >= 2017) & (s.index <= 2019)]
    if len(train) < 10 or len(test) < 3:
        return None
    try:
        mean, _, _ = _fit_forecast(train, 3)
    except Exception:  # noqa: BLE001 - poorly conditioned series
        return None
    return float(np.mean(np.abs(mean - test.to_numpy()) / test.to_numpy()))


def country_forecasts(panel: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Returns (series, model_quality).

    series: iso3, indicator, year, actual, fitted_input, forecast, lower, upper
    """
    rows, quality = [], []
    groups = list(panel.groupby("iso3"))
    world = _world_series(panel, INDICATORS[0]).merge(_world_series(panel, INDICATORS[1]), on="year", how="outer")
    world["iso3"] = "WLD"
    groups.append(("WLD", world))
    for iso3, g in groups:
        for col in INDICATORS:
            s = _clean_series(g, col)
            if s is None:
                continue
            horizon = HORIZON_END - int(s.index.max())
            if horizon <= 0:
                continue
            try:
                mean, lo, hi = _fit_forecast(s, horizon)
            except Exception as e:  # noqa: BLE001
                log.debug("forecast failed %s %s: %s", iso3, col, e)
                continue
            actual = g.set_index("year")[col]
            for yr in s.index:
                rows.append((iso3, col, int(yr), actual.get(yr, np.nan), s[yr], np.nan, np.nan, np.nan))
            for i, yr in enumerate(range(int(s.index.max()) + 1, HORIZON_END + 1)):
                rows.append((iso3, col, yr, np.nan, np.nan, mean[i], lo[i], hi[i]))
            last = float(s.iloc[-1])
            pre = actual.get(2019, np.nan)
            latest_actual = actual.dropna()
            post_covid = int(latest_actual.index.max()) >= 2022
            quality.append({
                "iso3": iso3, "indicator": col, "last_actual_year": int(latest_actual.index.max()),
                "last_actual": float(latest_actual.iloc[-1]),
                "basis": "post-covid" if int(s.index.max()) >= 2023 else "pre-covid baseline",
                "recovery_vs_2019": float(latest_actual.iloc[-1] / pre) if post_covid and pre and pre > 0 else np.nan,
                "forecast_2030": float(mean[-1]),
                "cagr_to_2030": float((mean[-1] / last) ** (1 / horizon) - 1),
                "backtest_mape": _backtest_mape(s),
            })
    series = pd.DataFrame(rows, columns=["iso3", "indicator", "year", "actual", "model_input", "forecast",
                                         "lower", "upper"])
    q = pd.DataFrame(quality)
    log.info("Forecast %d series; median backtest MAPE %.1f%%", len(q), 100 * q["backtest_mape"].median())
    return series, q
