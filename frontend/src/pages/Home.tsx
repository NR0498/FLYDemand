import { useQuery } from "@tanstack/react-query";
import { motion, useScroll, useTransform } from "framer-motion";
import { ArrowRight, Bot, Building2, Database, FlaskConical, Gauge, Globe, LineChart, Plane, Radar, Satellite, Sparkles, Tag } from "lucide-react";
import { useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Area, CartesianGrid, ComposedChart, Line, LineChart as RLineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { axisProps, ChartTooltip, gridProps, Legend, SERIES } from "../components/charts/theme";
import HeroGlobe from "../components/HeroGlobe";
import InsightsPanel from "../components/InsightsPanel";
import { Card, DataBadge, ErrorState, Loading, Reveal, SectionHead, Stagger, StaggerItem, Stat, TierBadge } from "../components/ui";
import { get } from "../lib/api";
import { big, date, flag, int, km, num, pct, usd } from "../lib/format";
import type { Meta, Rec } from "../lib/types";

function useOverview() {
  return useQuery({ queryKey: ["overview"], queryFn: () => get<Rec>("/overview") });
}

function Hero() {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const y = useTransform(scrollYProgress, [0, 1], [0, 120]);
  const opacity = useTransform(scrollYProgress, [0, 0.8], [1, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [1, 0.85]);
  const routes = useQuery({ queryKey: ["net-map"], queryFn: () => get<Rec[]>("/network/map", { limit: 160 }) });
  const hubs = useQuery({ queryKey: ["hubs-150"], queryFn: () => get<Rec[]>("/network/hubs", { limit: 150 }) });
  const live = useQuery({ queryKey: ["live-summary"], queryFn: () => get<Rec>("/live/summary"), refetchInterval: 120_000 });

  return (
    <section className="hero" ref={ref}>
      <div className="container hero-grid">
        <motion.div style={{ y, opacity }}>
          <motion.span className="eyebrow" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }}>
            <span className="live-dot" /> {live.data ? `${int(live.data.count)} aircraft in the air right now` : "Global flight demand intelligence"}
          </motion.span>
          <motion.h1 style={{ marginTop: 18 }} initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2, duration: 0.8, ease: [0.22, 1, 0.36, 1] }}>
            See where the world <span className="gradient-text">wants to fly.</span>
          </motion.h1>
          <motion.p className="lead" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35, duration: 0.8 }}>
            Live air traffic, 35,000 real routes, World Bank demand data and machine-learning fare models,
            with an AI analyst that turns it all into decisions for travellers, hotels and airlines.
          </motion.p>
          <motion.div className="hero-cta" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }}>
            <Link to="/live" className="btn btn-primary"><Satellite size={16} />Open live map</Link>
            <Link to="/insights" className="btn btn-gold"><Sparkles size={16} />AI market insights</Link>
            <Link to="/analytics" className="btn">Explore analytics <ArrowRight size={15} /></Link>
          </motion.div>
        </motion.div>
        <motion.div className="hero-visual" style={{ scale }} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}>
          {routes.data && hubs.data && <HeroGlobe routes={routes.data as any} hubs={hubs.data as any} />}
        </motion.div>
      </div>
      <div className="scroll-cue"><span>Scroll</span><motion.span animate={{ y: [0, 6, 0] }} transition={{ repeat: Infinity, duration: 1.6 }}>↓</motion.span></div>
    </section>
  );
}

function Kpis() {
  const meta = useQuery({ queryKey: ["meta"], queryFn: () => get<Meta>("/meta") });
  const ov = useOverview();
  const c = meta.data?.counts;
  const k = ov.data?.kpis;
  return (
    <Stagger className="grid g-4">
      <StaggerItem><Stat label="Airports mapped" value={c ? int(c.airports) : "…"} sub={`${c ? int(c.network_routes) : "…"} real routes`} icon={<Globe size={16} />} /></StaggerItem>
      <StaggerItem><Stat label="Fare observations" value={c ? big(c.fare_observations) : "…"} sub={`${k ? k.routes : "…"} routes · ${k ? k.origin_countries : "…"} countries`} icon={<Database size={16} />} accent="gold" /></StaggerItem>
      <StaggerItem><Stat label="Typical saving booking early" value={k ? pct(k.savings_vs_last_minute, 0) : "…"} sub={k ? `best ~${num(k.best_lead_days)} days out vs last-minute` : ""} icon={<Tag size={16} />} accent="teal" /></StaggerItem>
      <StaggerItem><Stat label="Peak-day premium" value={k ? pct(k.peak_day_premium, 0, true) : "…"} sub="Fri/Sun vs Tue/Wed departures" icon={<Gauge size={16} />} accent="red" /></StaggerItem>
    </Stagger>
  );
}

function FareIndex() {
  const ov = useOverview();
  if (ov.isLoading) return <Loading height={300} />;
  if (ov.error) return <ErrorState error={ov.error} />;
  const data = ov.data!.fare_index_daily as Rec[];
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <div className="chart" role="img" aria-label="Global daily fare index with trend">
        <ResponsiveContainer>
          <ComposedChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
            <defs>
              <linearGradient id="fi" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={SERIES[0]} stopOpacity={0.35} /><stop offset="100%" stopColor={SERIES[0]} stopOpacity={0} /></linearGradient>
            </defs>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="departure_date" {...axisProps} tickFormatter={(d) => date(d)} minTickGap={40} />
            <YAxis {...axisProps} domain={["auto", "auto"]} width={50} />
            <Tooltip content={ChartTooltip({ fmt: (v) => num(v, 1), title: (l) => date(l, { weekday: "short", month: "short", day: "numeric" }), names: { fare_index: "Daily index", trend: "Trend (STL)" } })} />
            <Area type="monotone" dataKey="fare_index" stroke={SERIES[0]} strokeWidth={2} fill="url(#fi)" dot={false} activeDot={{ r: 4 }} />
            <Line type="monotone" dataKey="trend" stroke={SERIES[1]} strokeWidth={2} dot={false} strokeDasharray="5 4" />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="row between wrap" style={{ marginTop: 8 }}>
        <Legend items={[{ label: "Daily fare index (100 = route average)", color: SERIES[0] }, { label: "Trend (STL)", color: SERIES[1], dashed: true }]} />
        <span className="faint" style={{ fontSize: "0.75rem" }}>Weekly zig-zag = weekday pricing · today {date(today)}</span>
      </div>
    </>
  );
}

function WorldForecast() {
  const ov = useOverview();
  if (ov.isLoading) return <Loading height={300} />;
  if (ov.error) return <ErrorState error={ov.error} />;
  const rows = (ov.data!.world_forecast as Rec[]).filter((r) => r.indicator === "air_passengers" && r.year >= 2005);
  const data = rows.map((r) => ({ year: r.year, actual: r.actual, forecast: r.forecast, band: r.lower != null ? [r.lower, r.upper] : null }));
  const lastActual = [...data].reverse().find((d) => d.actual != null);
  if (lastActual) { const i = data.indexOf(lastActual); data[i] = { ...lastActual, forecast: lastActual.actual }; }
  return (
    <>
      <div className="chart" role="img" aria-label="World air passengers, actual and forecast to 2030">
        <ResponsiveContainer>
          <ComposedChart data={data} margin={{ top: 8, right: 8, left: -4, bottom: 0 }}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="year" {...axisProps} />
            <YAxis {...axisProps} tickFormatter={(v) => big(v)} width={52} />
            <Tooltip content={ChartTooltip({ fmt: (v) => (Array.isArray(v) ? `${big(v[0])}–${big(v[1])}` : big(v)), names: { actual: "Actual", forecast: "Forecast (ETS)", band: "95% interval" } })} />
            <Area dataKey="band" stroke="none" fill={SERIES[1]} fillOpacity={0.16} />
            <Line dataKey="actual" stroke={SERIES[0]} strokeWidth={2} dot={false} connectNulls={false} />
            <Line dataKey="forecast" stroke={SERIES[1]} strokeWidth={2} strokeDasharray="5 4" dot={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <Legend items={[{ label: "Actual (World Bank)", color: SERIES[0] }, { label: "Forecast", color: SERIES[1], dashed: true }, { label: "95% interval", color: "rgba(224,139,103,0.35)" }]} />
    </>
  );
}

function TopMarkets() {
  const ov = useOverview();
  const nav = useNavigate();
  if (ov.isLoading) return <Loading height={300} />;
  const list = ov.data!.top_countries as Rec[];
  return (
    <div className="stack" style={{ gap: 8 }}>
      {list.map((c, i) => (
        <motion.button key={c.iso2} onClick={() => nav(`/countries/${c.iso2}`)} className="row" initial={{ opacity: 0, x: -16 }} whileInView={{ opacity: 1, x: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.05 }}
          style={{ background: "none", border: 0, cursor: "pointer", padding: "4px 0", textAlign: "left", width: "100%" }}>
          <span className="faint mono" style={{ width: 20 }}>{i + 1}</span>
          <span style={{ width: 170 }}>{flag(c.iso2)} {c.country}</span>
          <span style={{ flex: 1, height: 8, borderRadius: 999, background: "rgba(165,148,249,0.16)" }}>
            <motion.span style={{ display: "block", height: "100%", borderRadius: 999, background: "linear-gradient(90deg, var(--lavender), var(--purple))" }} initial={{ width: 0 }} whileInView={{ width: `${c.demand_index}%` }} viewport={{ once: true }} transition={{ duration: 0.9, delay: 0.1 + i * 0.05 }} />
          </span>
          <b className="mono" style={{ width: 36, textAlign: "right" }}>{num(c.demand_index)}</b>
          <TierBadge tier={c.tier} />
        </motion.button>
      ))}
    </div>
  );
}

function TopRoutes() {
  const ov = useOverview();
  const nav = useNavigate();
  if (ov.isLoading) return <Loading height={300} />;
  const rows = ov.data!.top_routes as Rec[];
  const max = Math.max(...rows.map((r) => r.pax_per_day));
  return (
    <div className="table-wrap">
      <table className="data">
        <thead><tr><th>Route</th><th>Cities</th><th className="num">Distance</th><th className="num">Median fare*</th><th>Daily passengers*</th><th>Segment</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.route} className="clickable" onClick={() => nav(`/routes/${r.route}`)}>
              <td><b>{r.route}</b></td>
              <td className="muted">{r.origin_city} → {r.destination_city}</td>
              <td className="num">{km(r.distance_km)}</td>
              <td className="num">{usd(r.median_fare)}</td>
              <td className="bar-cell"><div className="bar" style={{ width: `${(r.pax_per_day / max) * 70}%` }} /><span className="mono" style={{ paddingLeft: 4 }}>{int(r.pax_per_day)}</span></td>
              <td><span className="tag">{r.segment}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const FEATURES = [
  { to: "/live", icon: <Radar size={18} />, title: "Live satellite map", text: "Every airborne aircraft on a 3D satellite globe, updated from OpenSky, plus today's departures." },
  { to: "/routes", icon: <Plane size={18} />, title: "Route explorer", text: "400 routes across 79 countries: fares, booking curves, carriers, weekday effects and deals." },
  { to: "/countries", icon: <Building2 size={18} />, title: "Destination demand index", text: "Which countries and cities are hotspots, scored on tourism, growth, connectivity and spend." },
  { to: "/analytics", icon: <FlaskConical size={18} />, title: "Analytics lab", text: "Hypothesis tests, STL seasonality, network centrality, ML fare drivers and market segments." },
  { to: "/predict", icon: <LineChart size={18} />, title: "Fare predictor", text: "Predict the fare curve for any of 35,000 real routes and find the cheapest day to book." },
  { to: "/insights", icon: <Bot size={18} />, title: "AI analyst & Copilot", text: "Free LLM insights grounded in the data, plus a chatbot that queries the warehouse for you." },
];

export default function Home() {
  return (
    <>
      <Hero />
      <div className="container" style={{ position: "relative", zIndex: 1, paddingBottom: 80 }}>
        <Kpis />

        <section className="section">
          <SectionHead eyebrow={<><Sparkles size={13} /> AI analyst</>} title="What the data says right now"
            actions={<Link to="/insights" className="btn btn-sm">All insights <ArrowRight size={14} /></Link>}>
            Generated by a free LLM from the latest analytics. Every number below is pulled from the warehouse, not invented.
          </SectionHead>
          <Reveal><div className="glass card"><InsightsPanel compact /></div></Reveal>
        </section>

        <section className="section">
          <SectionHead eyebrow="Market pulse" title="Prices & demand, globally" />
          <div className="grid g-2">
            <Reveal><Card title="Global fare index" subtitle="Economy fares quoted 30 days out, indexed per route" badge={<DataBadge kind="simulated" />}><FareIndex /></Card></Reveal>
            <Reveal delay={0.1}><Card title="World air passengers to 2030" subtitle="Damped ETS forecast, COVID years masked" badge={<DataBadge kind="real" />}><WorldForecast /></Card></Reveal>
          </div>
        </section>

        <section className="section">
          <div className="grid g-2">
            <Reveal><Card title="Top destination markets" subtitle="Destination Demand Index (0–100)" badge={<DataBadge kind="real" />}
              actions={<Link to="/countries" className="btn btn-sm">All markets</Link>}><TopMarkets /></Card></Reveal>
            <Reveal delay={0.1}><Card title="Booking curve" subtitle="Median fare by days before departure" badge={<DataBadge kind="simulated" />}><BookingMini /></Card></Reveal>
          </div>
        </section>

        <section className="section">
          <SectionHead eyebrow="Busiest corridors" title="Top routes by daily passengers"
            actions={<Link to="/routes" className="btn btn-sm">Route explorer <ArrowRight size={14} /></Link>} />
          <Reveal><div className="glass card"><TopRoutes /><p className="faint" style={{ fontSize: "0.72rem", marginTop: 10 }}>*Modelled fares & loads on the real route/carrier network.</p></div></Reveal>
        </section>

        <section className="section">
          <SectionHead eyebrow="Platform" title="Everything in one place" />
          <Stagger className="grid g-3">
            {FEATURES.map((f) => (
              <StaggerItem key={f.to}>
                <Link to={f.to} className="glass card hover-lift" style={{ display: "block", height: "100%" }}>
                  <div className="stat-icon" style={{ marginBottom: 12 }}>{f.icon}</div>
                  <h3>{f.title}</h3>
                  <p className="muted" style={{ fontSize: "0.88rem", marginTop: 6 }}>{f.text}</p>
                </Link>
              </StaggerItem>
            ))}
          </Stagger>
        </section>
      </div>
    </>
  );
}

function BookingMini() {
  const q = useQuery({ queryKey: ["booking-curve"], queryFn: () => get<Rec>("/analytics/booking-curve") });
  if (q.isLoading) return <Loading height={300} />;
  if (q.error) return <ErrorState error={q.error} />;
  const emp = q.data!.empirical as Rec[];
  const leads = [...new Set(emp.map((r) => r.lead_days))].sort((a, b) => b - a);
  const data = leads.map((l) => {
    const row: Rec = { lead: l };
    for (const h of ["short", "medium", "long"]) {
      const m = emp.filter((r) => r.lead_days === l && r.haul === h && r.carrier_type === "Full-service")[0];
      row[h] = m?.median_fare;
    }
    return row;
  });
  return (
    <>
      <div className="chart" role="img" aria-label="Fare index by days before departure">
        <ResponsiveContainer>
          <RLineChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="lead" {...axisProps} reversed={false} tickFormatter={(v) => `${v}d`} />
            <YAxis {...axisProps} width={56} tickFormatter={(v) => `$${v}`} />
            <Tooltip content={ChartTooltip({ fmt: (v) => usd(v), title: (l) => `${l} days before departure`, names: { short: "Short-haul", medium: "Medium-haul", long: "Long-haul" } })} />
            <Line dataKey="short" stroke={SERIES[0]} strokeWidth={2} dot={{ r: 3 }} />
            <Line dataKey="medium" stroke={SERIES[1]} strokeWidth={2} dot={{ r: 3 }} />
            <Line dataKey="long" stroke={SERIES[2]} strokeWidth={2} dot={{ r: 3 }} />
          </RLineChart>
        </ResponsiveContainer>
      </div>
      <Legend items={[{ label: "Short-haul", color: SERIES[0] }, { label: "Medium-haul", color: SERIES[1] }, { label: "Long-haul", color: SERIES[2] }]} />
      <p className="faint" style={{ fontSize: "0.75rem", marginTop: 6 }}>Median full-service economy fare. Every haul gets sharply pricier inside ~3 weeks.</p>
    </>
  );
}

