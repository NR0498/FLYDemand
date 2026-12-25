import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CartesianGrid, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from "recharts";
import { axisProps, gridProps, Legend, SERIES, SURFACE } from "../components/charts/theme";
import CityMap from "../components/CityMap";
import { Card, DataBadge, ErrorState, Loading, Reveal, SectionHead, TierBadge } from "../components/ui";
import { get } from "../lib/api";
import { big, CONTINENTS, flag, num, pct, usd } from "../lib/format";
import type { CountryIndex, Rec } from "../lib/types";

const SORTS: { key: keyof CountryIndex; label: string }[] = [
  { key: "demand_index", label: "Demand index" }, { key: "tourism_arrivals", label: "Tourist arrivals" },
  { key: "tourism_cagr_to_2030", label: "Growth to 2030" }, { key: "air_recovery_vs_2019", label: "Air recovery" },
  { key: "spend_per_visitor_usd", label: "Spend / visitor" }, { key: "connectivity_score", label: "Connectivity" },
];
const TIER_COLOR: Record<string, string> = { Hotspot: SERIES[0], Strong: SERIES[1], Moderate: SERIES[2] };

export default function Countries() {
  const nav = useNavigate();
  const [continent, setContinent] = useState("");
  const [sort, setSort] = useState<keyof CountryIndex>("demand_index");
  const [asc, setAsc] = useState(false);
  const countries = useQuery({ queryKey: ["countries"], queryFn: () => get<CountryIndex[]>("/countries") });
  const cities = useQuery({ queryKey: ["cities", 400], queryFn: () => get<Rec[]>("/cities", { limit: 400 }) });

  const rows = useMemo(() => {
    let r = countries.data ?? [];
    if (continent) r = r.filter((c) => c.continent === continent);
    return [...r].sort((a, b) => {
      const x = (a[sort] as number | null) ?? -Infinity, y = (b[sort] as number | null) ?? -Infinity;
      return asc ? x - y : y - x;
    });
  }, [countries.data, continent, sort, asc]);

  const scatter = useMemo(() => {
    const r = (countries.data ?? []).filter((c) => c.tourism_arrivals > 2e5 && c.tourism_cagr_to_2030 != null);
    return (["Hotspot", "Strong", "Moderate"] as const).map((t) => ({ t, data: r.filter((c) => c.tier === t).map((c) => ({ ...c, logArr: Math.log10(c.tourism_arrivals) })) }));
  }, [countries.data]);

  const filteredCities = useMemo(() => (cities.data ?? []).filter((c) => !continent || c.continent === continent), [cities.data, continent]);

  return (
    <div className="page container">
      <SectionHead eyebrow="Destination Demand Index" title="Where travel demand is strong, and growing"
        actions={<div className="field"><label htmlFor="cc">Continent</label>
          <select id="cc" className="select" value={continent} onChange={(e) => setContinent(e.target.value)}>
            <option value="">All continents</option>{Object.entries(CONTINENTS).filter(([k]) => k !== "World").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select></div>}>
        A 0–100 composite of tourism scale, forecast growth to 2030, air-travel recovery since 2019, route connectivity and visitor spend.
        Built entirely from real World Bank and route-network data. Use it to pick hostel and hotel markets.
      </SectionHead>

      <Reveal>
        <Card title="City demand map" subtitle="Bubble size = inbound routes · colour = city demand index · click a city to open its country" badge={<DataBadge kind="real" />}>
          {cities.isLoading ? <Loading height={420} /> : <CityMap cities={filteredCities} onSelect={(c) => nav(`/countries/${c.iso2}`)} />}
          <div className="row" style={{ gap: 8, marginTop: 10, fontSize: "0.75rem" }}>
            <span className="faint">Lower demand</span>
            <span style={{ width: 160, height: 8, borderRadius: 999, background: "linear-gradient(90deg,#c5b9f7,#9c8af2,#7c6ae6,#e08b67,#dc6b82)" }} />
            <span className="faint">Higher demand</span>
          </div>
        </Card>
      </Reveal>

      <section className="section grid g-2">
        <Reveal className="span-2">
          <Card title="Country ranking" subtitle={`${rows.length} countries · click a header to sort`}>
            {countries.error ? <ErrorState error={countries.error} /> : !countries.data ? <Loading height={420} /> : (
              <div className="table-wrap" style={{ maxHeight: 560, overflowY: "auto" }}>
                <table className="data">
                  <thead style={{ position: "sticky", top: 0, background: "rgba(250,248,255,0.97)", backdropFilter: "blur(8px)", zIndex: 1 }}><tr>
                    <th>#</th><th>Country</th><th>Tier</th>
                    {SORTS.map((s) => (
                      <th key={s.key} className="num sortable" onClick={() => (sort === s.key ? setAsc(!asc) : (setSort(s.key), setAsc(false)))} aria-sort={sort === s.key ? (asc ? "ascending" : "descending") : undefined}>
                        {s.label}{sort === s.key && <ChevronDown size={12} style={{ transform: asc ? "rotate(180deg)" : undefined, verticalAlign: -2 }} />}
                      </th>))}
                  </tr></thead>
                  <tbody>{rows.map((c, i) => (
                    <tr key={c.iso2} className="clickable" onClick={() => nav(`/countries/${c.iso2}`)}>
                      <td className="faint mono">{i + 1}</td>
                      <td><b>{flag(c.iso2)} {c.country}</b><div className="faint" style={{ fontSize: "0.72rem" }}>{c.continent_name}</div></td>
                      <td><TierBadge tier={c.tier} /></td>
                      <td className="num bar-cell"><div className="bar" style={{ width: `${c.demand_index * 0.6}%`, left: "auto", right: 12 }} /><b>{num(c.demand_index)}</b></td>
                      <td className="num">{big(c.tourism_arrivals)}</td>
                      <td className="num">{pct(c.tourism_cagr_to_2030, 1, true)}</td>
                      <td className="num">{pct(c.air_recovery_vs_2019, 0)}</td>
                      <td className="num">{usd(c.spend_per_visitor_usd)}</td>
                      <td className="num">{num(c.connectivity_score)}</td>
                    </tr>))}</tbody>
                </table>
              </div>
            )}
          </Card>
        </Reveal>
      </section>

      <section className="section">
        <Reveal>
          <Card title="Scale vs growth" subtitle="Tourist arrivals (log scale) against forecast annual growth to 2030 · top-right = big and growing" badge={<DataBadge kind="real" />}>
            <div className="chart chart-lg" role="img" aria-label="Scatter of tourism scale against growth">
              <ResponsiveContainer>
                <ScatterChart margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                  <CartesianGrid {...gridProps} vertical />
                  <XAxis type="number" dataKey="logArr" domain={["auto", "auto"]} {...axisProps} tickFormatter={(v) => big(10 ** v)} name="Arrivals" />
                  <YAxis type="number" dataKey="tourism_cagr_to_2030" {...axisProps} tickFormatter={(v) => pct(v, 0)} width={48} name="Growth" />
                  <ZAxis range={[50, 50]} />
                  <Tooltip cursor={{ strokeDasharray: "3 3" }} content={({ active, payload }: any) => {
                    if (!active || !payload?.length) return null;
                    const c = payload[0].payload as CountryIndex;
                    return <div className="viz-tooltip"><div className="t-title">{flag(c.iso2)} {c.country} · {c.tier}</div>
                      <div className="t-row"><span>Arrivals</span><b>{big(c.tourism_arrivals)}</b></div>
                      <div className="t-row"><span>Growth to 2030</span><b>{pct(c.tourism_cagr_to_2030, 1)}/yr</b></div>
                      <div className="t-row"><span>Demand index</span><b>{num(c.demand_index)}</b></div></div>;
                  }} />
                  {scatter.map((s) => <Scatter key={s.t} data={s.data} fill={TIER_COLOR[s.t]} fillOpacity={0.82} stroke={SURFACE} strokeWidth={1.2} onClick={(d: any) => nav(`/countries/${d.iso2 ?? d.payload?.iso2}`)} style={{ cursor: "pointer" }} />)}
                </ScatterChart>
              </ResponsiveContainer>
            </div>
            <Legend items={[{ label: "Hotspot", color: SERIES[0] }, { label: "Strong", color: SERIES[1] }, { label: "Moderate", color: SERIES[2] }]} />
          </Card>
        </Reveal>
      </section>
    </div>
  );
}
