import { useQuery } from "@tanstack/react-query";
import { Bot, Sparkles } from "lucide-react";
import { useState } from "react";
import { ChatPanel } from "../components/ChatWidget";
import InsightsPanel from "../components/InsightsPanel";
import { Reveal, SectionHead, Segmented } from "../components/ui";
import { get } from "../lib/api";
import type { CountryIndex, Meta, RouteSummary } from "../lib/types";

export default function Insights() {
  const [scope, setScope] = useState<"global" | "country" | "route">("global");
  const [country, setCountry] = useState("IN");
  const [route, setRoute] = useState("LHR-JFK");
  const meta = useQuery({ queryKey: ["meta"], queryFn: () => get<Meta>("/meta") });
  const countries = useQuery({ queryKey: ["countries"], queryFn: () => get<CountryIndex[]>("/countries") });
  const routes = useQuery({ queryKey: ["routes-all", ""], queryFn: () => get<{ total: number; items: RouteSummary[] }>("/routes", { limit: 500 }) });
  const llm = meta.data?.llm;

  return (
    <div className="page container">
      <SectionHead eyebrow={<><Sparkles size={13} /> AI analyst</>} title="AI market insights">
        A free LLM ({llm ? `${llm.provider} · ${llm.model}` : "…"}) reads a compact fact pack from the analytics (KPIs, test results, forecasts, rankings)
        and writes insights for travellers, hospitality and airlines. It is told to use only those numbers. Results are cached until the data changes.
      </SectionHead>

      <Reveal>
        <div className="glass card" style={{ marginBottom: 18 }}>
          <div className="filters" style={{ marginBottom: 0 }}>
            <div className="field"><label>Scope</label>
              <Segmented value={scope} onChange={setScope} options={[{ value: "global", label: "Global" }, { value: "country", label: "Country" }, { value: "route", label: "Route" }]} /></div>
            {scope === "country" && (
              <div className="field" style={{ minWidth: 240 }}><label htmlFor="ic">Country</label>
                <select id="ic" className="select" value={country} onChange={(e) => setCountry(e.target.value)}>
                  {(countries.data ?? []).slice().sort((a, b) => a.country.localeCompare(b.country)).map((c) => <option key={c.iso2} value={c.iso2}>{c.country}</option>)}
                </select></div>
            )}
            {scope === "route" && (
              <div className="field" style={{ minWidth: 280 }}><label htmlFor="ir">Route</label>
                <select id="ir" className="select" value={route} onChange={(e) => setRoute(e.target.value)}>
                  {(routes.data?.items ?? []).slice().sort((a, b) => a.route.localeCompare(b.route)).map((r) => <option key={r.route} value={r.route}>{r.route} · {r.origin_city} → {r.destination_city}</option>)}
                </select></div>
            )}
          </div>
        </div>
      </Reveal>

      <Reveal key={`${scope}-${country}-${route}`}>
        <div className="glass card">
          <InsightsPanel scope={scope} keyId={scope === "country" ? country : scope === "route" ? route : undefined} />
        </div>
      </Reveal>

      <section className="section">
        <SectionHead eyebrow={<><Bot size={13} /> Copilot</>} title="Ask your own question">
          Copilot is a tool-using agent: it writes SQL against the warehouse in a read-only sandbox, then explains the result.
        </SectionHead>
        <Reveal><div className="glass" style={{ display: "flex", flexDirection: "column", minHeight: 520 }}><ChatPanel compact={false} /></div></Reveal>
      </section>
    </div>
  );
}
