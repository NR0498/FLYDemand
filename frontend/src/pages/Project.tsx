import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight, BarChart3, Bot, Brain, BriefcaseBusiness, Building2, ChevronDown, Cloud, Database, FlaskConical, GraduationCap,
  Layers, LineChart, Map, Newspaper, Plane, Radar, Satellite, Server, ShieldCheck, Sparkles, Tag, TrendingUp, Users, Wallet, Workflow,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Reveal, SectionHead, Stagger, StaggerItem } from "../components/ui";
import { get } from "../lib/api";
import { big, int, pct } from "../lib/format";
import type { Meta } from "../lib/types";

/* --------------------------------------------------------------- content */
const PLAIN = [
  { icon: <Plane size={18} />, title: "What it is", text: "A website that watches air travel around the whole world: where people fly, what tickets cost, and which places are becoming more popular." },
  { icon: <Users size={18} />, title: "Who it's for", text: "Travellers hunting for cheaper fares, hostel and hotel owners choosing where to grow, and airlines or tourism teams planning ahead." },
  { icon: <Database size={18} />, title: "Where the facts come from", text: "Public, trusted sources: the World Bank, global airport and route databases, national holiday calendars and live aircraft radar." },
  { icon: <Sparkles size={18} />, title: "How the AI helps", text: "An AI assistant reads the numbers and explains them in plain language. You can also simply ask it questions, like chatting with an analyst." },
];

const STEPS = [
  { icon: <Cloud size={18} />, title: "Collect", text: "Downloads airports, 35,000 flight routes, 25 years of travel statistics and live aircraft positions." },
  { icon: <ShieldCheck size={18} />, title: "Check & clean", text: "Fixes messy data and runs 17 automatic quality checks, so bad numbers never reach you." },
  { icon: <Brain size={18} />, title: "Analyse", text: "Finds patterns: cheapest days to fly, best time to book, fastest-growing destinations, unusual deals." },
  { icon: <Bot size={18} />, title: "Explain", text: "Turns it into charts, maps and AI-written summaries you can act on, and answers your questions." },
];

const USE_CASES: { icon: ReactNode; who: string; question: string; answer: string; to: string; cta: string }[] = [
  { icon: <Plane size={18} />, who: "Travellers", question: "When should I book, and which day should I fly?", answer: "The fare predictor shows the cheapest moment to buy for any of 35,000 routes. Route pages reveal that Friday and Sunday flights cost ~18% more.", to: "/predict", cta: "Predict a fare" },
  { icon: <Building2 size={18} />, who: "Hostel & hotel owners", question: "Which city should my next property be in?", answer: "The Destination Demand Index ranks countries and cities by visitor numbers, growth to 2030, connectivity and how much tourists spend.", to: "/countries", cta: "Explore markets" },
  { icon: <Radar size={18} />, who: "Airlines & route planners", question: "Which routes are crowded, and which are under-served?", answer: "Market segments separate high-demand corridors from thin long-haul routes with spare capacity; hub rankings show where networks connect.", to: "/analytics", cta: "Open the lab" },
  { icon: <TrendingUp size={18} />, who: "Tourism boards", question: "Has our country's travel recovered since COVID?", answer: "Each country page compares today with 2019 and forecasts arrivals and air passengers to 2030, benchmarked against everyone else.", to: "/countries/TH", cta: "See an example" },
  { icon: <Tag size={18} />, who: "Travel agencies", question: "Where are the deals right now?", answer: "An anomaly detector flags fares far below what the model expects: flash-sale style deals worth passing on to customers.", to: "/analytics", cta: "View deals" },
  { icon: <Wallet size={18} />, who: "Investors & analysts", question: "Which travel markets are growing fastest?", answer: "Forecasts with uncertainty ranges and statistically tested drivers (wealth, tourism, competition) support market-sizing decisions.", to: "/insights", cta: "Read AI insights" },
  { icon: <Newspaper size={18} />, who: "Journalists & researchers", question: "What's the story in the data?", answer: "Ask the AI Copilot in plain English; it queries the database and replies with tables and numbers you can cite.", to: "/insights", cta: "Ask Copilot" },
  { icon: <GraduationCap size={18} />, who: "Students & learners", question: "How is a real data product built?", answer: "Every step is visible: data pipeline, statistics, machine learning, forecasting, AI agents and a modern web app.", to: "/about", cta: "Data & methods" },
];

const STACK: { group: string; icon: ReactNode; items: [string, string][] }[] = [
  { group: "Data pipeline", icon: <Workflow size={16} />, items: [["Python · pandas · NumPy", "extract, clean & conform"], ["DuckDB", "columnar analytics warehouse, versioned builds"], ["Data-quality checks", "17 automated assertions per run"]] },
  { group: "Statistics & ML", icon: <FlaskConical size={16} />, items: [["statsmodels", "STL seasonality, damped ETS forecasts + backtests"], ["scikit-learn", "gradient boosting, IsolationForest, KMeans"], ["SciPy", "Welch, Mann-Whitney, Kruskal, Spearman, Wilcoxon"], ["networkx", "PageRank & betweenness on the route graph"]] },
  { group: "AI", icon: <Sparkles size={16} />, items: [["Google Gemini (free tier)", "with automatic fallback across models"], ["Tool-calling agent", "writes SQL in a read-only sandbox"], ["Grounded prompts", "fact packs only, validated JSON output"]] },
  { group: "Backend", icon: <Server size={16} />, items: [["FastAPI", "40+ JSON endpoints, gzip"], ["Auth", "bcrypt + versioned JWT, rate limits"], ["Integrations", "OpenSky live radar · Resend email"]] },
  { group: "Frontend", icon: <Layers size={16} />, items: [["React · TypeScript · Vite", "code-split SPA"], ["MapLibre GL", "3D satellite globe, WebGL aircraft layer"], ["Recharts · Framer Motion", "validated colour-blind-safe palette, scroll animations"]] },
];

const FAQ = [
  ["Are the ticket prices real?", "No. They're modelled. There is no free, worldwide airfare feed, so fares come from a transparent market model built on the real route network, real distances, real airlines and real holiday calendars. Every chart using them is labelled \"Modelled fares\". Patterns (book early, avoid Fridays) are what to rely on, not exact prices."],
  ["Is the live map real?", "Yes. Aircraft positions come from the OpenSky Network's ADS-B radar network. The site refreshes the snapshot regularly and smoothly moves each plane along its heading in between."],
  ["Which data is 100% real?", "Airports, the 35,000-route network, which airlines fly each route, World Bank travel and economic statistics, holiday calendars and live aircraft. The country Demand Index uses only real data."],
  ["How accurate are the predictions?", "The fare model is within about 9% on fares it never saw; the deal detector catches 9 in 10 planted anomalies with 90% precision; country forecasts were within ~15% when tested on 2017–2019."],
  ["Can the AI make things up?", "It's instructed to use only the numbers it is given, its answers are validated before display, and Copilot looks facts up in the database rather than relying on memory. Treat it like a sharp junior analyst: check the important numbers."],
  ["Is my account data safe?", "Passwords are never stored, only salted bcrypt hashes. Sessions use signed tokens, login attempts are rate-limited, and your watchlist and feedback stay in the app's own database."],
];

/* --------------------------------------------------------------- pieces */
function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="stack" style={{ gap: 10 }}>
      {FAQ.map(([q, a], i) => (
        <Reveal key={q} delay={i * 0.04}>
          <div className="glass" style={{ overflow: "hidden" }}>
            <button onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i} className="row between"
              style={{ width: "100%", padding: "16px 20px", background: "none", border: 0, cursor: "pointer", textAlign: "left" }}>
              <h3 style={{ fontSize: "1rem" }}>{q}</h3>
              <ChevronDown size={18} style={{ flexShrink: 0, transition: "transform 0.25s", transform: open === i ? "rotate(180deg)" : undefined }} />
            </button>
            <AnimatePresence initial={false}>
              {open === i && (
                <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25 }}>
                  <p className="muted" style={{ padding: "0 20px 18px", fontSize: "0.92rem" }}>{a}</p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </Reveal>
      ))}
    </div>
  );
}

function Architecture() {
  const box = (title: string, sub: string, tone: "real" | "proc" | "ai" | "ui") => {
    const styles = {
      real: { borderColor: "rgba(54,169,160,0.45)", background: "rgba(230,248,245,0.75)" },
      proc: { borderColor: "rgba(124,106,230,0.42)", background: "rgba(237,233,254,0.75)" },
      ai: { borderColor: "rgba(224,139,103,0.45)", background: "rgba(255,240,231,0.8)" },
      ui: { borderColor: "rgba(220,107,130,0.42)", background: "rgba(253,238,242,0.78)" },
    }[tone];
    return (
      <div className="glass" style={{ padding: "12px 14px", borderColor: styles.borderColor, background: styles.background, textAlign: "center" }}>
        <b style={{ fontSize: "0.88rem" }}>{title}</b>
        <div className="faint" style={{ fontSize: "0.74rem", marginTop: 2 }}>{sub}</div>
      </div>
    );
  };
  const arrow = <div aria-hidden className="faint" style={{ textAlign: "center", fontSize: "1.2rem", lineHeight: 1 }}>↓</div>;
  return (
    <div className="glass card" role="img" aria-label="Architecture: data sources flow through the pipeline into the warehouse, analytics and AI, served by an API to the website">
      <div className="grid g-4" style={{ gap: 10 }}>
        {box("OurAirports", "airports & countries", "real")}{box("OpenFlights", "35k routes & airlines", "real")}
        {box("World Bank API", "6 indicators, 2000–2025", "real")}{box("OpenSky", "live ADS-B aircraft", "real")}
      </div>
      {arrow}
      <div className="grid g-3" style={{ gap: 10 }}>
        {box("Extract & cache", "retrying downloads", "proc")}{box("Transform + 17 DQ checks", "joins, distances, holidays", "proc")}{box("Fare simulator", "3M modelled observations", "proc")}
      </div>
      {arrow}
      <div className="grid g-1" style={{ gap: 10 }}>{box("DuckDB warehouse", "versioned file + atomic pointer swap: zero-downtime refreshes", "proc")}</div>
      {arrow}
      <div className="grid g-3" style={{ gap: 10 }}>
        {box("Analytics marts", "STL · ETS · SciPy tests · PageRank", "proc")}{box("Machine learning", "GBM fares · IsolationForest · KMeans", "proc")}{box("AI layer", "Gemini insights · SQL-agent Copilot", "ai")}
      </div>
      {arrow}
      <div className="grid g-2" style={{ gap: 10 }}>
        {box("FastAPI", "REST · auth · rate limits · Resend · OpenSky cache", "ui")}{box("React website", "maps · charts · chat · accounts", "ui")}
      </div>
      <div className="legend" style={{ marginTop: 14, justifyContent: "center" }}>
        <span><i style={{ background: "var(--series-3)" }} />Real data sources</span><span><i style={{ background: "var(--series-1)" }} />Processing & analytics</span>
        <span><i style={{ background: "var(--series-2)" }} />AI</span><span><i style={{ background: "var(--series-4)" }} />Serving layer</span>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- page */
export default function Project() {
  const meta = useQuery({ queryKey: ["meta"], queryFn: () => get<Meta>("/meta") });
  const live = useQuery({ queryKey: ["live-summary"], queryFn: () => get<{ count: number }>("/live/summary") });
  const c = meta.data?.counts;
  const models = meta.data?.analytics?.models;

  return (
    <div className="page container">
      {/* hero */}
      <Reveal>
        <div style={{ maxWidth: 860, margin: "24px auto 0", textAlign: "center" }}>
          <span className="eyebrow" style={{ justifyContent: "center" }}><Sparkles size={13} /> About the project</span>
          <h1 style={{ marginTop: 16 }}>Flight demand, <span className="gradient-text">made easy to understand.</span></h1>
          <p className="muted" style={{ fontSize: "1.12rem", marginTop: 18 }}>
            FLYDemand turns the world's air-travel data into clear answers: <b style={{ color: "var(--text)" }}>where people are flying, what it costs,
            when to book, and which destinations are about to boom</b>. No spreadsheets or data skills needed.
          </p>
          <div className="hero-cta" style={{ justifyContent: "center" }}>
            <Link to="/live" className="btn btn-primary"><Satellite size={16} />See live flights</Link>
            <a href="#use-cases" className="btn btn-gold"><Users size={16} />Who is it for?</a>
            <a href="#tech" className="btn">For the technical crowd <ArrowRight size={15} /></a>
          </div>
        </div>
      </Reveal>

      {/* numbers */}
      <Stagger className="grid g-4 section">
        {[
          ["Countries covered", c ? `${int(c.countries_with_indicators)}` : "…", <Map size={16} key="a" />],
          ["Real flight routes", c ? big(c.network_routes) : "…", <Plane size={16} key="b" />],
          ["Fare observations analysed", c ? big(c.fare_observations) : "…", <BarChart3 size={16} key="c" />],
          ["Aircraft flying right now", live.data ? int(live.data.count) : "…", <Radar size={16} key="d" />],
        ].map(([label, value, icon]) => (
          <StaggerItem key={label as string}>
            <div className="glass stat hover-lift" style={{ textAlign: "center" }}>
              <div className="stat-icon" style={{ margin: "0 auto 8px" }}>{icon}</div>
              <div className="stat-value">{value}</div>
              <div className="stat-label" style={{ justifyContent: "center" }}>{label}</div>
            </div>
          </StaggerItem>
        ))}
      </Stagger>

      {/* plain english */}
      <section className="section">
        <SectionHead eyebrow="In plain English" title="What FLYDemand does">Think of it as a weather forecast, but for air travel demand and ticket prices.</SectionHead>
        <Stagger className="grid g-4">
          {PLAIN.map((p) => (
            <StaggerItem key={p.title}>
              <div className="glass card hover-lift" style={{ height: "100%" }}>
                <div className="stat-icon" style={{ marginBottom: 12 }}>{p.icon}</div>
                <h3>{p.title}</h3>
                <p className="muted" style={{ fontSize: "0.9rem", marginTop: 6 }}>{p.text}</p>
              </div>
            </StaggerItem>
          ))}
        </Stagger>
      </section>

      {/* how it works */}
      <section className="section">
        <SectionHead eyebrow="How it works" title="Four simple steps, repeated automatically" />
        <div className="grid g-4" style={{ position: "relative" }}>
          {STEPS.map((s, i) => (
            <Reveal key={s.title} delay={i * 0.1}>
              <div className="glass card" style={{ height: "100%" }}>
                <div className="row between">
                  <div className="stat-icon">{s.icon}</div>
                  <span style={{ fontFamily: "var(--display)", fontWeight: 800, fontSize: "2rem", color: "rgba(224,139,103,0.42)" }}>0{i + 1}</span>
                </div>
                <h3 style={{ marginTop: 12 }}>{s.title}</h3>
                <p className="muted" style={{ fontSize: "0.9rem", marginTop: 6 }}>{s.text}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* use cases */}
      <section className="section" id="use-cases" style={{ scrollMarginTop: 90 }}>
        <SectionHead eyebrow={<><BriefcaseBusiness size={13} /> Use cases</>} title="Who uses it, and for what">
          Real questions FLYDemand answers, and where to find each answer.
        </SectionHead>
        <Stagger className="grid g-2">
          {USE_CASES.map((u) => (
            <StaggerItem key={u.who}>
              <div className="glass card hover-lift" style={{ height: "100%", display: "flex", flexDirection: "column" }}>
                <div className="row" style={{ gap: 12 }}>
                  <div className="stat-icon">{u.icon}</div>
                  <div><div className="faint" style={{ fontSize: "0.72rem", textTransform: "uppercase", letterSpacing: "0.1em" }}>{u.who}</div>
                    <h3 style={{ fontSize: "1.02rem" }}>"{u.question}"</h3></div>
                </div>
                <p className="muted" style={{ fontSize: "0.9rem", margin: "12px 0 14px", flex: 1 }}>{u.answer}</p>
                <Link to={u.to} className="btn btn-sm" style={{ alignSelf: "start" }}>{u.cta} <ArrowRight size={13} /></Link>
              </div>
            </StaggerItem>
          ))}
        </Stagger>
      </section>

      {/* technical */}
      <section className="section" id="tech" style={{ scrollMarginTop: 90 }}>
        <SectionHead eyebrow={<><Server size={13} /> Under the hood</>} title="For the technical reader">
          A full data product: an automated ETL pipeline into a versioned analytical warehouse, statistics and machine learning,
          a grounded LLM layer, a secured REST API and a WebGL-powered web app.
        </SectionHead>
        <Reveal><Architecture /></Reveal>

        <div className="grid g-3" style={{ marginTop: 18 }}>
          {STACK.map((g, i) => (
            <Reveal key={g.group} delay={i * 0.05}>
              <div className="glass card" style={{ height: "100%" }}>
                <div className="row" style={{ marginBottom: 10 }}><span className="stat-icon" style={{ width: 30, height: 30 }}>{g.icon}</span><h3>{g.group}</h3></div>
                <div className="stack" style={{ gap: 8 }}>
                  {g.items.map(([k, v]) => (
                    <div key={k} style={{ fontSize: "0.86rem" }}><b>{k}</b><div className="faint">{v}</div></div>
                  ))}
                </div>
              </div>
            </Reveal>
          ))}
          <Reveal delay={0.25}>
            <div className="glass card" style={{ height: "100%" }}>
              <div className="row" style={{ marginBottom: 10 }}><span className="stat-icon" style={{ width: 30, height: 30 }}><LineChart size={16} /></span><h3>Model quality (live)</h3></div>
              <div className="stack" style={{ gap: 8, fontSize: "0.86rem" }}>
                <div><b>Fare model error</b><div className="faint">{models ? `${pct(models.fare_model?.mape, 1)} MAPE · R² ${models.fare_model?.r2_log?.toFixed(3)}` : "…"}</div></div>
                <div><b>Deal detector</b><div className="faint">{models ? `${pct(models.anomaly_detector?.precision, 0)} precision · ${pct(models.anomaly_detector?.recall, 0)} recall` : "…"}</div></div>
                <div><b>Forecast backtest</b><div className="faint">{models ? `${pct(models.forecast_median_backtest_mape, 0)} median error (2017–19)` : "…"}</div></div>
                <div><b>Market segments</b><div className="faint">{models ? `k = ${models.segmentation?.k}, silhouette ${models.segmentation?.silhouette?.toFixed(2)}` : "…"}</div></div>
              </div>
            </div>
          </Reveal>
        </div>

        <Reveal>
          <div className="glass card" style={{ marginTop: 18 }}>
            <h3 style={{ marginBottom: 10 }}>Engineering decisions worth knowing</h3>
            <div className="grid g-2" style={{ gap: 14, fontSize: "0.88rem" }}>
              <p className="muted"><b style={{ color: "var(--text)" }}>Honest data.</b> No free global fare feed exists, so fares are simulated on the real network and labelled everywhere; demand rankings use only real data.</p>
              <p className="muted"><b style={{ color: "var(--text)" }}>COVID-aware forecasting.</b> 2020–22 is masked as a shock; series that end mid-crisis forecast from the 2019 baseline instead of the crash.</p>
              <p className="muted"><b style={{ color: "var(--text)" }}>No leakage.</b> Seat load is excluded from the fare model because travellers can't see it, and it would hide the season and weekday effects.</p>
              <p className="muted"><b style={{ color: "var(--text)" }}>Safe AI.</b> The Copilot's SQL runs read-only, sandboxed from files and network; LLM JSON is schema-validated before it can reach the UI.</p>
              <p className="muted"><b style={{ color: "var(--text)" }}>Free-tier resilience.</b> LLM calls walk a model fallback chain on 404/429/503; live radar is cached and dead-reckoned to respect API quotas.</p>
              <p className="muted"><b style={{ color: "var(--text)" }}>Zero-downtime refresh.</b> Each pipeline run writes a new warehouse version and flips a pointer; readers switch on their next request.</p>
            </div>
            <Link to="/about" className="btn btn-sm" style={{ marginTop: 14 }}>Sources & licences <ArrowRight size={13} /></Link>
          </div>
        </Reveal>
      </section>

      {/* FAQ */}
      <section className="section">
        <SectionHead eyebrow="FAQ" title="Good questions" />
        <Faq />
      </section>

      <Reveal>
        <div className="glass card section" style={{ textAlign: "center", padding: 36 }}>
          <h2>Ready to explore?</h2>
          <p className="muted" style={{ margin: "10px auto 20px", maxWidth: 520 }}>Start with the live map, or ask the AI Copilot anything about the world's air travel.</p>
          <div className="hero-cta" style={{ justifyContent: "center", marginTop: 0 }}>
            <Link to="/live" className="btn btn-primary"><Satellite size={16} />Live map</Link>
            <Link to="/insights" className="btn btn-gold"><Bot size={16} />Ask Copilot</Link>
          </div>
        </div>
      </Reveal>
    </div>
  );
}
