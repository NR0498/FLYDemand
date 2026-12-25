import { useMutation, useQuery } from "@tanstack/react-query";
import { CalendarDays, Loader2, PartyPopper, Plane, Search, Tag } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { axisProps, ChartTooltip, CURSOR_FILL, gridProps, INK2, Legend, SERIES } from "../components/charts/theme";
import { Card, DataBadge, ErrorState, Note, Reveal, SectionHead, Stat } from "../components/ui";
import { get, post } from "../lib/api";
import { date, flag, km, pct, usd } from "../lib/format";
import type { Rec } from "../lib/types";

function AirportInput({ label, value, onChange, id }: { label: string; value: string; onChange: (iata: string) => void; id: string }) {
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  const [debounced, setDebounced] = useState(text);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => setText(value), [value]);
  useEffect(() => { const t = setTimeout(() => setDebounced(text), 200); return () => clearTimeout(t); }, [text]);
  const q = useQuery({ queryKey: ["ap", debounced], queryFn: () => get<Rec[]>("/airports/search", { q: debounced, limit: 8 }), enabled: open && debounced.length >= 2 });
  useEffect(() => {
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  return (
    <div className="field" ref={box} style={{ position: "relative", flex: 1, minWidth: 200 }}>
      <label htmlFor={id}>{label}</label>
      <div className="row" style={{ position: "relative" }}>
        <Search size={14} style={{ position: "absolute", left: 10, color: "var(--text-3)" }} />
        <input id={id} className="input" style={{ paddingLeft: 30 }} value={text} placeholder="City or IATA code" autoComplete="off"
          onFocus={() => setOpen(true)} onChange={(e) => { setText(e.target.value); setOpen(true); }}
          onBlur={() => /^[A-Za-z]{3}$/.test(text) && onChange(text.toUpperCase())} />
      </div>
      {open && q.data && q.data.length > 0 && (
        <div className="glass" role="listbox" style={{ position: "absolute", top: "100%", left: 0, right: 0, zIndex: 20, marginTop: 4, padding: 6, background: "var(--glass-strong)" }}>
          {q.data.map((a) => (
            <button key={a.iata} type="button" role="option" className="row" onMouseDown={(e) => e.preventDefault()}
              onClick={() => { onChange(a.iata); setText(a.iata); setOpen(false); }}
              style={{ width: "100%", background: "none", border: 0, padding: "7px 8px", borderRadius: 8, cursor: "pointer", textAlign: "left" }}>
              <b style={{ width: 40 }}>{a.iata}</b><span style={{ flex: 1 }}>{a.city} <span className="faint">· {flag(a.iso2)} {a.country}</span></span>
              <span className="faint" style={{ fontSize: "0.72rem" }}>{a.destinations} dest.</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Predictor() {
  const [sp] = useSearchParams();
  const [origin, setOrigin] = useState(sp.get("o") ?? "SYD");
  const [dest, setDest] = useState(sp.get("d") ?? "SIN");
  const def = new Date(Date.now() + 45 * 864e5).toISOString().slice(0, 10);
  const [dep, setDep] = useState(def);
  const [cabin, setCabin] = useState("Economy");
  const dests = useQuery({ queryKey: ["dests", origin], queryFn: () => get<Rec[]>(`/airports/${origin}/destinations`, { limit: 400 }), enabled: /^[A-Z]{3}$/.test(origin) });
  const m = useMutation({ mutationFn: () => post<Rec>("/predict-fare", { origin, destination: dest, departure_date: dep, cabin }) });
  useEffect(() => { m.mutate(); /* initial prediction */ }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const r = m.data;
  const curve = useMemo(() => (r?.curve as Rec[] | undefined)?.slice().sort((a, b) => b.lead_days - a.lead_days) ?? [], [r]);
  const lastMinute = curve.find((c) => c.lead_days === 1)?.predicted_fare;

  return (
    <div className="page container">
      <SectionHead eyebrow={<><Tag size={13} /> ML fare predictor</>} title="When should you book?">
        Pick any direct route in the real 35,000-route network. The gradient-boosted model predicts the fare at each booking lead time and finds your cheapest day to buy.
      </SectionHead>

      <Reveal>
        <form className="glass card" onSubmit={(e) => { e.preventDefault(); m.mutate(); }}>
          <div className="filters" style={{ marginBottom: 0 }}>
            <AirportInput id="po" label="From" value={origin} onChange={setOrigin} />
            <div className="field" style={{ flex: 1, minWidth: 200 }}>
              <label htmlFor="pd">To {dests.data && <span className="faint">({dests.data.length} direct destinations)</span>}</label>
              <select id="pd" className="select" value={dest} onChange={(e) => setDest(e.target.value)}>
                {!dests.data?.some((d) => d.iata === dest) && <option value={dest}>{dest}</option>}
                {dests.data?.map((d) => <option key={d.iata} value={d.iata}>{d.iata} · {d.city}, {d.country} ({Math.round(d.distance_km)} km)</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="pdate">Departure</label><input id="pdate" type="date" className="input" value={dep} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setDep(e.target.value)} /></div>
            <div className="field"><label htmlFor="pc">Cabin</label>
              <select id="pc" className="select" value={cabin} onChange={(e) => setCabin(e.target.value)}><option>Economy</option><option>Premium Economy</option><option>Business</option></select></div>
            <button className="btn btn-primary" disabled={m.isPending}>{m.isPending ? <Loader2 size={15} className="spin" /> : <Plane size={15} />}Predict</button>
          </div>
        </form>
      </Reveal>

      {m.error && <div style={{ marginTop: 18 }}><ErrorState error={m.error} /></div>}

      {r && (
        <>
          <div className="grid g-4 section" style={{ marginTop: 24 }}>
            <Reveal><Stat label="Best predicted fare" value={usd(r.best.predicted_fare)} sub={`book ${r.best.lead_days} days ahead`} icon={<Tag size={16} />} accent="gold" /></Reveal>
            <Reveal delay={0.05}><Stat label="Buy on" value={date(r.best.book_by, { month: "short", day: "numeric", year: "numeric" })} sub={`for ${date(dep, { weekday: "short", month: "short", day: "numeric" })}`} icon={<CalendarDays size={16} />} /></Reveal>
            <Reveal delay={0.1}><Stat label="vs last-minute" value={lastMinute ? pct(1 - r.best.predicted_fare / lastMinute, 0) : "–"} sub={`last-minute ≈ ${usd(lastMinute)}`} icon={<PartyPopper size={16} />} accent="teal" /></Reveal>
            <Reveal delay={0.15}><Stat label="Route" value={r.route} sub={`${km(r.distance_km)} · ${r.carriers} carriers${r.holiday_window ? " · holiday window" : ""}`} icon={<Plane size={16} />} accent="red" /></Reveal>
          </div>
          <section className="section">
            <Reveal>
              <Card title={`Predicted ${cabin.toLowerCase()} fare by booking date`} subtitle="Each bar is a booking lead time · gold = cheapest bookable · faded = already passed" badge={<DataBadge kind="model" />}>
                <div className="chart chart-lg" role="img" aria-label="Predicted fare by lead time">
                  <ResponsiveContainer>
                    <BarChart data={curve} margin={{ top: 20, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="lead_days" {...axisProps} tickFormatter={(v) => `${v}d`} />
                      <YAxis {...axisProps} tickFormatter={(v) => `$${v}`} width={60} />
                      <Tooltip cursor={{ fill: CURSOR_FILL }} content={ChartTooltip({ fmt: (v) => usd(v), title: (l, p) => `${l} days before · book by ${date(p?.book_by)}${p?.bookable ? "" : " (passed)"}`, names: { predicted_fare: "Predicted fare" } })} />
                      <Bar dataKey="predicted_fare" radius={[6, 6, 0, 0]} barSize={34} label={{ position: "top", fill: INK2, fontSize: 11, formatter: (v: any) => usd(v) }}>
                        {curve.map((c) => <Cell key={c.lead_days} fill={c.lead_days === r.best.lead_days ? SERIES[1] : SERIES[0]} fillOpacity={c.bookable ? 1 : 0.3} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <Legend items={[{ label: "Predicted fare", color: SERIES[0] }, { label: "Cheapest bookable", color: SERIES[1] }]} />
              </Card>
            </Reveal>
          </section>
          <div style={{ marginTop: 18 }}><Note>{r.note} Typical error ±{pct(r.model_mape, 0)}. Holiday windows are detected from the real public-holiday calendars of both countries.</Note></div>
        </>
      )}
    </div>
  );
}
