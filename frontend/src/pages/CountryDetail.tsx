import { useQuery } from "@tanstack/react-query";
import { Building2, Globe, Network, Plane, TrendingUp, Wallet } from "lucide-react";
import { useMemo } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, Line, PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { axisProps, ChartTooltip, gridProps, Legend, SERIES } from "../components/charts/theme";
import InsightsPanel from "../components/InsightsPanel";
import { Card, DataBadge, ErrorState, Loading, Reveal, Stagger, StaggerItem, Stat, TierBadge } from "../components/ui";
import { get } from "../lib/api";
import { big, flag, km, num, pct, usd } from "../lib/format";
import type { Rec } from "../lib/types";

function ForecastChart({ rows, indicator, quality }: { rows: Rec[]; indicator: string; quality?: Rec }) {
  const data = useMemo(() => {
    const r = rows.filter((x) => x.indicator === indicator && x.year >= 2005).map((x) => ({ year: x.year, actual: x.actual, forecast: x.forecast, band: x.lower != null ? [x.lower, x.upper] : null }));
    const last = [...r].reverse().find((x) => x.actual != null && x.year <= (quality?.last_actual_year ?? 9999));
    if (last) { const i = r.indexOf(last); r[i] = { ...last, forecast: last.forecast ?? last.actual }; }
    return r;
  }, [rows, indicator, quality]);
  if (!data.length) return <div className="empty">No World Bank series for this indicator.</div>;
  return (
    <>
      <div className="chart" role="img" aria-label={`${indicator} history and forecast`}>
        <ResponsiveContainer>
          <ComposedChart data={data} margin={{ top: 8, right: 8, left: -4, bottom: 0 }}>
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="year" {...axisProps} />
            <YAxis {...axisProps} tickFormatter={(v) => big(v)} width={52} />
            <Tooltip content={ChartTooltip({ fmt: (v) => (Array.isArray(v) ? `${big(v[0])}–${big(v[1])}` : big(v)), names: { actual: "Actual", forecast: "Forecast", band: "95% interval" } })} />
            <Area dataKey="band" stroke="none" fill={SERIES[1]} fillOpacity={0.16} />
            <Line dataKey="actual" stroke={SERIES[0]} strokeWidth={2} dot={false} />
            <Line dataKey="forecast" stroke={SERIES[1]} strokeWidth={2} strokeDasharray="5 4" dot={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="row between wrap">
        <Legend items={[{ label: "Actual", color: SERIES[0] }, { label: "Forecast (ETS)", color: SERIES[1], dashed: true }]} />
        {quality && <span className="faint" style={{ fontSize: "0.75rem" }}>{quality.basis} · {pct(quality.cagr_to_2030, 1, true)}/yr · backtest error {pct(quality.backtest_mape, 0)}</span>}
      </div>
    </>
  );
}

export default function CountryDetail() {
  const { iso2 = "" } = useParams();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ["country", iso2], queryFn: () => get<Rec>(`/countries/${iso2}`) });
  if (q.isLoading) return <div className="page container"><Loading height={500} /></div>;
  if (q.error || !q.data) return <div className="page container"><ErrorState error={q.error ?? "Not found"} /></div>;
  const d = q.data;
  const p = d.profile as Rec | null;
  const conn = d.connectivity as Rec | null;
  const fq = Object.fromEntries((d.forecast_quality as Rec[]).map((r) => [r.indicator, r]));
  const radar = p ? [
    { k: "Tourism scale", v: p.score_tourism_scale }, { k: "Growth", v: p.score_tourism_growth },
    { k: "Air recovery", v: p.score_air_recovery }, { k: "Connectivity", v: p.score_connectivity }, { k: "Visitor spend", v: p.score_spend_per_visitor },
  ] : [];

  return (
    <div className="page container">
      <Reveal>
        <div className="row between wrap" style={{ marginBottom: 22, gap: 12 }}>
          <div className="stack" style={{ gap: 6 }}>
            <span className="eyebrow"><Globe size={13} /> {d.country.continent_name} · {p?.income_level ?? ""}</span>
            <h1 style={{ fontSize: "clamp(1.9rem,4.5vw,3rem)" }}>{flag(iso2)} {d.country.country}</h1>
            {p && <div className="row wrap"><TierBadge tier={p.tier} /><span className="muted">Rank #{p.rank} worldwide · Demand index <b className="gradient-text">{num(p.demand_index)}</b>/100</span></div>}
          </div>
          <DataBadge kind="real" />
        </div>
      </Reveal>

      <Stagger className="grid g-4">
        <StaggerItem><Stat label="Tourist arrivals" value={big(p?.tourism_arrivals)} sub={p?.tourism_arrivals_year ? `latest: ${p.tourism_arrivals_year}` : ""} icon={<Plane size={16} />} /></StaggerItem>
        <StaggerItem><Stat label="Tourism growth to 2030" value={pct(p?.tourism_cagr_to_2030, 1, true)} sub="per year (ETS forecast)" icon={<TrendingUp size={16} />} accent="gold" /></StaggerItem>
        <StaggerItem><Stat label="Air passengers vs 2019" value={pct(p?.air_recovery_vs_2019, 0)} sub={`${big(p?.air_passengers)} carried`} icon={<Building2 size={16} />} accent="teal" /></StaggerItem>
        <StaggerItem><Stat label="Spend per visitor" value={usd(p?.spend_per_visitor_usd)} sub={`${conn ? conn.countries_reached : "–"} countries reached by air`} icon={<Wallet size={16} />} accent="red" /></StaggerItem>
      </Stagger>

      <section className="section grid g-3">
        <Reveal>
          <Card title="Why this score" subtitle="Percentile vs all countries (0–100)">
            {radar.length ? (
              <div className="chart" role="img" aria-label="Demand index components">
                <ResponsiveContainer>
                  <RadarChart data={radar} outerRadius="72%">
                    <PolarGrid stroke="rgba(255,255,255,0.1)" />
                    <PolarAngleAxis dataKey="k" tick={{ fill: "#bdb4d1", fontSize: 11 }} />
                    <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} />
                    <Radar dataKey="v" stroke={SERIES[0]} strokeWidth={2} fill={SERIES[0]} fillOpacity={0.3} />
                    <Tooltip content={ChartTooltip({ fmt: (v) => num(v), names: { v: "Percentile" } })} />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            ) : <div className="empty">Not enough indicators to score.</div>}
          </Card>
        </Reveal>
        <Reveal delay={0.05} className="span-2">
          <Card title="International tourist arrivals" subtitle="World Bank history + forecast to 2030"><ForecastChart rows={d.forecast} indicator="tourism_arrivals" quality={fq.tourism_arrivals} /></Card>
        </Reveal>
      </section>

      <section className="section grid g-2">
        <Reveal><Card title="Air passengers carried" subtitle="Registered carriers · COVID years masked for the model"><ForecastChart rows={d.forecast} indicator="air_passengers" quality={fq.air_passengers} /></Card></Reveal>
        <Reveal delay={0.1}>
          <Card title="Top international destinations" subtitle="Direct routes from this country, by destination">
            {(d.destinations as Rec[]).length ? (
              <div className="chart" style={{ height: Math.max(220, (d.destinations as Rec[]).length * 22) }} role="img" aria-label="Routes by destination country">
                <ResponsiveContainer>
                  <BarChart data={d.destinations} layout="vertical" margin={{ top: 0, right: 30, left: 10, bottom: 0 }}>
                    <XAxis type="number" {...axisProps} />
                    <YAxis type="category" dataKey="country" {...axisProps} width={130} interval={0} />
                    <Tooltip cursor={{ fill: "rgba(255,255,255,0.04)" }} content={ChartTooltip({ fmt: (v) => `${v} routes`, names: { routes: "Direct routes" } })} />
                    <Bar dataKey="routes" fill={SERIES[2]} radius={[0, 4, 4, 0]} barSize={12} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : <div className="empty">No international routes in the network.</div>}
          </Card>
        </Reveal>
      </section>

      <section className="section grid g-2">
        <Reveal>
          <Card title="Gateway airports" subtitle="Network centrality (PageRank) on 35k real routes" badge={<span className="tag"><Network size={11} /> networkx</span>}>
            <div className="table-wrap"><table className="data">
              <thead><tr><th>Airport</th><th>City</th><th className="num">Destinations</th><th className="num">Int'l countries</th><th className="num">Hub score</th><th className="num">World rank</th></tr></thead>
              <tbody>{(d.hubs as Rec[]).map((h) => (
                <tr key={h.iata}><td><b>{h.iata}</b></td><td className="muted">{h.city}</td><td className="num">{h.destinations}</td><td className="num">{h.intl_countries_served}</td><td className="num">{num(h.hub_score)}</td><td className="num">#{h.global_rank}</td></tr>))}</tbody>
            </table></div>
          </Card>
        </Reveal>
        <Reveal delay={0.1}>
          <Card title="Analysed routes" subtitle="Touching this country · modelled fares" badge={<DataBadge kind="simulated" />}>
            {(d.routes as Rec[]).length ? (
              <div className="table-wrap" style={{ maxHeight: 360, overflowY: "auto" }}><table className="data">
                <thead><tr><th>Route</th><th>Cities</th><th className="num">Distance</th><th className="num">Median fare</th></tr></thead>
                <tbody>{(d.routes as Rec[]).map((r) => (
                  <tr key={r.route} className="clickable" onClick={() => nav(`/routes/${r.route}`)}><td><b>{r.route}</b></td><td className="muted">{r.origin_city} → {r.destination_city}</td><td className="num">{km(r.distance_km)}</td><td className="num">{usd(r.median_fare)}</td></tr>))}</tbody>
              </table></div>
            ) : <div className="empty">None of the 400 simulated routes touch this country yet. <Link to="/predict" style={{ color: "var(--gold)" }}>Use the fare predictor</Link> for any real route.</div>}
          </Card>
        </Reveal>
      </section>

      <section className="section">
        <Reveal><div className="glass card"><InsightsPanel scope="country" keyId={iso2} /></div></Reveal>
      </section>
    </div>
  );
}
