import { useQuery } from "@tanstack/react-query";
import { Database, ExternalLink, FlaskConical } from "lucide-react";
import { Link } from "react-router-dom";
import { Card, Reveal, SectionHead, Stagger, StaggerItem } from "../components/ui";
import { get } from "../lib/api";
import { int, pct } from "../lib/format";
import type { Meta } from "../lib/types";

const STEPS = [
  ["Extract", "Cached downloads of OurAirports, OpenFlights and six World Bank indicators for 2000–2025."],
  ["Transform", "Cleaning, joins, great-circle distances and 17 automated data-quality checks."],
  ["Simulate", "A calibrated fare & demand model on the real network: distance taper, competition, carrier type, hemisphere seasonality, real holiday calendars, booking curve, noise and rare anomalies."],
  ["Analyse", "DuckDB marts, STL seasonality, ETS forecasts with backtests, gradient boosting, IsolationForest, KMeans, SciPy tests and networkx centrality."],
  ["Serve", "FastAPI with a versioned warehouse swap (zero downtime), sandboxed SQL for the AI Copilot, cached LLM insights."],
];

export default function About() {
  const meta = useQuery({ queryKey: ["meta"], queryFn: () => get<Meta>("/meta") });
  const m = meta.data;
  return (
    <div className="page container">
      <SectionHead eyebrow="Data & methods" title="How FLYDemand works">
        What is real, what is modelled, and how each number is produced.
      </SectionHead>
      <Stagger className="grid g-3">
        {(m?.sources ?? []).map((s) => (
          <StaggerItem key={s.name}>
            <div className="glass card" style={{ height: "100%" }}>
              <div className="row between"><h3>{s.name}</h3><span className={`badge ${s.kind === "real" ? "badge-real" : "badge-sim"}`}>{s.kind === "real" ? <Database size={11} /> : <FlaskConical size={11} />}{s.kind}</span></div>
              {s.license && <p className="faint" style={{ fontSize: "0.8rem", marginTop: 6 }}>License: {s.license}</p>}
              {s.note && <p className="muted" style={{ fontSize: "0.85rem", marginTop: 6 }}>{s.note}</p>}
              {s.url && <a href={s.url} target="_blank" rel="noreferrer" className="row" style={{ color: "var(--gold)", fontSize: "0.82rem", marginTop: 10 }}>Source <ExternalLink size={12} /></a>}
            </div>
          </StaggerItem>
        ))}
        <StaggerItem>
          <div className="glass card" style={{ height: "100%" }}>
            <div className="row between"><h3>OpenSky Network</h3><span className="badge badge-live">live</span></div>
            <p className="muted" style={{ fontSize: "0.85rem", marginTop: 6 }}>Real-time ADS-B aircraft positions for the live map, cached and dead-reckoned between snapshots.</p>
            <a href="https://opensky-network.org" target="_blank" rel="noreferrer" className="row" style={{ color: "var(--gold)", fontSize: "0.82rem", marginTop: 10 }}>Source <ExternalLink size={12} /></a>
          </div>
        </StaggerItem>
      </Stagger>

      <section className="section">
        <SectionHead eyebrow="Pipeline" title="From raw data to insight" />
        <div className="stack" style={{ gap: 12 }}>
          {STEPS.map(([t, d], i) => (
            <Reveal key={t} delay={i * 0.05}>
              <div className="glass card row" style={{ alignItems: "start", gap: 16 }}>
                <div className="stat-icon" style={{ flexShrink: 0, fontFamily: "var(--display)", fontWeight: 700 }}>{i + 1}</div>
                <div><h3>{t}</h3><p className="muted" style={{ fontSize: "0.9rem", marginTop: 4 }}>{d}</p></div>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {m && (
        <section className="section">
          <Reveal>
            <Card title="Model quality (latest build)">
              <div className="grid g-4" style={{ fontSize: "0.9rem" }}>
                <div><div className="faint">Fare model MAPE</div><b>{pct(m.analytics.models?.fare_model?.mape, 1)}</b></div>
                <div><div className="faint">Anomaly precision / recall</div><b>{pct(m.analytics.models?.anomaly_detector?.precision, 0)} / {pct(m.analytics.models?.anomaly_detector?.recall, 0)}</b></div>
                <div><div className="faint">Forecast backtest MAPE</div><b>{pct(m.analytics.models?.forecast_median_backtest_mape, 0)}</b></div>
                <div><div className="faint">Fare observations</div><b>{int(m.counts.fare_observations)}</b></div>
              </div>
              <p className="faint" style={{ fontSize: "0.8rem", marginTop: 12 }}>See every check in the <Link to="/analytics" style={{ color: "var(--gold)" }}>Analytics Lab</Link>.</p>
            </Card>
          </Reveal>
        </section>
      )}
    </div>
  );
}
