# FLYDemand: Global Airline Market Demand Analytics

FLYDemand analyses airline market demand worldwide: where people fly, what it costs, when to book,
and which destinations are growing. It's built for **travellers**, **hospitality businesses**
(hostels and hotels picking markets) and **route planners**.

The original version covered 10 Australian airports with hard-coded sample data. This version covers
**226 countries, 4,007 airports and 35,233 routes**, and adds a proper analytics stack plus AI insights
from free LLMs.

## The website

A React + TypeScript single-page app (`frontend/`): black, purple and gold glass UI with an animated
aurora/flight-trail background and scroll-driven reveal animations.

| Page | What's on it |
|---|---|
| **Overview** | Interactive 3D data globe (real hubs and routes), live aircraft count, KPIs, AI headline insights, fare index (STL trend), world passenger forecast, top markets, booking curve, busiest routes |
| **Live Map** | **Satellite 3D globe (Esri World Imagery) showing every aircraft airborne right now** (OpenSky), heading-rotated and coloured by altitude, moving smoothly via dead reckoning. Click a plane to track or follow it; search by callsign, airline or country; altitude filter; today's analysed departures as great-circle arcs; globe or flat toggle |
| **Routes** | Filterable, sortable explorer plus a distance-vs-fare scatter. **Route detail**: lead-time curve by cabin with a 10–90% band, daily fares with holiday windows, carriers, weekday effect, detected deals, AI route analysis, watchlist |
| **Markets** | City demand bubble map, sortable country Demand Index, scale-vs-growth scatter. **Country detail**: score radar, tourism and air-passenger history plus forecast, gateway hubs, destinations, AI country analysis |
| **Analytics Lab** | 8 hypothesis tests, ML fare drivers, booking curve (data vs model), STL seasonality, KMeans segments and silhouette, PageRank hubs, continent-flow heatmap, anomaly detector, carriers, data-quality checks |
| **Fare Predictor** | Airport autocomplete, any of 35k real routes, predicted fare per booking lead time, and the best day to buy |
| **AI Insights** | Global, country or route insights (Gemini or another free LLM) plus a full-page Copilot |
| **Copilot** (floating) | Chatbot that answers by querying the warehouse in a read-only SQL sandbox |
| **Account** | Sign up or in, profile, password change, route watchlist. Admins also see customer feedback |
| **Feedback** (side tab) | Category, star rating and message, stored and emailed to the team via **Resend** |

Charts use one validated palette (purple `#8b6cf0` · gold `#b8841a` · teal `#1f9ea6` · red `#e0464b`),
colour-blind-safe on the dark surface. Every simulated chart is badged **Modelled fares**; real-data charts
are badged **Real data**.

---

## What's real and what's simulated

| Data | Source | Kind |
|---|---|---|
| Airports, coordinates, countries | [OurAirports](https://ourairports.com/data/) (public domain) | **Real** |
| Global route network and airlines on each route | [OpenFlights](https://openflights.org/data.html) (ODbL, 2014 snapshot) | **Real** |
| Air passengers, departures, tourism arrivals and receipts, GDP per capita, population (2000–2025) | [World Bank Open Data](https://data.worldbank.org) (CC BY 4.0) | **Real** |
| Public holidays per country | [`holidays`](https://github.com/vacanza/holidays) | **Real** |
| Fares, seat availability, load factors | FLYDemand fare simulator | **Simulated** |

No free, global, redistributable airfare feed exists. Fares therefore come from a transparent market model
(`backend/flydemand/pipeline/simulate.py`) that runs **on the real network**: real distances, real carriers
per route, low-cost vs full-service carriers, national income levels, hemisphere-aware seasonality and real
holiday calendars. Every simulated row has `source = 'simulated'`, and the API and AI both label it. The
country-level Demand Index uses **only real data**.

## Architecture

```
 EXTRACT (cached)         TRANSFORM + DQ            SIMULATE               ANALYTICS                     SERVE
 ───────────────          ──────────────            ────────               ─────────                     ─────
 OurAirports ─┐           clean & conform           400 routes ×           DuckDB SQL marts              FastAPI  ──► React website
 OpenFlights ─┼─► raw/ ─► haversine distances ─►    180 days × 10 lead  ─► statsmodels  STL, ETS      ─► /api/*
 World Bank  ─┘           17 data-quality checks    times = 3M fares       scikit-learn GBM, IForest,      AI insights (Groq/Gemini/…)
                                                                           KMeans; scipy tests;            AI chatbot with SQL tool
                                                                           networkx PageRank
                                    └──────────── DuckDB warehouse (versioned, atomic publish) ────────────┘
```

**Tools:** pandas, NumPy, **DuckDB** (columnar warehouse), **statsmodels**, **scikit-learn**, **SciPy**,
**networkx**, holidays, FastAPI, and an OpenAI-compatible client for free LLM providers.

## Analytics included

| Module | Technique | Output |
|---|---|---|
| Route economics | DuckDB SQL over 3M fare observations | Median/p10/p90 fares, fare per 100 km, best booking window, last-minute premium, volatility |
| Booking curve | Lead-time aggregation + model partial dependence | Price index vs days-before-departure, by haul and carrier type |
| Seasonality | **STL decomposition** (statsmodels), day-of-week and holiday effects | Trend, weekly cycle and residual per continent |
| Network | **PageRank and betweenness** (networkx) over 35k routes | Hub ranking, country connectivity, continent flows, degree distribution |
| Forecasting | **Damped ETS** on real World Bank series, COVID-aware, with a pre-COVID backtest | Air passengers and tourism arrivals to 2030 for ~170 countries, with 95% intervals |
| Fare drivers | **HistGradientBoosting** + permutation importance | What moves price (R² = 0.98 on log fare, MAPE 9%) |
| Fare predictor | The same model, served by the API | Predicted fare curve for **any** of the 35k real routes |
| Anomalies / deals | Model residuals + **IsolationForest** | Flash sales and price spikes (precision 0.90 / recall 0.91 vs ground truth) |
| Segmentation | **KMeans**, k picked by silhouette score | Market segments, auto-named from their distinguishing traits |
| Hypothesis tests | **SciPy**: Welch t, Mann-Whitney, Kruskal-Wallis, partial Spearman, Wilcoxon, Pearson | 8 tests, 3 of them on real data (e.g. wealth vs flying: ρ = 0.72) |
| Destination Demand Index | Weighted percentile composite (real data) | Country and city opportunity scores, tiers *Emerging → Hotspot* |

## AI features (free LLMs)

- **AI Insights** (`/api/insights?scope=global|country|route`): headline, insights, recommendations by audience,
  and watch-outs. The model receives a compact fact pack, never raw rows, and is told to use only those numbers.
  Results are cached, keyed on a hash of the data, so they refresh automatically when the data changes.
  **Without an API key, a rule-based engine produces insights from the same analytics.**
- **AI Copilot chatbot** (`/api/chat`): a tool-calling agent that answers questions by writing SQL against
  the warehouse. The SQL runs read-only, single-statement, with no filesystem or network access, locked
  configuration and a row cap. Offline, it still answers route questions such as "LHR-JFK" from computed facts.

| Provider | Free tier | Env var |
|---|---|---|
| **Groq** (default) | Yes, [get a key](https://console.groq.com/keys) | `GROQ_API_KEY` |
| Google Gemini | Yes, [get a key](https://aistudio.google.com/apikey) | `GEMINI_API_KEY` + `LLM_PROVIDER=gemini` |
| OpenRouter | `:free` models | `OPENROUTER_API_KEY` + `LLM_PROVIDER=openrouter` |
| Ollama | Local, no key | `LLM_PROVIDER=ollama` |

Model names change over time. Override with `LLM_MODEL=...` if a provider retires the default.

## Quick start

```bash
# 1. Install (Python 3.11+)
python -m venv .venv
.venv/Scripts/activate            # Windows  (macOS/Linux: source .venv/bin/activate)
pip install -r backend/requirements.txt

# 2. Configure (optional; everything works without an LLM key)
cp .env.example .env              # then add e.g. GROQ_API_KEY

# 3. Build the warehouse: downloads ~25 MB of open data, ~2-3 minutes
cd backend
python -m flydemand.pipeline.run              # --routes 1000 for more data, --force to re-download

# 4. Serve the API
uvicorn flydemand.api.main:app --host 127.0.0.1 --port 8010 --reload
# Interactive docs: http://127.0.0.1:8010/docs

# 5. Tests
pytest -q
```

On Windows, call the API at `127.0.0.1` rather than `localhost`, which adds ~200 ms per request
while it tries IPv6 first.

**Website** (Node 20+), in a second terminal:

```bash
cd frontend
npm install          # also copies MapLibre's web worker into public/vendor
npm run dev          # http://127.0.0.1:5173  (proxies /api to 127.0.0.1:8010)
npm run build        # production bundle in frontend/dist
```

The **first account registered becomes the admin**, which allows triggering pipeline refreshes and reading feedback.

### Configuration (`.env`)

| Variable | Needed for | Notes |
|---|---|---|
| `LLM_PROVIDER`, `GEMINI_API_KEY` (or Groq / OpenRouter / Ollama) | AI insights and Copilot | Falls back down a model chain on 404/429/503. Rule-based insights if no key |
| `RESEND_API_KEY`, `FEEDBACK_TO_EMAIL` | Feedback emails | Without them, feedback is still saved and shown to admins. Until you verify a domain, Resend only delivers to your own Resend account email |
| `OPENSKY_CLIENT_ID`, `OPENSKY_CLIENT_SECRET` | Faster live map | Optional. Anonymous: one global snapshot about every 15 min. Free account: about every 90 s |
| `FLY_JWT_SECRET` | Auth tokens | Optional. Auto-generated into `data/.jwt_secret` |

### Security notes

- Passwords are hashed with bcrypt (12 rounds). JWTs are versioned, so changing your password signs out other sessions.
- Login (5 per 10 min), signup, feedback and chat (30 per hour per user) are rate-limited. The chatbot and
  insight regeneration require sign-in, to protect the free LLM quota.
- Copilot SQL runs on a read-only DuckDB connection with external access disabled and its configuration locked.
- Feedback emails HTML-escape all user input. A honeypot field drops bot submissions.
- The token is kept in `localStorage`. For a public deployment, consider httpOnly cookies and HTTPS.

Pipeline commands:

| Command | What it does |
|---|---|
| `python -m flydemand.pipeline.run` | Full run: extract, transform, simulate, load, analytics |
| `python -m flydemand.analytics.run` | Re-run analytics only, on a copy of the live warehouse |
| `POST /api/pipeline/run` | Trigger a refresh from the API (runs in the background) |

Each run writes a new `data/warehouse-<timestamp>.duckdb` and then flips the `data/CURRENT` pointer.
A running API switches over on its next request with no downtime and no file-lock clashes.

## API reference

| Endpoint | Purpose |
|---|---|
| `GET /api/meta` | Counts, sources, LLM status, model metrics, country list |
| `GET /api/overview?continent=` | KPI tiles, top routes, segment and haul mix, fare-index time series, world forecast |
| `GET /api/routes?continent&country&haul&segment&q&sort&limit&offset` | Route explorer |
| `GET /api/routes/{ORG-DST}` | Route drill-down: daily fares, lead-time curves per cabin, carriers, weekday effect, deals |
| `GET /api/countries` · `GET /api/countries/{ISO2}` | Demand Index ranking · country profile, history, forecasts, hubs, cities |
| `GET /api/cities` | City Demand Index |
| `GET /api/forecast/{ISO3}` | ETS forecasts with intervals (`WLD` = world) |
| `GET /api/network/hubs` · `/flows` · `/map` · `/degree-distribution` | Network analytics and map data |
| `GET /api/analytics/booking-curve` · `/seasonality` · `/drivers` · `/segments` · `/tests` · `/anomalies` · `/carriers` | Analytics marts |
| `POST /api/predict-fare` | `{origin, destination, departure_date, cabin}` → predicted fare per lead time and best day to book |
| `GET /api/insights` | AI insights (LLM or rule-based fallback) |
| `POST /api/chat` | AI copilot `{message, history}` |
| `GET /api/live/flights` · `/live/summary` · `/live/today` | Live aircraft (OpenSky, cached), counts only, today's analysed departures |
| `GET /api/airports/search` · `/airports/{IATA}/destinations` | Autocomplete and direct destinations |
| `POST /api/auth/register` · `/auth/login` · `GET/PATCH /api/auth/me` · `POST /auth/change-password` | Customer accounts (JWT) |
| `GET/POST/DELETE /api/me/watchlist` | Route watchlist |
| `POST /api/feedback` · `GET /api/feedback` (admin) | Feedback, emailed via Resend |
| `GET /api/dq` · `POST /api/pipeline/run` (admin) · `GET /api/pipeline/status` | Data quality and pipeline control |

## Project layout

```
backend/
  flydemand/
    config.py            settings and LLM provider registry
    warehouse.py         DuckDB helpers, versioned publish, cached sandboxed reader
    pipeline/            extract.py · transform.py (+ DQ) · simulate.py · run.py
    analytics/           descriptive · network · forecasting · stats_tests · ml · demand_index · run
    ai/                  llm.py · context.py · insights.py · chat.py
    api/main.py          FastAPI app · auth.py · feedback.py (Resend) · live.py (OpenSky)
    app_db.py            SQLite store for users, watchlists, feedback (survives warehouse rebuilds)
  tests/                 pipeline economics, SQL sandbox, auth, feedback, live flights, API integration
frontend/
  src/pages/             Home · LiveMap · Routes · RouteDetail · Countries · CountryDetail · Analytics ·
                         Predictor · Insights · Auth · Account · About
  src/components/        AnimatedBackground · HeroGlobe · CityMap · ChatWidget · FeedbackModal · InsightsPanel · charts/
  src/lib/               api client · auth context · formatters · maplibre worker setup
data/                    generated (git-ignored): raw downloads, warehouse versions, model, AI cache
```

## Known limitations

- OpenFlights routes are a 2014 snapshot. They're good for network structure, but some routes and airlines
  have changed since.
- World Bank tourism data ends in 2020 for many countries. Those forecasts use the pre-COVID baseline,
  and the API labels each one with its `basis`.
- Fares are simulated. Use the price *patterns* (lead time, weekday, competition) for decisions, not the
  absolute prices.

## License

MIT. Data sources keep their own licences (see the table above).
