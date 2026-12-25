# LEARN.md — Inside FLYDemand: Complete Architecture, Study Guide & Build-It-Yourself Blueprint

Welcome! This guide breaks down **every single layer of FLYDemand**—from raw public aviation data and machine learning models to the grounded AI Copilot, 3D WebGL maps, soft-pastel frosted-glass UI, and Vercel production deployment—so you understand **how everything works**, **why each technical choice was made**, **what you need to learn**, and **how to build a project like this from scratch on your own**.

---

## Table of Contents

1. [What FLYDemand Is (Big-Picture Architecture)](#1-what-flydemand-is-big-picture-architecture)
2. [How Every Layer Works (Deep Dive)](#2-how-every-layer-works-deep-dive)
   - [2.1 Data Sources & Honest Simulation](#21-data-sources--honest-simulation)
   - [2.2 ETL Pipeline & Data Quality](#22-etl-pipeline--data-quality)
   - [2.3 Dual-Database Design: DuckDB (OLAP) + SQLite (OLTP)](#23-dual-database-design-duckdb-olap--sqlite-oltp)
   - [2.4 Analytics, Statistics, Forecasting, ML & Graph Theory](#24-analytics-statistics-forecasting-ml--graph-theory)
   - [2.5 Grounded AI Insights & Sandboxed SQL Copilot](#25-grounded-ai-insights--sandboxed-sql-copilot)
   - [2.6 FastAPI Backend, Auth Security & Live ADS-B Radar](#26-fastapi-backend-auth-security--live-ads-b-radar)
   - [2.7 React + TypeScript Frontend, Canvas 3D Globe, Maps & Soft-Pastel UI/UX](#27-react--typescript-frontend-canvas-3d-globe-maps--soft-pastel-uiux)
   - [2.8 Full-Stack Deployment on Vercel](#28-full-stack-deployment-on-vercel)
3. [How to Build This On Your Own (8-Phase Blueprint)](#3-how-to-build-this-on-your-own-8-phase-blueprint)
4. [What You Need to Learn (Skill Roadmap)](#4-what-you-need-to-learn-skill-roadmap)
5. [Curated Learning Resources](#5-curated-learning-resources)
6. [Stretch Challenges to Level Up Further](#6-stretch-challenges-to-level-up-further)

---

## 1. What FLYDemand Is (Big-Picture Architecture)

FLYDemand is a **full-stack data & AI product**—not just a frontend template or a single notebook. It combines five real-world software disciplines into one cohesive application:

1. **Data Engineering** — Downloading, cleaning, validating, and storing open aviation & macroeconomic datasets in a versioned analytical warehouse.
2. **Data Science & Machine Learning** — Time-series decomposition (STL), damped exponential smoothing forecasts (ETS), hypothesis testing (SciPy), gradient-boosted regression, anomaly detection (IsolationForest), clustering (KMeans), and graph centrality (PageRank).
3. **Applied AI Engineering** — Grounded structured JSON insights + a tool-calling SQL Copilot running inside a read-only database sandbox.
4. **Backend API & Security Engineering** — FastAPI REST service, live ADS-B flight radar aggregation, bcrypt + versioned JWT authentication, rate limiting, and transactional email.
5. **Frontend & Interactive Visualization Engineering** — React + TypeScript SPA with a soft-pastel frosted-glass design system, custom Canvas 2D sky & 3D orthographic globe, WebGL MapLibre 3D satellite map with real-time aircraft dead reckoning, Recharts analytics charts, and Framer Motion animations.

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                           PUBLIC DATA & LIVE FEEDS                           │
│  OurAirports · OpenFlights (35k routes) · World Bank API · python-holidays  │
│  Live Radar: ADSB.lol (global hub ADS-B) & OpenSky Network                   │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │
                                ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                    OFFLINE ETL & ANALYTICS PIPELINE (Python)                 │
│  1. extract.py    → Cached downloads with retries                            │
│  2. transform.py  → Joins, haversine distances, 17 automated DQ checks       │
│  3. simulate.py   → Calibrated fare/demand model (3M rows on real network)   │
│  4. analytics/*   → DuckDB SQL marts, STL, ETS, GBM, IForest, KMeans,        │
│                     SciPy tests, NetworkX PageRank, Demand Index             │
│  5. warehouse.py  → Writes warehouse-<ts>.duckdb + atomic CURRENT swap       │
└───────────────┬──────────────────────────────────────────────┬───────────────┘
                │ (Read-only DuckDB + fare_model.joblib)       │ (SQLite OLTP)
                ▼                                              ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                     FASTAPI BACKEND (backend/ + api/index.py)                │
│  • 40+ JSON endpoints (/api/overview, /routes, /countries, /predict-fare...) │
│  • Live radar aggregator (/api/live/flights, /summary, /today)               │
│  • Grounded AI Insights (/api/insights) + SQL Copilot (/api/chat)            │
│  • Auth (/api/auth/*), Watchlist (/api/me/watchlist), Feedback (Resend)      │
└───────────────────────────────┬──────────────────────────────────────────────┘
                                │  JSON over /api/* (same-origin on Vercel)
                                ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                REACT + TYPESCRIPT SPA (frontend/ → Vercel CDN)               │
│  • Soft-pastel frosted-glass design system (Outfit + Plus Jakarta Sans)      │
│  • Canvas 2D: Animated watercolor sky + drag-to-spin 3D HeroGlobe            │
│  • MapLibre GL WebGL: 3D Satellite LiveMap + Light City Demand Bubble Map    │
│  • Recharts: Color-blind-safe charts · TanStack Query · Framer Motion        │
└──────────────────────────────────────────────────────────────────────────────┘
```

### Repository Map

| Path | Responsibility |
|---|---|
| `backend/flydemand/config.py` | Environment settings, LLM provider registry, serverless `/tmp` writable seeding |
| `backend/flydemand/warehouse.py` | DuckDB versioned builds, atomic `CURRENT` swap, sandboxed read-only connection |
| `backend/flydemand/app_db.py` | SQLite operational database (users, watchlists, feedback) |
| `backend/flydemand/pipeline/` | `extract.py`, `transform.py` (+ 17 DQ checks), `simulate.py`, `run.py` |
| `backend/flydemand/analytics/` | `descriptive.py`, `forecasting.py`, `stats_tests.py`, `ml.py`, `network.py`, `demand_index.py`, `run.py` |
| `backend/flydemand/ai/` | `llm.py` (fallback chain), `context.py` (fact packs), `insights.py`, `chat.py` (SQL agent) |
| `backend/flydemand/api/` | `main.py`, `auth.py`, `feedback.py`, `live.py` |
| `backend/tests/` | Automated unit & integration tests (pipeline, SQL sandbox, auth, feedback, live radar) |
| `frontend/src/styles/global.css` | Soft-pastel design tokens, glassmorphism surfaces, layout grid, accessibility |
| `frontend/src/components/` | `AnimatedBackground`, `HeroGlobe`, `CityMap`, `ChatWidget`, `FeedbackModal`, `InsightsPanel`, `Layout`, `ui`, `charts/theme` |
| `frontend/src/pages/` | `Home`, `LiveMap`, `Routes`, `RouteDetail`, `Countries`, `CountryDetail`, `Analytics`, `Predictor`, `Insights`, `Auth`, `Account`, `Project`, `About` |
| `api/index.py` + `vercel.json` | Unified Vercel production deployment for both the Vite frontend and FastAPI backend |

---

## 2. How Every Layer Works (Deep Dive)

### 2.1 Data Sources & Honest Simulation

A core engineering principle of FLYDemand is **data provenance honesty**:

- **100% Real Data**:
  - **OurAirports** — 4,007 airports with coordinates, IATA codes, and countries.
  - **OpenFlights** — 35,233 direct flight routes and operating airlines (structural network snapshot).
  - **World Bank Open Data** — 25 years (2000–2025) of air passengers, departures, international tourism arrivals, tourism receipts, GDP per capita, and population across 216+ countries.
  - **python-holidays** — Real national public holiday calendars for origin and destination countries.
  - **Live ADS-B Radar** — Real airborne aircraft positions, headings, altitudes, and velocities from **ADSB.lol** and **OpenSky Network**.
- **Explicitly Labelled Modelled Data (`simulate.py`)**:
  - Because no free, redistributable, global historical airfare dataset exists, FLYDemand simulates ~3 million fare observations across 400 globally balanced routes **on top of the real network**.
  - The market model incorporates real route distance (with distance taper), real carrier counts (competition lowers prices), low-cost vs. full-service carrier flags, origin country income tier, hemisphere-aware seasonal demand waves, real public holiday surges, day-of-week premiums (Fri/Sun vs. Tue/Wed), booking lead-time curves, and rare injected flash sales / price spikes (which also serve as ground truth to evaluate the anomaly detector!).
  - Every chart and API response clearly badges whether it uses **Real data** or **Modelled fares**.

### 2.2 ETL Pipeline & Data Quality

In `backend/flydemand/pipeline/`:
- **Extract (`extract.py`)**: Downloads raw CSV/JSON/DAT files into `data/raw/` with retry logic and cache freshness checks (`FLY_RAW_MAX_AGE_DAYS`) so re-runs don't hammer public APIs.
- **Transform (`transform.py`)**: Cleans nulls and malformed IATA codes, computes great-circle distances via the **Haversine formula**, joins routes with countries and airlines, and runs **17 automated Data Quality (DQ) assertions** (checking row counts, coordinate bounds, positive distances, referential integrity, non-null keys). All 17 checks are stored in `dq_report` and displayed live in the Analytics Lab.
- **Load & Publish (`warehouse.py`)**: Instead of overwriting a live database file (which causes file locks and crashes active API readers), every pipeline run writes a brand-new `data/warehouse-<timestamp>.duckdb` and then atomically replaces the tiny `data/CURRENT` text file (`os.replace`). On the next request, the FastAPI reader detects the pointer change and swaps connections cleanly with **zero downtime**.

### 2.3 Dual-Database Design: DuckDB (OLAP) + SQLite (OLTP)

Why are there **two** databases in FLYDemand?

| Database | Role | Workload Type | Why It Fits |
|---|---|---|---|
| **DuckDB** (`warehouse-*.duckdb`) | Analytical warehouse & precomputed marts | **OLAP** (aggregations over millions of rows, quantiles, SQL analytics) | Columnar storage; computes medians, percentiles, and joins across 3M rows in milliseconds with zero server setup |
| **SQLite** (`app.sqlite`, `ai_cache.sqlite`) | Users, watchlists, feedback, AI cache | **OLTP** (small frequent reads/writes) | Survives full DuckDB warehouse rebuilds/swaps; zero lock contention with analytics queries |

This separation mirrors real production data platforms (like Snowflake/BigQuery for analytics + PostgreSQL for application state).

### 2.4 Analytics, Statistics, Forecasting, ML & Graph Theory

Every time `python -m flydemand.analytics.run` executes, it builds precomputed **mart tables** so the web API responds in milliseconds instead of recomputing ML models on every HTTP request:

1. **Route Economics & Booking Curves (`descriptive.py`)**: DuckDB SQL computes median, p10, p90 fares, `$/100 km`, optimal booking lead day, early-booking savings, day-of-week indices, and carrier price comparisons.
2. **Seasonality Decomposition (`forecasting.py`)**: Uses `statsmodels` **STL** (Seasonal-Trend decomposition using Loess) to separate global/continental daily fare indices into **Trend**, **Weekly cycle**, and **Residual**.
3. **COVID-Aware Forecasting (`forecasting.py`)**: Uses **Damped Exponential Smoothing (ETS)** on real World Bank air-passenger and tourism series through 2030 with 95% confidence intervals. Crucially, **2020–2022 pandemic shock years are masked** so models don't extrapolate the lockdown crash downward, and every model is backtested on 2017–2019 (~15% median MAPE).
4. **8 Statistical Hypothesis Tests (`stats_tests.py`)**: Uses `scipy.stats` (Welch's *t*-test, Mann-Whitney *U*, Kruskal-Wallis, partial Spearman rank correlation, Wilcoxon signed-rank, Pearson *r*) to verify whether observed patterns—like wealth vs. flying ($\rho \approx 0.72$), low-cost carrier savings, and Friday/Sunday fare premiums—are statistically significant ($p < 0.05$).
5. **Fare Prediction & Feature Drivers (`ml.py`)**:
   - Trains a scikit-learn `HistGradientBoostingRegressor` on $\log(\text{fare})$ ($R^2 \approx 0.98$, holdout MAPE $\approx 9\%$) and serializes it to `data/models/fare_model.joblib`.
   - **Anti-leakage design**: Seat `load_factor` is deliberately *excluded* as a feature because travellers cannot observe airline load factors when booking—and including it would absorb (hide) the real seasonal, holiday, and weekday pricing effects!
   - Uses **Permutation Importance** to quantify each feature's share of explained variance and **Partial Dependence** to confirm the model learned the booking-window curve cleanly.
   - Served live via `POST /api/predict-fare` for **any** of the 35,233 real routes in the world.
6. **Anomaly / Deal Detector (`ml.py`)**: Combines ML model residuals (actual fare vs. expected fare) with `IsolationForest` to flag flash-sale deals and price surges (~90% precision / ~91% recall against injected ground truth).
7. **Market Segmentation (`ml.py`)**: Standardizes route economics (`StandardScaler`) and runs `KMeans` across $k = 3 \dots 7$, automatically choosing the $k$ with the highest **Silhouette Score** and auto-naming each cluster from its most distinctive z-scores.
8. **Global Air Network Graph (`network.py`)**: Builds a directed graph of all 35,233 routes in `networkx` and computes **PageRank** and **Betweenness Centrality** to rank the world's most connected hub airports and map inter-continental flows.
9. **Destination Demand Index (`demand_index.py`)**: A 0–100 weighted percentile composite built purely from **real data** (tourism scale, forecast growth to 2030, post-2019 air recovery, route connectivity, visitor spend), ranking 199 countries and 1,149 cities into tiers (*Hotspot*, *Strong*, *Moderate*, *Emerging*).

### 2.5 Grounded AI Insights & Sandboxed SQL Copilot

Most toy AI demos suffer from hallucinations, broken JSON, slow repeated calls, or unsafe database access. FLYDemand solves all four:

- **Fact-Pack Grounding (`context.py` + `insights.py`)**: The LLM never sees raw million-row tables. Instead, `context.py` builds a compact JSON fact pack of precomputed KPIs, forecasts, and statistical tests, and instructs the model to quote *only* those figures.
- **Schema Normalization**: Free-tier LLMs occasionally return nested objects or malformed keys. `normalize()` coerces every field to strict strings/arrays before anything reaches React, so an unexpected LLM shape can never crash the UI.
- **Content-Hash Caching + Fallback Chain (`llm.py`)**: Cache keys hash `(scope, key, context, provider, system_prompt)`—so cached insights are served instantly and automatically invalidate whenever the warehouse changes. If a free model returns `404/429/503`, `llm.py` demotes it for 5 minutes and walks the fallback model chain. If no API key is configured, `rule_based()` generates deterministic insights from the exact same analytics.
- **Sandboxed SQL Copilot (`chat.py`)**: Exposes two OpenAI-compatible function tools (`run_sql` and `get_context`) to the LLM. Every SQL query runs on a DuckDB connection opened with `read_only=True`, `enable_external_access=False`, and `SET lock_configuration = true`, plus a strict regex blocklist preventing DDL/DML/file reads and a hard 50-row cap.

### 2.6 FastAPI Backend, Auth Security & Live ADS-B Radar

- **FastAPI (`api/main.py`)**: Clean typed endpoints with Pydantic validation, `GZipMiddleware` compression, automatic OpenAPI docs at `/api/docs`, and CORS configuration.
- **Security (`api/auth.py`, `api/feedback.py`)**:
  - Passwords hashed with **bcrypt (12 rounds)**. Unknown emails still execute a dummy bcrypt verify (`_DUMMY_HASH`) to prevent timing attacks that enumerate registered emails.
  - **Versioned JWTs**: Changing a password increments `token_version` in SQLite, instantly invalidating all older sessions.
  - **Sliding-window rate limiting** (`Throttle`) protects login, registration, feedback, and AI chat quotas.
  - Feedback emails HTML-escape all user fields and drop bot submissions via an invisible honeypot field.
- **Live Flight Radar (`api/live.py`)**:
  - Aggregates real airborne aircraft positions from **ADSB.lol** (querying 19 major global aviation hubs concurrently via `ThreadPoolExecutor` and deduplicating by ICAO24 hex) and **OpenSky Network**, enriching callsigns with airline names from DuckDB and registration countries from tail-number/ICAO hex prefixes.
  - Caches snapshots in memory and on disk so users get fast responses without exhausting radar APIs, while the browser smoothly animates every plane every second using **dead reckoning** (heading + ground speed).

### 2.7 React + TypeScript Frontend, Canvas 3D Globe, Maps & Soft-Pastel UI/UX

- **Soft-Pastel Frosted-Glass Design System (`styles/global.css`)**:
  - Uses semantic CSS custom properties (`--bg`, `--glass`, `--text`, `--purple-deep`, `--peach-soft`, `--mint-soft`, `--series-1..4`) so the entire app shares one harmonious porcelain-lavender, sky-blue, blush-peach, and seafoam-mint palette with WCAG AA (>= 4.5:1) readability.
  - Respects `@media (prefers-reduced-motion: reduce)` globally across CSS, Framer Motion, and Canvas animations.
- **Custom HTML5 Canvas 2D Visuals**:
  - `AnimatedBackground.tsx`: Renders drifting watercolor pastel clouds, sunlit motes, and quadratic Bézier flight contrails at `devicePixelRatio` resolution, pausing automatically when the browser tab is hidden.
  - `HeroGlobe.tsx`: Implements a mathematical **orthographic 3D projection** (`lat/lon → x, y, z`) and **spherical linear interpolation (`slerp`)** from scratch in 140 lines of TypeScript—no heavy Three.js dependency needed—supporting pointer drag-to-spin and live animated aircraft dots along real hub routes.
- **WebGL Maps (`LiveMap.tsx`, `CityMap.tsx`)**:
  - Built with **MapLibre GL JS** (open-source WebGL vector/raster map engine) using a dedicated web worker (`scripts/copy-maplibre-worker.mjs`).
  - `LiveMap` renders a 3D satellite globe with custom canvas-drawn **SDF (Signed Distance Field) airplane icons** that rotate by aircraft heading and color-interpolate smoothly by altitude.
- **Data Fetching & Motion**:
  - `@tanstack/react-query` handles caching, background refetching, pagination (`keepPreviousData`), and mutations.
  - `framer-motion` drives scroll-linked parallax (`useScroll`/`useTransform`), spring scroll-progress bar (`useSpring`), viewport staggered card reveals, and modal/drawer transitions.

### 2.8 Full-Stack Deployment on Vercel

FLYDemand deploys **both frontend and backend in a single unified Vercel project** (`https://flydemand.vercel.app`):
- `vercel.json` builds the Vite SPA into `frontend/dist`, serves static assets and SPA routes (`/* → /index.html`) from Vercel's global CDN, and routes `/api/*` to the Python 3.14 FastAPI serverless function (`api/index.py`) running on **Fluid Compute**.
- Because serverless filesystems are read-only outside `/tmp`, `config.py` detects `VERCEL=1` and automatically seeds writable SQLite/cache files into `/tmp/flydemand` while reading the bundled DuckDB warehouse (`~76 MB`) and `fare_model.joblib` directly.
- `.vercelignore` excludes raw downloads, local virtual environments, and old warehouse snapshots so uploads stay lean, while `VERCEL_SUPPORT_LARGE_FUNCTIONS=1` lifts the Python bundle cap cleanly.

---

## 3. How to Build This On Your Own (8-Phase Blueprint)

If you want to build FLYDemand (or your own data/AI product in another domain—like real estate, shipping, energy, or e-commerce) from scratch, follow these **8 incremental phases**. Finish and test each phase before starting the next!

### Phase 1 — Project Skeleton & Open Data ETL
- **Goal**: Download real public datasets and query them in DuckDB.
- **Build**:
  1. Create `backend/` with a Python virtual environment (`python -m venv .venv`).
  2. Write `extract.py` to download CSV/JSON files (`requests`) and cache them locally.
  3. Write `transform.py` with `pandas` to clean rows, calculate Haversine distances, and load tables into a DuckDB file.
  4. Write 5–10 data-quality assertions (no missing keys, valid lat/lon ranges, positive distances).
- **Done when**: You can open DuckDB in Python and run `SELECT count(*) FROM dim_route`.

### Phase 2 — Transparent Market Simulation & Versioned Warehouse
- **Goal**: Generate realistic fare observations and implement zero-downtime database publishing.
- **Build**:
  1. Write a vectorized NumPy simulation (`simulate.py`) that applies distance scaling, seasonality (`sin`/`cos` by month & hemisphere), holiday flags (`holidays` package), and booking lead-time multipliers.
  2. Implement `warehouse.py` to write `warehouse-<timestamp>.duckdb` and atomically swap a `CURRENT` pointer file.
- **Done when**: Running the pipeline twice creates two versioned DuckDB files and swaps `CURRENT` cleanly.

### Phase 3 — Analytics, Forecasting, Stats & Machine Learning
- **Goal**: Turn raw tables into insight-ready mart tables and a trained ML model.
- **Build**:
  1. Create SQL aggregation marts (route summaries, booking curves, weekday effects).
  2. Add `statsmodels` STL decomposition and Damped ETS forecasts (masking 2020–2022 shocks and computing backtest MAPE).
  3. Add `scipy.stats` hypothesis tests (Welch *t*, Mann-Whitney, Spearman).
  4. Train `HistGradientBoostingRegressor` in `scikit-learn`, evaluate holdout MAPE/$R^2$, compute permutation importance, and save with `joblib.dump`.
  5. Add `IsolationForest` anomaly detection, `KMeans` segmentation, and `networkx` PageRank hub scores.
- **Done when**: `mart_*` tables exist in DuckDB and `fare_model.joblib` predicts fares for any route.

### Phase 4 — FastAPI Backend, Auth & Live Radar
- **Goal**: Expose your warehouse, ML predictor, live flights, and user accounts via HTTP.
- **Build**:
  1. Create a FastAPI app with `/api/health`, `/api/meta`, `/api/overview`, `/api/routes`, `/api/countries`, and `POST /api/predict-fare`.
  2. Create a separate SQLite database (`app_db.py`) for `users`, `watchlist`, and `feedback`.
  3. Implement `bcrypt` password hashing, `PyJWT` tokens with `token_version`, and an in-memory sliding-window rate limiter.
  4. Build `/api/live/flights` polling ADSB.lol/OpenSky with in-memory + disk caching.
  5. Write `pytest` tests using FastAPI's `TestClient`.
- **Done when**: `http://127.0.0.1:8010/api/docs` renders all endpoints and `pytest` passes 100%.

### Phase 5 — Grounded AI Insights & Sandboxed SQL Copilot
- **Goal**: Add AI features that stay factual, fast, cheap, and safe.
- **Build**:
  1. Write `context.py` to pull small summary fact packs from DuckDB.
  2. Build `llm.py` using the `openai` Python SDK pointed at free OpenAI-compatible endpoints (Gemini, Groq, OpenRouter, or local Ollama) with automatic model fallback.
  3. Build `insights.py` with structured JSON prompts, schema normalization, SQLite caching keyed on context hashes, and a rule-based fallback.
  4. Build `chat.py` with OpenAI tool-calling (`run_sql`) executing against a read-only, configuration-locked DuckDB connection.
- **Done when**: `/api/insights` works both with and without an API key, and `/api/chat` refuses `DROP TABLE` or `read_csv` injection attempts.

### Phase 6 — React + TypeScript App & Soft-Pastel Design System
- **Goal**: Build a responsive, accessible multi-page analytics dashboard.
- **Build**:
  1. Scaffold with `npm create vite@latest frontend -- --template react-ts`.
  2. Install `react-router-dom`, `@tanstack/react-query`, `recharts`, `lucide-react`, `framer-motion`, `react-markdown`, `remark-gfm`.
  3. Define all color, typography, glassmorphism, spacing, and contrast tokens in `global.css` first (never scatter hardcoded colors across components).
  4. Build reusable primitives (`Card`, `Stat`, `DataBadge`, `Loading`, `ErrorState`, `ChartTooltip`, `Legend`) and connect pages via a clean `lib/api.ts` fetch wrapper.
- **Done when**: All core pages render live API data cleanly on both desktop (`1440px`) and mobile (`375px`).

### Phase 7 — Canvas 3D Globe, WebGL Satellite Map & Motion Polish
- **Goal**: Elevate the UX from a standard dashboard into a memorable interactive product.
- **Build**:
  1. Build `AnimatedBackground.tsx` (requestAnimationFrame loop with `devicePixelRatio` scaling, scroll parallax, and visibility pause).
  2. Build `HeroGlobe.tsx` (orthographic projection + `slerp` great circles + pointer drag handlers).
  3. Integrate `maplibre-gl` for `LiveMap.tsx` (3D globe projection, SDF aircraft icons, 1 Hz dead-reckoning animation) and `CityMap.tsx` (circle bubble layer + interactive popups).
  4. Wrap sections in Framer Motion `Reveal`/`Stagger` components that honor `useReducedMotion()`.
- **Done when**: Smooth 60 FPS animations, crisp map rendering, and zero console errors.

### Phase 8 — Production Hardening & Vercel Deployment
- **Goal**: Ship both frontend and backend live on the internet.
- **Build**:
  1. Ensure all writable paths fall back to `/tmp` when `VERCEL=1`.
  2. Create `api/index.py`, slim runtime `requirements.txt`, `.python-version`, `vercel.json`, and `.vercelignore`.
  3. Link with `vercel link`, set secret env vars (`vercel env add`), deploy with `vercel deploy --prod`, and inspect live endpoints + `vercel logs`.
- **Done when**: Production URL returns `200 OK` on `/` and `/api/*` with zero runtime errors.

---

## 4. What You Need to Learn (Skill Roadmap)

You do **not** need to master all of these before starting—learn them in order, one layer at a time:

| Track | Core Concepts to Master | Used In FLYDemand For |
|---|---|---|
| **1. Python Fundamentals** | Virtual environments, type hints, dataclasses, `pathlib`, `threading`, `concurrent.futures` | Entire backend, ETL, parallel ADS-B polling |
| **2. Data Engineering & SQL** | `pandas`, `numpy`, analytical SQL (`MEDIAN`, `QUANTILE_CONT`, `FILTER`, CTEs), schema design, data quality checks | Pipeline, DuckDB warehouse, marts |
| **3. Statistics & Time Series** | Hypothesis testing ($p$-values, effect sizes), STL decomposition, Exponential Smoothing (ETS), backtesting & MAPE | Analytics Lab, 2030 country forecasts |
| **4. Machine Learning & Graphs** | Train/test splits, data leakage, Gradient Boosting, Permutation Importance, IsolationForest, KMeans/Silhouette, PageRank | Fare Predictor, Deal Detector, Segments, Hubs |
| **5. Backend APIs & Security** | HTTP/REST, FastAPI, Pydantic, SQLite, bcrypt hashing, JWT auth, rate limiting, CORS, XSS/SQL-injection defense | FastAPI server, accounts, watchlist, feedback |
| **6. Applied AI / LLM Agents** | Structured JSON prompting, function/tool calling, grounding vs. hallucination, caching, retry/fallback chains, sandboxing | AI Insights & SQL Copilot |
| **7. Frontend & Visualization** | React 19, TypeScript, React Router, TanStack Query, Recharts, CSS custom properties, Flexbox/Grid, WCAG contrast | Full SPA, charts, soft-pastel design system |
| **8. Creative Web & Geospatial** | HTML5 Canvas 2D, spherical geometry (`slerp`, Haversine), MapLibre GL JS (GeoJSON, SDF icons), Framer Motion | Animated sky, 3D HeroGlobe, Live Satellite Map |
| **9. Testing & Cloud Deployment** | `pytest`, FastAPI `TestClient`, Vite builds, serverless functions (read-only FS, cold starts, timeouts), Vercel CLI | Automated test suite & live Vercel production |

---

## 5. Curated Learning Resources

Every resource below is official, widely respected, and free (or has an extensive free tier):

### Python, Data Engineering & DuckDB
- **Official Python Tutorial** — https://docs.python.org/3/tutorial/
- **DuckDB Documentation & SQL Guide** — https://duckdb.org/docs/
- **Kaggle Learn: Pandas & Intro to SQL** (interactive, bite-sized) — https://www.kaggle.com/learn
- **DataTalksClub Data Engineering Zoomcamp** (free full course) — https://github.com/DataTalksClub/data-engineering-zoomcamp

### Statistics, Forecasting, Machine Learning & Graphs
- **StatQuest with Josh Starmer (YouTube)** — Best visual explanations of Gradient Boosting, KMeans, IsolationForest, $p$-values, and $R^2$ — https://www.youtube.com/@statquest
- **Forecasting: Principles and Practice (Hyndman & Athanasopoulos)** — The gold-standard free online textbook for STL & ETS forecasting — https://otexts.com/fpp3/
- **scikit-learn User Guide** (especially HistGradientBoosting, Permutation Importance, IsolationForest) — https://scikit-learn.org/stable/user_guide.html
- **SciPy Statistical Functions Reference** — https://docs.scipy.org/doc/scipy/reference/stats.html
- **NetworkX Tutorial (PageRank & Centrality)** — https://networkx.org/documentation/stable/tutorial.html

### FastAPI, Backend Security & Testing
- **FastAPI Official Tutorial** (one of the best technical docs ever written) — https://fastapi.tiangolo.com/tutorial/
- **OWASP Authentication & Input Validation Cheat Sheets** — https://cheatsheetseries.owasp.org/
- **pytest Documentation** — https://docs.pytest.org/

### Applied AI, Tool Calling & Safe Agents
- **OpenAI Function Calling / Structured Outputs Guide** (works identically across Gemini/Groq/OpenRouter) — https://platform.openai.com/docs/guides/function-calling
- **Google AI Studio (Free Gemini API Keys & Docs)** — https://ai.google.dev/gemini-api/docs
- **Anthropic: Building Effective Agents** (architecture patterns for tool-using agents) — https://www.anthropic.com/engineering/building-effective-agents

### React, TypeScript, Charts, Maps & UI/UX
- **React Official Learn Docs** — https://react.dev/learn
- **TypeScript Handbook** — https://www.typescriptlang.org/docs/handbook/intro.html
- **TanStack Query (React Query) Docs** — https://tanstack.com/query/latest/docs/framework/react/overview
- **Recharts Examples & API** — https://recharts.org/en-US/examples
- **MapLibre GL JS Examples (3D Globe, GeoJSON, Layers)** — https://maplibre.org/maplibre-gl-js/docs/examples/
- **Motion (Framer Motion) Docs** — https://motion.dev/docs/react
- **WebAIM Contrast Checker** (verify 4.5:1 WCAG AA contrast on pastel & light palettes) — https://webaim.org/resources/contrastchecker/
- **MDN Canvas 2D API Tutorial** — https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial

### Deployment & Vercel
- **Vercel Documentation (Functions, Python Runtime, Rewrites, Env Vars)** — https://vercel.com/docs
- **Vite Production Build Guide** — https://vite.dev/guide/build.html

---

## 6. Stretch Challenges to Level Up Further

Once you understand the codebase, try implementing one of these upgrades on your own fork:

1. **Persistent Cloud Database**: Replace `/tmp/flydemand/app.sqlite` on Vercel with a managed **Neon Postgres** or **Supabase** database so user accounts, watchlists, and feedback persist permanently across serverless cold starts.
2. **Real Live Fare Connector**: Add an adapter for Amadeus Self-Service API or Duffel API alongside the simulator so selected routes show live bookable prices.
3. **Price Drop Alerts**: Add a scheduled job (Vercel Schedules) that checks every user's watchlisted routes against the anomaly detector and emails deals via Resend.
4. **Custom Route Comparison Mode**: Build a side-by-side comparison page (`/compare?a=LHR-JFK&b=SIN-SYD`) comparing lead-time curves, carrier mixes, and seasonality overlays on one chart.
5. **Streaming Copilot Responses**: Upgrade `/api/chat` from standard JSON responses to Server-Sent Events (SSE) so Copilot tokens and SQL query progress stream live into the chat drawer.
