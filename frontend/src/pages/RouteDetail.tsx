import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, Bookmark, BookmarkPlus, CalendarDays, Plane, Tag, TrendingDown, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ComposedChart, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis, Area } from "recharts";
import { axisProps, ChartTooltip, gridProps, Legend, SERIES } from "../components/charts/theme";
import InsightsPanel from "../components/InsightsPanel";
import { Card, DataBadge, ErrorState, Loading, Reveal, Segmented, Stagger, StaggerItem, Stat } from "../components/ui";
import { api, get } from "../lib/api";
import { useAuth } from "../lib/auth";
import { date, DOW, int, km, pct, usd } from "../lib/format";
import type { Rec } from "../lib/types";

function WatchButton({ route }: { route: string }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const wl = useQuery({ queryKey: ["watchlist"], queryFn: () => get<{ route: string }[]>("/me/watchlist"), enabled: !!user });
  const watching = wl.data?.some((w) => w.route === route);
  const m = useMutation({
    mutationFn: () => (watching ? api(`/me/watchlist/${route}`, { method: "DELETE" }) : api("/me/watchlist", { body: { route } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["watchlist"] }),
  });
  if (!user) return <Link to="/login" className="btn btn-sm"><BookmarkPlus size={14} />Sign in to watch</Link>;
  return (
    <button className={`btn btn-sm ${watching ? "btn-gold" : ""}`} onClick={() => m.mutate()} disabled={m.isPending}>
      {watching ? <><Bookmark size={14} fill="currentColor" />Watching</> : <><BookmarkPlus size={14} />Watch route</>}
    </button>
  );
}

export default function RouteDetail() {
  const { route = "" } = useParams();
  const [cabin, setCabin] = useState("Economy");
  const q = useQuery({ queryKey: ["route", route], queryFn: () => get<Rec>(`/routes/${route}`) });
  const d = q.data;

  const lead = useMemo(() => (d?.lead_curve as Rec[] | undefined)?.filter((r) => r.cabin === cabin).sort((a, b) => b.lead_days - a.lead_days) ?? [], [d, cabin]);
  const cabins = useMemo(() => [...new Set((d?.lead_curve as Rec[] | undefined)?.map((r) => r.cabin) ?? [])], [d]);
  const carriers = useMemo(() => (d?.carriers as Rec[] | undefined)?.filter((r) => r.cabin === "Economy") ?? [], [d]);

  if (q.isLoading) return <div className="page container"><Loading height={500} /></div>;
  if (q.error || !d) return <div className="page container"><ErrorState error={q.error ?? "Route not found"} /></div>;
  const s = d.summary as Rec;
  const [o, dst] = route.split("-");
  const today = new Date().toISOString().slice(0, 10);
  const daily: Rec[] = (d.daily as Rec[]).map((r) => ({ ...r, departure_date: r.departure_date.slice(0, 10) }));

  return (
    <div className="page container">
      <Reveal>
        <div className="row between wrap" style={{ gap: 12, marginBottom: 22 }}>
          <div className="stack" style={{ gap: 6 }}>
            <span className="eyebrow"><Plane size={13} /> {s.haul}-haul · {s.is_domestic ? "domestic" : "international"} · {s.segment}</span>
            <h1 style={{ fontSize: "clamp(1.8rem,4vw,2.8rem)" }}>{s.origin_city} <span className="gradient-text">→</span> {s.destination_city}</h1>
            <p className="muted">{route} · {km(s.distance_km)} · {s.n_carriers} operating carriers ({s.n_lcc} low-cost)</p>
          </div>
          <div className="row wrap">
            <DataBadge kind="simulated" />
            {d.reverse_exists && <Link to={`/routes/${dst}-${o}`} className="btn btn-sm"><ArrowLeftRight size={14} />Reverse</Link>}
            <Link to={`/predict?o=${o}&d=${dst}`} className="btn btn-sm"><Tag size={14} />Predict a date</Link>
            <WatchButton route={route} />
          </div>
        </div>
      </Reveal>

      <Stagger className="grid g-4">
        <StaggerItem><Stat label="Median economy fare" value={usd(s.median_fare)} sub={`p90 ${usd(s.p90_fare)} · min ${usd(s.min_fare)}`} icon={<Tag size={16} />} /></StaggerItem>
        <StaggerItem><Stat label="Best time to book" value={`${s.best_lead_days} days`} sub={`${usd(s.best_lead_fare)} vs ${usd(s.last_minute_fare)} last-minute`} icon={<CalendarDays size={16} />} accent="gold" /></StaggerItem>
        <StaggerItem><Stat label="Booking early saves" value={pct(s.savings_vs_last_minute, 0)} sub={`Fri/Sun premium ${pct(s.peak_day_premium, 0, true)}`} icon={<TrendingDown size={16} />} accent="teal" /></StaggerItem>
        <StaggerItem><Stat label="Passengers / day" value={int(s.pax_per_day)} sub={`load factor ${pct(s.avg_load_factor, 0)}`} icon={<Users size={16} />} accent="red" /></StaggerItem>
      </Stagger>

      <section className="section grid g-2">
        <Reveal>
          <Card title="Fare by booking lead time" subtitle="Median with 10–90% range, by cabin" actions={cabins.length > 1 ? <Segmented value={cabin} onChange={setCabin} options={cabins.map((c) => ({ value: c, label: c.replace("Premium Economy", "Prem. Eco") }))} /> : undefined}>
            <div className="chart" role="img" aria-label="Fare against days before departure">
              <ResponsiveContainer>
                <ComposedChart data={lead.map((r) => ({ ...r, band: [r.p10, r.p90] }))} margin={{ top: 22, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="lead_days" {...axisProps} tickFormatter={(v) => `${v}d`} />
                  <YAxis {...axisProps} tickFormatter={(v) => `$${v}`} width={56} />
                  <Tooltip content={ChartTooltip({ fmt: (v) => (Array.isArray(v) ? `${usd(v[0])}–${usd(v[1])}` : usd(v)), title: (l) => `${l} days before departure`, names: { median_fare: "Median", band: "10–90% range" } })} />
                  <Area dataKey="band" stroke="none" fill={SERIES[0]} fillOpacity={0.16} />
                  <Line dataKey="median_fare" stroke={SERIES[0]} strokeWidth={2} dot={{ r: 4, fill: SERIES[0], stroke: "#15111d", strokeWidth: 2 }} />
                  <ReferenceLine x={s.best_lead_days} stroke={SERIES[1]} strokeDasharray="4 4" label={{ value: "best", fill: "#e6c15a", fontSize: 11, position: "top" }} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <Legend items={[{ label: "Median fare", color: SERIES[0] }, { label: "10–90% range", color: "rgba(139,108,240,0.35)" }, { label: "Cheapest lead time", color: SERIES[1], dashed: true }]} />
          </Card>
        </Reveal>
        <Reveal delay={0.1}>
          <Card title="Daily fares & demand" subtitle="Economy, quoted 30 days ahead · shaded = public-holiday window">
            <div className="chart" role="img" aria-label="Daily median fare over departure dates">
              <ResponsiveContainer>
                <LineChart data={daily} margin={{ top: 22, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="departure_date" {...axisProps} tickFormatter={(v) => date(v)} minTickGap={40} />
                  <YAxis {...axisProps} tickFormatter={(v) => `$${v}`} width={56} domain={["auto", "auto"]} />
                  <Tooltip content={ChartTooltip({ fmt: (v) => usd(v), title: (l, p) => `${date(l, { weekday: "short", month: "short", day: "numeric" })}${p?.holiday ? " · holiday window" : ""}`, names: { median_fare: "Median fare", min_fare: "Cheapest carrier" } })} />
                  {daily.filter((r) => r.holiday).map((r) => <ReferenceLine key={r.departure_date} x={r.departure_date} stroke="rgba(224,70,75,0.22)" strokeWidth={6} />)}
                  <ReferenceLine x={today} stroke="rgba(255,255,255,0.4)" strokeDasharray="3 3" label={{ value: "today", fill: "#bdb4d1", fontSize: 11, position: "top" }} />
                  <Line dataKey="median_fare" stroke={SERIES[0]} strokeWidth={2} dot={false} />
                  <Line dataKey="min_fare" stroke={SERIES[2]} strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <Legend items={[{ label: "Median fare", color: SERIES[0] }, { label: "Cheapest carrier", color: SERIES[2] }, { label: "Holiday window", color: "rgba(224,70,75,0.4)" }]} />
          </Card>
        </Reveal>
      </section>

      <section className="section grid g-2">
        <Reveal>
          <Card title="Carriers on this route" subtitle="Median economy fare by airline">
            <div className="chart chart-sm" style={{ height: Math.max(180, carriers.length * 46) }} role="img" aria-label="Median fare by carrier">
              <ResponsiveContainer>
                <BarChart data={carriers} layout="vertical" margin={{ top: 0, right: 40, left: 10, bottom: 0 }}>
                  <CartesianGrid {...gridProps} horizontal={false} vertical />
                  <XAxis type="number" {...axisProps} tickFormatter={(v) => `$${v}`} />
                  <YAxis type="category" dataKey="airline" {...axisProps} width={140} />
                  <Tooltip cursor={{ fill: "rgba(255,255,255,0.04)" }} content={ChartTooltip({ fmt: (v) => usd(v), names: { median_fare: "Median fare" }, title: (l, p) => `${l}${p?.is_lcc ? " · low-cost" : ""}` })} />
                  <Bar dataKey="median_fare" radius={[0, 4, 4, 0]} barSize={18} fill={SERIES[0]} label={{ position: "right", fill: "#bdb4d1", fontSize: 11, formatter: (v: any) => usd(v) }} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </Reveal>
        <Reveal delay={0.1}>
          <Card title="Day-of-week effect" subtitle="Median economy fare by departure weekday">
            <div className="chart chart-sm" role="img" aria-label="Median fare by weekday">
              <ResponsiveContainer>
                <BarChart data={(d.dow as Rec[]).map((r) => ({ ...r, day: DOW[r.dow] }))} margin={{ top: 16, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="day" {...axisProps} />
                  <YAxis {...axisProps} tickFormatter={(v) => `$${v}`} width={56} domain={["auto", "auto"]} />
                  <Tooltip cursor={{ fill: "rgba(255,255,255,0.04)" }} content={ChartTooltip({ fmt: (v) => usd(v), names: { median_fare: "Median fare" } })} />
                  <Bar dataKey="median_fare" radius={[4, 4, 0, 0]} fill={SERIES[1]} barSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </Reveal>
      </section>

      {(d.anomalies as Rec[]).length > 0 && (
        <section className="section">
          <Reveal>
            <Card title="Unusual fares detected" subtitle="IsolationForest on ML-model residuals: deals are far below the expected price" badge={<DataBadge kind="model" />}>
              <div className="table-wrap"><table className="data">
                <thead><tr><th>Type</th><th>Carrier</th><th>Cabin</th><th>Departure</th><th className="num">Lead</th><th className="num">Fare</th><th className="num">Expected</th><th className="num">vs expected</th></tr></thead>
                <tbody>{(d.anomalies as Rec[]).slice(0, 10).map((a, i) => (
                  <tr key={i}><td>{a.kind === "deal" ? <span className="badge badge-real">Deal</span> : <span className="badge badge-live">Spike</span>}</td>
                    <td>{a.airline}</td><td>{a.cabin}</td><td>{date(a.departure_date)}</td><td className="num">{a.lead_days}d</td>
                    <td className="num"><b>{usd(a.fare_usd)}</b></td><td className="num muted">{usd(a.predicted_fare)}</td><td className="num">{pct(a.pct_vs_expected, 0, true)}</td></tr>))}</tbody>
              </table></div>
            </Card>
          </Reveal>
        </section>
      )}

      <section className="section">
        <Reveal><div className="glass card"><InsightsPanel scope="route" keyId={route} /></div></Reveal>
      </section>
    </div>
  );
}
