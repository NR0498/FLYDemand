import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronDown, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { axisProps, gridProps, Legend, SERIES, SURFACE } from "../components/charts/theme";
import { Card, DataBadge, ErrorState, Loading, Reveal, SectionHead } from "../components/ui";
import { get } from "../lib/api";
import { CONTINENTS, int, km, pct, usd } from "../lib/format";
import type { RouteSummary } from "../lib/types";

const HAUL_COLOR: Record<string, string> = { short: SERIES[0], medium: SERIES[1], long: SERIES[2] };
const COLS: { key: keyof RouteSummary | "cities"; label: string; num?: boolean; sort?: string }[] = [
  { key: "route", label: "Route", sort: "route" },
  { key: "cities", label: "Cities" },
  { key: "distance_km", label: "Distance", num: true, sort: "distance_km" },
  { key: "median_fare", label: "Median fare", num: true, sort: "median_fare" },
  { key: "fare_per_100km", label: "$/100km", num: true, sort: "fare_per_100km" },
  { key: "savings_vs_last_minute", label: "Book-early saving", num: true, sort: "savings_vs_last_minute" },
  { key: "n_carriers", label: "Carriers", num: true, sort: "n_carriers" },
  { key: "pax_per_day", label: "Pax/day", num: true, sort: "pax_per_day" },
  { key: "segment", label: "Segment" },
];

export default function RoutesPage() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const [q, setQ] = useState(sp.get("q") ?? "");
  const continent = sp.get("continent") ?? "";
  const haul = sp.get("haul") ?? "";
  const segment = sp.get("segment") ?? "";
  const sort = sp.get("sort") ?? "pax_per_day";
  const desc = sp.get("desc") !== "false";
  const page = Number(sp.get("page") ?? 0);
  const PAGE = 25;

  const set = (patch: Record<string, string | null>) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(patch)) (v === null || v === "" ? n.delete(k) : n.set(k, v));
    if (!("page" in patch)) n.delete("page");
    setSp(n, { replace: true });
  };

  const params = { continent, haul, segment, q: sp.get("q") ?? "", sort, desc };
  const list = useQuery({
    queryKey: ["routes", params, page],
    queryFn: () => get<{ total: number; items: RouteSummary[] }>("/routes", { ...params, limit: PAGE, offset: page * PAGE }),
    placeholderData: keepPreviousData,
  });
  const all = useQuery({ queryKey: ["routes-all", continent], queryFn: () => get<{ total: number; items: RouteSummary[] }>("/routes", { continent, limit: 500 }) });
  const segments = useMemo(() => [...new Set((all.data?.items ?? []).map((r) => r.segment))].filter(Boolean).sort(), [all.data]);

  const scatter = useMemo(() => {
    const items = all.data?.items ?? [];
    return (["short", "medium", "long"] as const).map((h) => ({ h, data: items.filter((r) => r.haul === h) }));
  }, [all.data]);

  return (
    <div className="page container">
      <SectionHead eyebrow="Route explorer" title="Every analysed route, side by side">
        400 high-traffic routes across 79 countries, picked from the real 35k-route network with per-continent quotas. Click any row for the full drill-down.
      </SectionHead>

      <Reveal>
        <div className="glass card" style={{ marginBottom: 18 }}>
          <form className="filters" onSubmit={(e) => { e.preventDefault(); set({ q }); }}>
            <div className="field" style={{ flex: 2, minWidth: 220 }}>
              <label htmlFor="rq">Search</label>
              <div className="row" style={{ position: "relative" }}>
                <Search size={14} style={{ position: "absolute", left: 10, color: "var(--text-3)" }} />
                <input id="rq" className="input" style={{ paddingLeft: 30 }} placeholder="City or code, e.g. Tokyo, LHR" value={q} onChange={(e) => setQ(e.target.value)} onBlur={() => set({ q })} />
              </div>
            </div>
            <div className="field"><label htmlFor="rc">Origin continent</label>
              <select id="rc" className="select" value={continent} onChange={(e) => set({ continent: e.target.value })}>
                <option value="">All</option>{Object.entries(CONTINENTS).filter(([k]) => k !== "World").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select></div>
            <div className="field"><label htmlFor="rh">Haul</label>
              <select id="rh" className="select" value={haul} onChange={(e) => set({ haul: e.target.value })}>
                <option value="">All</option><option value="short">Short (&lt;1,500 km)</option><option value="medium">Medium</option><option value="long">Long (&gt;4,000 km)</option>
              </select></div>
            <div className="field"><label htmlFor="rs">Segment</label>
              <select id="rs" className="select" value={segment} onChange={(e) => set({ segment: e.target.value })}>
                <option value="">All</option>{segments.map((s) => <option key={s}>{s}</option>)}
              </select></div>
          </form>

          {list.error ? <ErrorState error={list.error} /> : !list.data ? <Loading height={400} /> : (
            <>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr>{COLS.map((c) => (
                    <th key={c.key} className={`${c.num ? "num" : ""} ${c.sort ? "sortable" : ""}`}
                      onClick={() => c.sort && set({ sort: c.sort, desc: sort === c.sort ? String(!desc) : "true" })}
                      aria-sort={sort === c.sort ? (desc ? "descending" : "ascending") : undefined}>
                      {c.label}{sort === c.sort && <ChevronDown size={12} style={{ transform: desc ? undefined : "rotate(180deg)", verticalAlign: -2 }} />}
                    </th>))}</tr></thead>
                  <tbody>
                    {list.data.items.map((r) => (
                      <tr key={r.route} className="clickable" onClick={() => nav(`/routes/${r.route}`)}>
                        <td><b>{r.route}</b></td>
                        <td className="muted">{r.origin_city} → {r.destination_city}</td>
                        <td className="num">{km(r.distance_km)}</td>
                        <td className="num">{usd(r.median_fare)}</td>
                        <td className="num">{usd(r.fare_per_100km, 1)}</td>
                        <td className="num">{pct(r.savings_vs_last_minute, 0)}</td>
                        <td className="num">{r.n_carriers}</td>
                        <td className="num">{int(r.pax_per_day)}</td>
                        <td><span className="tag">{r.segment}</span></td>
                      </tr>
                    ))}
                    {list.data.items.length === 0 && <tr><td colSpan={COLS.length} className="empty">No routes match these filters.</td></tr>}
                  </tbody>
                </table>
              </div>
              <div className="row between" style={{ marginTop: 14 }}>
                <span className="faint" style={{ fontSize: "0.82rem" }}>{int(list.data.total)} routes · page {page + 1} of {Math.max(1, Math.ceil(list.data.total / PAGE))}</span>
                <div className="row">
                  <button className="btn btn-sm" disabled={page === 0} onClick={() => set({ page: String(page - 1) })}>Previous</button>
                  <button className="btn btn-sm" disabled={(page + 1) * PAGE >= list.data.total} onClick={() => set({ page: String(page + 1) })}>Next</button>
                </div>
              </div>
            </>
          )}
        </div>
      </Reveal>

      <Reveal>
        <Card title="Distance vs fare" subtitle="Each dot is a route · bigger = more daily passengers · fares taper with distance" badge={<DataBadge kind="simulated" />}>
          {all.isLoading ? <Loading height={360} /> : (
            <>
              <div className="chart-lg chart" role="img" aria-label="Scatter of route distance against median fare">
                <ResponsiveContainer>
                  <ScatterChart margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                    <CartesianGrid {...gridProps} vertical />
                    <XAxis type="number" dataKey="distance_km" name="Distance" {...axisProps} tickFormatter={(v) => `${(v / 1000).toFixed(0)}k km`} />
                    <YAxis type="number" dataKey="median_fare" name="Median fare" {...axisProps} tickFormatter={(v) => `$${v}`} width={56} />
                    <ZAxis type="number" dataKey="pax_per_day" range={[30, 260]} />
                    <Tooltip cursor={{ strokeDasharray: "3 3", stroke: "rgba(113,105,145,0.35)" }} content={({ active, payload }: any) => {
                      if (!active || !payload?.length) return null;
                      const r = payload[0].payload as RouteSummary;
                      return <div className="viz-tooltip"><div className="t-title">{r.route} · {r.origin_city} → {r.destination_city}</div>
                        <div className="t-row"><span>Distance</span><b>{km(r.distance_km)}</b></div>
                        <div className="t-row"><span>Median fare</span><b>{usd(r.median_fare)}</b></div>
                        <div className="t-row"><span>Pax/day</span><b>{int(r.pax_per_day)}</b></div></div>;
                    }} />
                    {scatter.map((s) => (
                      <Scatter key={s.h} name={s.h} data={s.data} fill={HAUL_COLOR[s.h]} fillOpacity={0.78} stroke={SURFACE} strokeWidth={1.2}
                        onClick={(d: any) => nav(`/routes/${d.route ?? d.payload?.route}`)} style={{ cursor: "pointer" }} />
                    ))}
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
              <Legend items={[{ label: "Short-haul", color: SERIES[0] }, { label: "Medium-haul", color: SERIES[1] }, { label: "Long-haul", color: SERIES[2] }]} />
            </>
          )}
        </Card>
      </Reveal>
    </div>
  );
}
