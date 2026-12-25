import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Database, FlaskConical, Network, ShieldCheck, Sparkles, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { axisProps, ChartTooltip, CURSOR_FILL, gridProps, INK2, Legend, SERIES } from "../components/charts/theme";
import { Card, DataBadge, ErrorState, Loading, Reveal, SectionHead, Segmented, Stagger, StaggerItem } from "../components/ui";
import { get } from "../lib/api";
import { CONTINENTS, date, int, num, pct, pValue, usd } from "../lib/format";
import type { Rec } from "../lib/types";

const useApi = <T,>(key: string, path: string, params?: Rec) => useQuery({ queryKey: [key, params], queryFn: () => get<T>(path, params) });

/* ------------------------------------------------------------------ tests */
function Tests() {
  const q = useApi<Rec[]>("tests", "/analytics/tests");
  if (q.isLoading) return <Loading height={300} />;
  if (q.error) return <ErrorState error={q.error} />;
  const fmtEffect = (t: Rec) => ["rho", "r", "epsilon-squared"].includes(t.effect_label) ? `${t.effect_label === "epsilon-squared" ? "ε²" : t.effect_label === "rho" ? "ρ" : "r"} = ${num(t.effect, 2)}` : pct(t.effect, 1, true);
  return (
    <Stagger className="grid g-4">
      {q.data!.map((t) => (
        <StaggerItem key={t.test}>
          <div className="glass card hover-lift" style={{ height: "100%" }}>
            <div className="row between" style={{ marginBottom: 8 }}>
              <DataBadge kind={t.data === "real" ? "real" : "simulated"} />
              {t.significant
                ? <span className="row" style={{ gap: 4, fontSize: "0.75rem", color: "var(--good)", fontWeight: 600 }}><CheckCircle2 size={13} />significant</span>
                : <span className="row" style={{ gap: 4, fontSize: "0.75rem", color: "var(--text-3)" }}><XCircle size={13} />not significant</span>}
            </div>
            <p style={{ fontSize: "0.9rem", fontWeight: 600 }}>{t.question}</p>
            <div className="stat-value" style={{ fontSize: "1.6rem", color: "var(--gold)" }}>{fmtEffect(t)}</div>
            <p className="faint" style={{ fontSize: "0.75rem" }}>{t.method} · {pValue(t.p_value)} · n = {int(t.n)}</p>
          </div>
        </StaggerItem>
      ))}
    </Stagger>
  );
}

/* ------------------------------------------------------------------ drivers */
function Drivers() {
  const q = useApi<Rec>("drivers", "/analytics/drivers");
  const bc = useApi<Rec>("booking-curve", "/analytics/booking-curve");
  if (q.isLoading) return <Loading height={300} />;
  if (q.error) return <ErrorState error={q.error} />;
  const imp = (q.data!.importance as Rec[]).filter((r) => r.share > 0.001);
  const m = q.data!.model as Rec;
  return (
    <div className="grid g-2">
      <Card title="What drives the price?" subtitle="Permutation importance · gradient-boosted model on 300k fares" badge={<DataBadge kind="model" />}>
        <div className="chart" style={{ height: Math.max(240, imp.length * 30) }} role="img" aria-label="Feature importance">
          <ResponsiveContainer>
            <BarChart data={imp} layout="vertical" margin={{ top: 0, right: 48, left: 10, bottom: 0 }}>
              <XAxis type="number" {...axisProps} tickFormatter={(v) => pct(v, 0)} />
              <YAxis type="category" dataKey="label" {...axisProps} width={170} interval={0} />
              <Tooltip cursor={{ fill: CURSOR_FILL }} content={ChartTooltip({ fmt: (v) => pct(v, 1), names: { share: "Share of explained variance" } })} />
              <Bar dataKey="share" fill={SERIES[0]} radius={[0, 6, 6, 0]} barSize={14} label={{ position: "right", fill: INK2, fontSize: 11, formatter: (v: any) => pct(v, 1) }} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        {m && <p className="faint" style={{ fontSize: "0.78rem", marginTop: 8 }}>Hold-out accuracy: R² {num(m.r2_log, 3)} (log fare) · MAPE {pct(m.mape, 1)} on {int(m.test_rows)} unseen fares. Seat load is excluded on purpose: travellers can't see it, and it would hide the season and weekday effects.</p>}
      </Card>
      <Card title="Booking curve: data vs model" subtitle="Fare index by days before departure (100 = cheapest lead time)" badge={<DataBadge kind="simulated" />}>
        {bc.data ? <BookingCurve data={bc.data} /> : <Loading height={300} />}
      </Card>
    </div>
  );
}

function BookingCurve({ data }: { data: Rec }) {
  const [haul, setHaul] = useState("medium");
  const emp = data.empirical as Rec[];
  const pdp = Object.fromEntries((data.model_pdp as Rec[]).map((r) => [r.lead_days, r.index]));
  const rows = [...new Set(emp.map((r) => r.lead_days))].sort((a, b) => b - a).map((l) => {
    const obs = emp.filter((r) => r.lead_days === l && r.haul === haul);
    const w = obs.reduce((a, r) => a + r.n, 0);
    return { lead: l, observed: w ? obs.reduce((a, r) => a + r.fare_index * r.n, 0) / w : undefined, model: pdp[l] };
  });
  return (
    <>
      <div className="row" style={{ marginBottom: 8 }}><Segmented value={haul} onChange={setHaul} options={[{ value: "short", label: "Short" }, { value: "medium", label: "Medium" }, { value: "long", label: "Long" }]} /></div>
      <div className="chart" role="img" aria-label="Booking curve">
        <ResponsiveContainer>
          <LineChart data={rows} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="lead" {...axisProps} tickFormatter={(v) => `${v}d`} />
            <YAxis {...axisProps} domain={[90, "auto"]} width={50} />
            <Tooltip content={ChartTooltip({ fmt: (v) => num(v, 0), title: (l) => `${l} days before departure`, names: { observed: "Observed fares", model: "ML model (all else equal)" } })} />
            <Line dataKey="observed" stroke={SERIES[0]} strokeWidth={2} dot={{ r: 3 }} />
            <Line dataKey="model" stroke={SERIES[1]} strokeWidth={2} strokeDasharray="5 4" dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <Legend items={[{ label: "Observed fares", color: SERIES[0] }, { label: "ML partial dependence", color: SERIES[1], dashed: true }]} />
      <p className="faint" style={{ fontSize: "0.75rem", marginTop: 6 }}>The model's curve tracks the observed one: it learned the booking-window effect rather than memorising routes. Prices climb steeply inside ~3 weeks.</p>
    </>
  );
}

/* ------------------------------------------------------------------ seasonality */
function Seasonality() {
  const [cont, setCont] = useState("World");
  const q = useApi<Rec>("seasonality", "/analytics/seasonality", { continent: cont });
  const data = useMemo(() => (q.data?.daily as Rec[] | undefined)?.map((r) => ({ ...r, d: r.departure_date.slice(0, 10) })) ?? [], [q.data]);
  const weekly = useMemo(() => {
    const by: Record<number, number[]> = {};
    for (const r of data) { const dow = new Date(r.d).getUTCDay(); (by[dow] ??= []).push((r as Rec).weekly); }
    return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day, i) => ({ day, v: by[i] ? by[i].reduce((a, b) => a + b, 0) / by[i].length : 0 }));
  }, [data]);
  return (
    <div className="grid g-3">
      <Card className="span-2" title="STL decomposition of the fare index" subtitle="statsmodels STL, weekly period, robust fit" badge={<DataBadge kind="simulated" />}
        actions={<select className="select" style={{ width: 170 }} value={cont} onChange={(e) => setCont(e.target.value)} aria-label="Destination continent">
          {Object.entries(CONTINENTS).map(([k, v]) => <option key={k} value={k}>{k === "World" ? "World" : `→ ${v}`}</option>)}</select>}>
        {q.isLoading ? <Loading height={300} /> : (
          <>
            <div className="chart" role="img" aria-label="Fare index and trend">
              <ResponsiveContainer>
                <ComposedChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="d" {...axisProps} tickFormatter={(v) => date(v)} minTickGap={40} />
                  <YAxis {...axisProps} domain={["auto", "auto"]} width={50} />
                  <Tooltip content={ChartTooltip({ fmt: (v) => num(v, 1), title: (l) => date(l, { weekday: "short", month: "short", day: "numeric" }), names: { fare_index: "Observed", trend: "Trend" } })} />
                  <Line dataKey="fare_index" stroke={SERIES[0]} strokeWidth={1.5} dot={false} strokeOpacity={0.8} />
                  <Line dataKey="trend" stroke={SERIES[1]} strokeWidth={2.5} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <Legend items={[{ label: "Observed index", color: SERIES[0] }, { label: "Trend (season + holidays)", color: SERIES[1] }]} />
          </>
        )}
      </Card>
      <Card title="Weekly component" subtitle="Index points added by departure weekday">
        <div className="chart" role="img" aria-label="Weekly seasonal component">
          <ResponsiveContainer>
            <BarChart data={weekly} margin={{ top: 16, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="day" {...axisProps} />
              <YAxis {...axisProps} width={44} />
              <ReferenceLine y={0} stroke="rgba(113,105,145,0.35)" />
              <Tooltip cursor={{ fill: CURSOR_FILL }} content={ChartTooltip({ fmt: (v) => `${v > 0 ? "+" : ""}${num(v, 1)} pts`, names: { v: "Weekly effect" } })} />
              <Bar dataKey="v" radius={[4, 4, 4, 4]} barSize={24}>
                {weekly.map((w) => <Cell key={w.day} fill={w.v >= 0 ? SERIES[3] : SERIES[2]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <Legend items={[{ label: "Pricier days", color: SERIES[3] }, { label: "Cheaper days", color: SERIES[2] }]} />
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ segments */
function Segments() {
  const q = useApi<Rec>("segments", "/analytics/segments");
  if (q.isLoading) return <Loading height={260} />;
  if (q.error) return <ErrorState error={q.error} />;
  const prof = q.data!.profiles as Rec[];
  const meta = q.data!.meta as Rec;
  const sil = Object.entries(meta.silhouette_by_k as Record<string, number>).map(([k, v]) => ({ k: Number(k), v }));
  return (
    <div className="grid g-3">
      <Stagger className="grid g-2 span-2">
        {prof.map((s) => (
          <StaggerItem key={s.segment}>
            <div className="glass card hover-lift" style={{ height: "100%" }}>
              <div className="row between"><h3>{s.segment}</h3><span className="tag">{s.routes} routes</span></div>
              <div className="grid g-3" style={{ gap: 8, marginTop: 12, fontSize: "0.82rem" }}>
                <div><div className="faint">Distance</div><b>{int(s.distance_km)} km</b></div>
                <div><div className="faint">$/100 km</div><b>{usd(s.fare_per_100km, 1)}</b></div>
                <div><div className="faint">Carriers</div><b>{num(s.n_carriers, 0)}</b></div>
                <div><div className="faint">Low-cost share</div><b>{pct(s.lcc_share, 0)}</b></div>
                <div><div className="faint">Load factor</div><b>{pct(s.avg_load_factor, 0)}</b></div>
                <div><div className="faint">Volatility</div><b>{pct(s.fare_cv, 0)}</b></div>
              </div>
              <Link to={`/routes?segment=${encodeURIComponent(s.segment)}`} className="btn btn-sm" style={{ marginTop: 12 }}>See routes</Link>
            </div>
          </StaggerItem>
        ))}
      </Stagger>
      <Card title="Choosing k" subtitle={`KMeans silhouette score · chose k = ${meta.k}`} badge={<DataBadge kind="model" />}>
        <div className="chart chart-sm" role="img" aria-label="Silhouette by k">
          <ResponsiveContainer>
            <BarChart data={sil} margin={{ top: 16, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid {...gridProps} />
              <XAxis dataKey="k" {...axisProps} tickFormatter={(v) => `k=${v}`} />
              <YAxis {...axisProps} width={44} tickFormatter={(v) => num(v, 2)} />
              <Tooltip cursor={{ fill: CURSOR_FILL }} content={ChartTooltip({ fmt: (v) => num(v, 3), names: { v: "Silhouette" } })} />
              <Bar dataKey="v" radius={[4, 4, 0, 0]} barSize={26}>{sil.map((s) => <Cell key={s.k} fill={s.k === meta.k ? SERIES[1] : SERIES[0]} fillOpacity={s.k === meta.k ? 1 : 0.55} />)}</Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="faint" style={{ fontSize: "0.78rem" }}>Segments are named automatically from their two most distinctive traits versus all routes.</p>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ network */
function NetworkSection() {
  const hubs = useApi<Rec[]>("hubs-15", "/network/hubs", { limit: 15 });
  const flows = useApi<Rec[]>("flows", "/network/flows");
  const names: Record<string, string> = { AF: "Africa", AS: "Asia", EU: "Europe", NA: "N. America", OC: "Oceania", SA: "S. America" };
  const conts = ["AF", "AS", "EU", "NA", "OC", "SA"];
  const max = Math.max(...(flows.data ?? []).map((f) => f.routes), 1);
  const ramp = (v: number) => { // single-hue pastel iris ramp on light surface
    const t = Math.sqrt(v / max);
    return `rgba(124,106,230,${0.08 + t * 0.72})`;
  };
  return (
    <div className="grid g-2">
      <Card title="World's most central airports" subtitle="PageRank over the 35k-route directed graph" badge={<DataBadge kind="real" />}>
        {hubs.isLoading ? <Loading height={300} /> : (
          <div className="chart" style={{ height: 420 }} role="img" aria-label="Top hubs by PageRank">
            <ResponsiveContainer>
              <BarChart data={hubs.data!.map((h) => ({ ...h, label: `${h.iata} · ${h.city}`, pr: h.pagerank * 1000 }))} layout="vertical" margin={{ top: 0, right: 40, left: 10, bottom: 0 }}>
                <XAxis type="number" {...axisProps} tickFormatter={(v) => num(v, 1)} />
                <YAxis type="category" dataKey="label" {...axisProps} width={150} interval={0} />
                <Tooltip cursor={{ fill: CURSOR_FILL }} content={ChartTooltip({ fmt: (v, r) => `${num(v, 2)}‰ · ${r?.payload?.destinations} destinations`, names: { pr: "PageRank" } })} />
                <Bar dataKey="pr" fill={SERIES[0]} radius={[0, 4, 4, 0]} barSize={14} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>
      <Card title="Route flows between continents" subtitle="Number of direct routes · row = origin, column = destination" badge={<DataBadge kind="real" />}>
        {flows.isLoading ? <Loading height={300} /> : (
          <div className="table-wrap">
            <table className="data" style={{ tableLayout: "fixed" }}>
              <thead><tr><th>From ↓ To →</th>{conts.map((c) => <th key={c} className="num">{names[c]}</th>)}</tr></thead>
              <tbody>{conts.map((o) => (
                <tr key={o}><td><b>{names[o]}</b></td>{conts.map((d) => {
                  const f = flows.data!.find((x) => x.from === o && x.to === d);
                  const v = f?.routes ?? 0;
                  return <td key={d} className="num" title={`${names[o]} → ${names[d]}: ${int(v)} routes`}
                    style={{ background: ramp(v), border: "2px solid #ffffff", borderRadius: 8, color: v / max > 0.35 ? "#ffffff" : "var(--text)" }}>{int(v)}</td>;
                })}</tr>))}</tbody>
            </table>
          </div>
        )}
        <p className="faint" style={{ fontSize: "0.78rem", marginTop: 10 }}>The diagonal dominates: most flying is intra-continental. Europe→Asia and North America↔Europe are the biggest cross-continent corridors.</p>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ anomalies */
function Deals() {
  const [kind, setKind] = useState<"deal" | "price_spike">("deal");
  const q = useApi<Rec>("anoms", "/analytics/anomalies", { kind, limit: 15, upcoming_only: true });
  const det = q.data?.detector as Rec | undefined;
  return (
    <Card title="Fare anomaly detector" subtitle="Model residuals + IsolationForest, validated against the simulator's injected flash sales and surges" badge={<DataBadge kind="model" />}
      actions={<Segmented value={kind} onChange={setKind} options={[{ value: "deal", label: "Deals" }, { value: "price_spike", label: "Spikes" }]} />}>
      {det && (
        <div className="row wrap" style={{ gap: 18, marginBottom: 12, fontSize: "0.85rem" }}>
          <span><span className="faint">Precision</span> <b>{pct(det.precision, 0)}</b></span>
          <span><span className="faint">Recall</span> <b>{pct(det.recall, 0)}</b></span>
          <span><span className="faint">Scored</span> <b>{int(det.rows_scored)}</b> fares</span>
          <span><span className="faint">Flagged</span> <b>{int(det.flagged)}</b></span>
        </div>
      )}
      {q.isLoading ? <Loading height={260} /> : (
        <div className="table-wrap"><table className="data">
          <thead><tr><th>Route</th><th>Airline</th><th>Cabin</th><th>Departs</th><th className="num">Fare</th><th className="num">Expected</th><th className="num">Difference</th></tr></thead>
          <tbody>{(q.data!.items as Rec[]).map((a, i) => (
            <tr key={i}><td><Link to={`/routes/${a.route}`}><b>{a.route}</b></Link></td><td>{a.airline}</td><td className="muted">{a.cabin}</td><td>{date(a.departure_date)}</td>
              <td className="num"><b>{usd(a.fare_usd)}</b></td><td className="num muted">{usd(a.predicted_fare)}</td>
              <td className="num" style={{ color: a.kind === "deal" ? "var(--good)" : "var(--critical)", fontWeight: 600 }}>{pct(a.pct_vs_expected, 0, true)}</td></tr>))}
            {!(q.data!.items as Rec[]).length && <tr><td colSpan={7} className="empty">No upcoming {kind === "deal" ? "deals" : "spikes"} detected.</td></tr>}</tbody>
        </table></div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ carriers + DQ */
function Carriers() {
  const q = useApi<Rec[]>("carriers", "/analytics/carriers", { limit: 16 });
  if (q.isLoading) return <Loading height={300} />;
  const data = (q.data ?? []).filter((c) => c.fare_per_100km).sort((a, b) => a.fare_per_100km - b.fare_per_100km);
  return (
    <Card title="Price per 100 km by airline" subtitle="Most-networked carriers in the sample · economy" badge={<DataBadge kind="simulated" />}>
      <div className="chart" style={{ height: Math.max(300, data.length * 26) }} role="img" aria-label="Fare per 100km by carrier">
        <ResponsiveContainer>
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 48, left: 10, bottom: 0 }}>
            <XAxis type="number" {...axisProps} tickFormatter={(v) => `$${v}`} />
            <YAxis type="category" dataKey="airline" {...axisProps} width={150} interval={0} />
            <Tooltip cursor={{ fill: CURSOR_FILL }} content={ChartTooltip({ fmt: (v, r) => `${usd(v, 1)} · ${r?.payload?.routes} routes`, names: { fare_per_100km: "$/100 km" }, title: (l, p) => `${l}${p?.is_lcc ? " (low-cost)" : ""}` })} />
            <Bar dataKey="fare_per_100km" radius={[0, 4, 4, 0]} barSize={13}>{data.map((c) => <Cell key={c.carrier} fill={c.is_lcc ? SERIES[1] : SERIES[0]} />)}</Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <Legend items={[{ label: "Full-service", color: SERIES[0] }, { label: "Low-cost", color: SERIES[1] }]} />
    </Card>
  );
}

function DataQuality() {
  const q = useApi<Rec>("dq", "/dq");
  const meta = useApi<Rec>("meta", "/meta");
  if (q.isLoading) return <Loading height={200} />;
  const checks = q.data!.checks as Rec[];
  const timings = meta.data?.analytics?.timings as Record<string, number> | undefined;
  return (
    <div className="grid g-2">
      <Card title="Pipeline data-quality checks" subtitle={`${checks.filter((c) => c.passed).length}/${checks.length} passing on the latest build`} badge={<span className="tag"><ShieldCheck size={11} /> automated</span>}>
        <div className="table-wrap" style={{ maxHeight: 360, overflowY: "auto" }}><table className="data">
          <thead><tr><th>Dataset</th><th>Check</th><th className="num">Value</th><th>Status</th></tr></thead>
          <tbody>{checks.map((c, i) => (
            <tr key={i}><td className="muted">{c.dataset}</td><td>{c.check.replaceAll("_", " ")}</td><td className="num">{int(c.value)}</td>
              <td>{c.passed ? <span className="row" style={{ gap: 4, color: "var(--good)", fontWeight: 600 }}><CheckCircle2 size={13} />pass</span> : <span className="row" style={{ gap: 4, color: "var(--critical)", fontWeight: 600 }}><XCircle size={13} />fail</span>}</td></tr>))}</tbody>
        </table></div>
      </Card>
      <Card title="Analytics jobs" subtitle="Run time per job on the latest build (seconds)">
        {timings && (
          <div className="chart" style={{ height: 360 }} role="img" aria-label="Analytics job timings">
            <ResponsiveContainer>
              <BarChart data={Object.entries(timings).map(([k, v]) => ({ k: k.replaceAll("_", " "), v })).sort((a, b) => b.v - a.v)} layout="vertical" margin={{ top: 0, right: 40, left: 10, bottom: 0 }}>
                <XAxis type="number" {...axisProps} />
                <YAxis type="category" dataKey="k" {...axisProps} width={150} interval={0} />
                <Tooltip cursor={{ fill: CURSOR_FILL }} content={ChartTooltip({ fmt: (v) => `${num(v, 2)} s`, names: { v: "Run time" } })} />
                <Bar dataKey="v" fill={SERIES[2]} radius={[0, 4, 4, 0]} barSize={12} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>
    </div>
  );
}

export default function Analytics() {
  return (
    <div className="page container">
      <SectionHead eyebrow={<><FlaskConical size={13} /> Analytics lab</>} title="The evidence behind every insight">
        Statistical tests, machine learning and graph analytics run on every pipeline build: DuckDB · statsmodels · scikit-learn · SciPy · networkx.
      </SectionHead>

      <section className="section" style={{ marginTop: 24 }}>
        <SectionHead eyebrow="SciPy" title="Hypothesis tests">Patterns you can see in charts, tested for significance. Real-data tests use World Bank indicators.</SectionHead>
        <Tests />
      </section>
      <section className="section"><SectionHead eyebrow="scikit-learn" title="Fare drivers & booking curve" /><Reveal><Drivers /></Reveal></section>
      <section className="section"><SectionHead eyebrow="statsmodels" title="Seasonality" /><Reveal><Seasonality /></Reveal></section>
      <section className="section"><SectionHead eyebrow="KMeans" title="Market segments">Routes clustered on distance, price, volatility, competition, low-cost share and demand.</SectionHead><Segments /></section>
      <section className="section"><SectionHead eyebrow={<><Network size={13} /> networkx</>} title="The global route network" /><Reveal><NetworkSection /></Reveal></section>
      <section className="section"><SectionHead eyebrow={<><Sparkles size={13} /> Anomaly detection</>} title="Deals & price spikes" /><Reveal><Deals /></Reveal></section>
      <section className="section"><SectionHead eyebrow="Carriers" title="Who charges what" /><Reveal><Carriers /></Reveal></section>
      <section className="section"><SectionHead eyebrow={<><Database size={13} /> Pipeline</>} title="Data quality & lineage" /><Reveal><DataQuality /></Reveal></section>
    </div>
  );
}
