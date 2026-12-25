import { useQuery } from "@tanstack/react-query";
import maplibregl from "../lib/maplibre";
import type { GeoJSONSource, Map as MLMap, StyleSpecification } from "maplibre-gl";
import { Crosshair, Globe2, Layers, Map as MapIcon, Plane, Radio, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { get } from "../lib/api";
import { ago, big, int, usd } from "../lib/format";
import type { Aircraft, LiveSnapshot, Rec } from "../lib/types";

const SATELLITE_STYLE: StyleSpecification = {
  version: 8,
  projection: { type: "globe" },
  sky: { "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 5, 1, 7, 0] } as any,
  sources: {
    imagery: {
      type: "raster", tileSize: 256, maxzoom: 18,
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
      attribution: "Imagery © Esri, Maxar, Earthstar Geographics",
    },
    labels: {
      type: "raster", tileSize: 256, maxzoom: 18,
      tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}"],
    },
  },
  layers: [
    { id: "bg", type: "background", paint: { "background-color": "#dce8fa" } },
    { id: "imagery", type: "raster", source: "imagery", paint: { "raster-saturation": -0.18, "raster-brightness-max": 0.96, "raster-contrast": 0.04 } },
    { id: "labels", type: "raster", source: "labels", paint: { "raster-opacity": 0.8 } },
  ],
};

/** Plane silhouette drawn once to a canvas and registered as an SDF icon (recolourable). */
function planeImage(size = 48): ImageData {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const s = size / 24;
  g.fillStyle = "#fff";
  g.beginPath();
  // nose up; heading rotation is applied by the layer
  const P: [number, number][] = [[12, 1.5], [13.4, 4], [13.6, 9.2], [21.5, 13.6], [21.5, 15.6], [13.6, 13.2], [13.2, 18.6], [16, 20.6], [16, 22], [12, 21], [8, 22], [8, 20.6], [10.8, 18.6], [10.4, 13.2], [2.5, 15.6], [2.5, 13.6], [10.4, 9.2], [10.6, 4]];
  P.forEach(([x, y], i) => (i ? g.lineTo(x * s, y * s) : g.moveTo(x * s, y * s)));
  g.closePath(); g.fill();
  return g.getImageData(0, 0, size, size);
}

const DEG_M = 111_320;
const MAX_EXTRAPOLATE_S = 20 * 60;

/** Dead-reckon an aircraft forward from its last reported position. */
function advance(a: Aircraft, nowS: number): [number, number] {
  const [, , , lon, lat, , v, hdg, , onGround, , t] = a;
  if (onGround || !v) return [lon, lat];
  const dt = Math.min(Math.max(nowS - t, 0), MAX_EXTRAPOLATE_S);
  const d = v * dt, h = (hdg * Math.PI) / 180;
  const nlat = lat + (d * Math.cos(h)) / DEG_M;
  let nlon = lon + (d * Math.sin(h)) / (DEG_M * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
  if (nlon > 180) nlon -= 360; else if (nlon < -180) nlon += 360;
  return [nlon, Math.max(-85, Math.min(85, nlat))];
}

function arc(o: [number, number], d: [number, number], n = 64): [number, number][] {
  const R = Math.PI / 180;
  const [lon1, lat1, lon2, lat2] = [o[0] * R, o[1] * R, d[0] * R, d[1] * R];
  const dd = 2 * Math.asin(Math.sqrt(Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2));
  if (dd < 1e-6) return [o, d];
  const pts: [number, number][] = [];
  let prev: number | null = null;
  for (let i = 0; i <= n; i++) {
    const f = i / n, A = Math.sin((1 - f) * dd) / Math.sin(dd), B = Math.sin(f * dd) / Math.sin(dd);
    const x = A * Math.cos(lat1) * Math.cos(lon1) + B * Math.cos(lat2) * Math.cos(lon2);
    const y = A * Math.cos(lat1) * Math.sin(lon1) + B * Math.cos(lat2) * Math.sin(lon2);
    const z = A * Math.sin(lat1) + B * Math.sin(lat2);
    let lon = Math.atan2(y, x) / R;
    if (prev !== null && Math.abs(lon - prev) > 180) lon += lon < prev ? 360 : -360; // keep the line continuous
    prev = lon;
    pts.push([lon, Math.atan2(z, Math.hypot(x, y)) / R]);
  }
  return pts;
}

type AltBand = "all" | "low" | "mid" | "high";
const BANDS: Record<AltBand, [number, number]> = { all: [-1e9, 1e9], low: [-1e9, 3000], mid: [3000, 9000], high: [9000, 1e9] };

export default function LiveMap() {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const [ready, setReady] = useState(false);
  const [showLive, setShowLive] = useState(true);
  const [showRoutes, setShowRoutes] = useState(true);
  const [showLabels, setShowLabels] = useState(true);
  const [globe, setGlobe] = useState(true);
  const [band, setBand] = useState<AltBand>("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [follow, setFollow] = useState(false);
  const [routePopup, setRoutePopup] = useState<Rec | null>(null);
  const [, setTick] = useState(0);

  const live = useQuery({ queryKey: ["live"], queryFn: () => get<LiveSnapshot>("/live/flights"), refetchInterval: 60_000 });
  const today = useQuery({ queryKey: ["live-today"], queryFn: () => get<{ date: string; routes: Rec[] }>("/live/today", { limit: 400 }) });

  const visible = useMemo(() => {
    const list = live.data?.aircraft ?? [];
    const [lo, hi] = BANDS[band];
    const q = search.trim().toLowerCase();
    return list.filter((a) => a[5] >= lo && a[5] < hi && (!q || a[1].toLowerCase().includes(q) || (a[10] ?? "").toLowerCase().includes(q) || a[2].toLowerCase().includes(q)));
  }, [live.data, band, search]);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const followRef = useRef(follow);
  followRef.current = follow;

  // ---- init map
  useEffect(() => {
    const m = new maplibregl.Map({
      container: container.current!, style: SATELLITE_STYLE, center: [15, 30], zoom: 1.6, maxPitch: 70,
      attributionControl: { compact: true, customAttribution: "Live aircraft: The OpenSky Network" },
    });
    map.current = m;
    m.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    m.once("style.load", () => {
      m.addImage("plane", planeImage(), { sdf: true, pixelRatio: 2 });
      m.addSource("routes", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({ id: "routes-glow", type: "line", source: "routes", layout: { "line-cap": "round" },
        paint: { "line-color": "#f7b796", "line-opacity": 0.18, "line-width": ["interpolate", ["linear"], ["get", "w"], 0, 3, 1, 7], "line-blur": 3 } });
      m.addLayer({ id: "routes", type: "line", source: "routes", layout: { "line-cap": "round" },
        paint: { "line-color": "#f7b796", "line-opacity": 0.65, "line-width": ["interpolate", ["linear"], ["get", "w"], 0, 0.9, 1, 2.5], "line-dasharray": [2, 1.4] } });
      m.addSource("aircraft", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({
        id: "aircraft", type: "symbol", source: "aircraft",
        layout: {
          "icon-image": "plane", "icon-rotate": ["get", "h"], "icon-rotation-alignment": "map", "icon-allow-overlap": true, "icon-ignore-placement": true,
          "icon-size": ["interpolate", ["linear"], ["zoom"], 1, 0.34, 4, 0.52, 8, 0.88],
        },
        paint: {
          // altitude ramp: low = soft iris -> mid = pastel mint -> cruise = warm peach cream
          "icon-color": ["case", ["==", ["get", "sel"], 1], "#e85d75",
            ["interpolate", ["linear"], ["get", "alt"], 0, "#7c6ae6", 3000, "#a594f9", 7000, "#79d4c7", 10000, "#f7b796", 12500, "#fff0dd"]],
          "icon-halo-color": "rgba(35,31,54,0.65)", "icon-halo-width": 1.1,
        },
      });
      m.on("click", "aircraft", (e) => { const f = e.features?.[0]; if (f) { setSelected(String(f.properties!.id)); setRoutePopup(null); } });
      m.on("click", "routes", (e) => { const f = e.features?.[0]; if (f) setRoutePopup({ ...(f.properties as Rec) }); });
      for (const id of ["aircraft", "routes"]) {
        m.on("mouseenter", id, () => (m.getCanvas().style.cursor = "pointer"));
        m.on("mouseleave", id, () => (m.getCanvas().style.cursor = ""));
      }
      setReady(true);
    });
    return () => { m.remove(); map.current = null; };
  }, []);

  // ---- animate aircraft (dead reckoning, ~1 Hz)
  useEffect(() => {
    if (!ready) return;
    let timer = 0;
    const step = () => {
      const m = map.current;
      const src = m?.getSource("aircraft") as GeoJSONSource | undefined;
      if (!m || !src) return;
      const now = Date.now() / 1000;
      const sel = selectedRef.current;
      const feats = visibleRef.current.map((a) => {
        const [lon, lat] = advance(a, now);
        if (sel === a[0] && followRef.current) m.easeTo({ center: [lon, lat], duration: 900 });
        return { type: "Feature" as const, geometry: { type: "Point" as const, coordinates: [lon, lat] },
          properties: { id: a[0], h: a[7], alt: a[5], sel: sel === a[0] ? 1 : 0 } };
      });
      src.setData({ type: "FeatureCollection", features: feats });
      setTick((t) => t + 1);
    };
    step();
    timer = window.setInterval(step, 1000);
    return () => window.clearInterval(timer);
  }, [ready, visible]);

  // ---- today's route arcs
  useEffect(() => {
    if (!ready || !today.data) return;
    const routes = today.data.routes;
    const maxPax = Math.max(...routes.map((r) => r.passengers ?? 0), 1);
    const feats = routes.map((r) => ({
      type: "Feature" as const,
      geometry: { type: "LineString" as const, coordinates: arc([r.o_lon, r.o_lat], [r.d_lon, r.d_lat]) },
      properties: { ...r, w: (r.passengers ?? 0) / maxPax },
    }));
    (map.current!.getSource("routes") as GeoJSONSource).setData({ type: "FeatureCollection", features: feats });
  }, [ready, today.data]);

  // ---- layer toggles
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    m.setLayoutProperty("aircraft", "visibility", showLive ? "visible" : "none");
    for (const l of ["routes", "routes-glow"]) m.setLayoutProperty(l, "visibility", showRoutes ? "visible" : "none");
    m.setLayoutProperty("labels", "visibility", showLabels ? "visible" : "none");
  }, [ready, showLive, showRoutes, showLabels]);
  useEffect(() => { if (ready) map.current!.setProjection({ type: globe ? "globe" : "mercator" }); }, [ready, globe]);

  const sel = selected ? live.data?.aircraft.find((a) => a[0] === selected) : undefined;
  const selPos = sel ? advance(sel, Date.now() / 1000) : null;
  const d = live.data;

  return (
    <div className="map-shell">
      <div ref={container} style={{ position: "absolute", inset: 0 }} />

      <div className="glass map-overlay map-panel" style={{ background: "var(--glass-strong)" }}>
        <div className="row between">
          <span className="eyebrow"><span className="live-dot" /> Live world air traffic</span>
          <span className="badge badge-live"><Radio size={11} />{d?.provider ?? "Live"}</span>
        </div>
        <div className="stat-value" style={{ fontSize: "2rem" }}>{d ? int(visible.length) : "…"}</div>
        <div className="faint" style={{ fontSize: "0.8rem" }}>
          {d ? <>aircraft airborne{visible.length !== d.count && ` (of ${int(d.count)})`} · snapshot {ago(d.fetched_at)} · next in {Math.max(1, Math.ceil(d.next_refresh_s / 60))} min</> : "Loading live positions…"}
        </div>
        {d?.stale && d.error && <div className="alert alert-error" style={{ marginTop: 10, fontSize: "0.78rem" }}>{d.error}</div>}
        {d && !d.authenticated && d.provider !== "ADSB.lol" && <p className="faint" style={{ fontSize: "0.72rem", marginTop: 6 }}>Positions are dead-reckoned between snapshots. Add free OpenSky credentials for ~90 s refreshes.</p>}
        {d && d.provider === "ADSB.lol" && <p className="faint" style={{ fontSize: "0.72rem", marginTop: 6 }}>Live global hub radar via ADSB.lol · positions smoothly dead-reckoned between 90 s refreshes.</p>}

        <div className="divider" />
        <div className="field">
          <label htmlFor="flt-search">Find a flight, airline or country</label>
          <div className="row" style={{ position: "relative" }}>
            <Search size={14} style={{ position: "absolute", left: 10, color: "var(--text-3)" }} />
            <input id="flt-search" className="input" style={{ paddingLeft: 30 }} placeholder="e.g. QFA, Emirates, India" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
        <div className="field" style={{ marginTop: 10 }}>
          <label>Altitude</label>
          <div className="seg">
            {(["all", "low", "mid", "high"] as AltBand[]).map((b) => (
              <button key={b} className={band === b ? "on" : ""} onClick={() => setBand(b)}>{{ all: "All", low: "< 3 km", mid: "3–9 km", high: "> 9 km" }[b]}</button>
            ))}
          </div>
        </div>
        <div className="stack" style={{ gap: 6, marginTop: 12, fontSize: "0.85rem" }}>
          <label className="row"><input type="checkbox" checked={showLive} onChange={(e) => setShowLive(e.target.checked)} /> <Plane size={14} color="var(--gold)" /> Live aircraft</label>
          <label className="row"><input type="checkbox" checked={showRoutes} onChange={(e) => setShowRoutes(e.target.checked)} /> <Layers size={14} color="var(--gold)" /> Today's analysed departures ({today.data?.routes.length ?? "…"})</label>
          <label className="row"><input type="checkbox" checked={showLabels} onChange={(e) => setShowLabels(e.target.checked)} /> <MapIcon size={14} /> Place labels</label>
        </div>
        <button className="btn btn-sm" style={{ marginTop: 12, width: "100%" }} onClick={() => setGlobe((g) => !g)}>
          {globe ? <><MapIcon size={14} />Flat map</> : <><Globe2 size={14} />3D globe</>}
        </button>
        {d && (
          <>
            <div className="divider" />
            <div className="faint" style={{ fontSize: "0.72rem", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>By registration country</div>
            {d.stats.top_registration_countries.slice(0, 6).map((c) => {
              const max = d.stats.top_registration_countries[0].aircraft;
              return (
                <button key={c.country} className="row" onClick={() => setSearch(c.country)} style={{ width: "100%", background: "none", border: 0, cursor: "pointer", padding: "3px 0", fontSize: "0.8rem" }}>
                  <span style={{ width: 110, textAlign: "left" }} className="muted">{c.country}</span>
                  <span style={{ flex: 1, height: 6, borderRadius: 4, background: "rgba(148,134,214,0.16)", overflow: "hidden" }}>
                    <span style={{ display: "block", height: "100%", width: `${(c.aircraft / max) * 100}%`, background: "var(--series-1)", borderRadius: 4 }} />
                  </span>
                  <span className="mono" style={{ width: 44, textAlign: "right" }}>{big(c.aircraft)}</span>
                </button>
              );
            })}
          </>
        )}
      </div>

      {sel && selPos && (
        <div className="glass map-overlay map-detail" style={{ background: "var(--glass-strong)" }}>
          <div className="row between">
            <h3 className="row"><Plane size={16} color="var(--red)" style={{ transform: `rotate(${sel[7] - 45}deg)` }} />{sel[1] || sel[0].toUpperCase()}</h3>
            <button className="btn btn-ghost icon-btn" onClick={() => { setSelected(null); setFollow(false); }} aria-label="Close"><X size={15} /></button>
          </div>
          <p className="muted" style={{ fontSize: "0.85rem" }}>{sel[10] ?? "Unknown operator"} · registered in {sel[2]}</p>
          <div className="grid g-2" style={{ gap: 10, marginTop: 12, fontSize: "0.85rem" }}>
            <div><div className="faint">Altitude</div><b className="mono">{int(sel[5] * 3.28084)} ft</b></div>
            <div><div className="faint">Ground speed</div><b className="mono">{int(sel[6] * 1.94384)} kt</b></div>
            <div><div className="faint">Heading</div><b className="mono">{sel[7]}°</b></div>
            <div><div className="faint">Vertical rate</div><b className="mono">{sel[8] > 0.5 ? "▲ climbing" : sel[8] < -0.5 ? "▼ descending" : "level"}</b></div>
            <div><div className="faint">Est. position</div><b className="mono">{selPos[1].toFixed(2)}, {selPos[0].toFixed(2)}</b></div>
            <div><div className="faint">ICAO24</div><b className="mono">{sel[0]}</b></div>
          </div>
          <button className={`btn btn-sm ${follow ? "btn-primary" : ""}`} style={{ marginTop: 12, width: "100%" }}
            onClick={() => { setFollow((f) => !f); map.current?.flyTo({ center: selPos, zoom: Math.max(map.current.getZoom(), 5) }); }}>
            <Crosshair size={14} />{follow ? "Following…" : "Follow this flight"}
          </button>
        </div>
      )}

      {routePopup && !sel && (
        <div className="glass map-overlay map-detail" style={{ background: "var(--glass-strong)" }}>
          <div className="row between">
            <h3>{routePopup.origin_city} → {routePopup.destination_city}</h3>
            <button className="btn btn-ghost icon-btn" onClick={() => setRoutePopup(null)} aria-label="Close"><X size={15} /></button>
          </div>
          <p className="faint" style={{ fontSize: "0.8rem" }}>{routePopup.route} · {int(routePopup.distance_km)} km · {routePopup.segment}</p>
          <div className="grid g-2" style={{ gap: 10, marginTop: 10, fontSize: "0.85rem" }}>
            <div><div className="faint">Today's median fare*</div><b>{usd(routePopup.median_fare)}</b></div>
            <div><div className="faint">Est. passengers today*</div><b>{int(routePopup.passengers)}</b></div>
          </div>
          <a className="btn btn-sm" style={{ marginTop: 12, width: "100%" }} href={`/routes/${routePopup.route}`}>Open route analytics</a>
          <p className="faint" style={{ fontSize: "0.7rem", marginTop: 8 }}>*Modelled on the real carrier network.</p>
        </div>
      )}

      <div className="glass map-overlay map-legend" style={{ background: "var(--glass-strong)" }}>
        <div className="faint" style={{ marginBottom: 6 }}>Aircraft altitude</div>
        <div className="alt-ramp" />
        <div className="row between faint mono" style={{ fontSize: "0.7rem", marginTop: 4 }}><span>0 ft</span><span>20k</span><span>40k+</span></div>
        <div className="row" style={{ marginTop: 8, gap: 6 }}><span style={{ width: 18, height: 0, borderTop: "2px dashed var(--gold)" }} /> <span className="faint">Today's analysed routes</span></div>
      </div>
    </div>
  );
}
