import maplibregl from "../lib/maplibre";
import type { GeoJSONSource, Map as MLMap, MapLayerMouseEvent } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import type { Rec } from "../lib/types";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Bubble map of cities on a soft pastel light basemap. Size = inbound routes, colour = demand index. */
export default function CityMap({ cities, onSelect, height = 420 }: { cities: Rec[]; onSelect?: (c: Rec) => void; height?: number }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<MLMap | null>(null);
  const [ready, setReady] = useState(false);
  const cb = useRef(onSelect);
  cb.current = onSelect;

  useEffect(() => {
    const m = new maplibregl.Map({
      container: el.current!, center: [20, 25], zoom: 0.9, attributionControl: { compact: true },
      style: {
        version: 8,
        sources: { base: { type: "raster", tileSize: 256, maxzoom: 16, attribution: "© Esri",
          tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}"] } },
        layers: [{ id: "bg", type: "background", paint: { "background-color": "#eef2fb" } },
          { id: "base", type: "raster", source: "base", paint: { "raster-opacity": 0.92, "raster-saturation": -0.15 } }],
      },
    });
    map.current = m;
    m.scrollZoom.disable();
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    m.once("style.load", () => {
      m.addSource("cities", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({ id: "cities", type: "circle", source: "cities", paint: {
        "circle-radius": ["interpolate", ["linear"], ["sqrt", ["get", "inbound_routes"]], 2, 3.5, 15, 16],
        "circle-color": ["interpolate", ["linear"], ["get", "city_demand_index"], 40, "#c5b9f7", 60, "#9c8af2", 75, "#7c6ae6", 88, "#e08b67", 96, "#dc6b82"],
        "circle-opacity": 0.88, "circle-stroke-color": "#ffffff", "circle-stroke-width": 1.3,
      } });
      const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 10 });
      m.on("mousemove", "cities", (e: MapLayerMouseEvent) => {
        const p = e.features?.[0]?.properties as Rec | undefined;
        if (!p) return;
        m.getCanvas().style.cursor = "pointer";
        popup.setLngLat(e.lngLat).setHTML(`<b>${esc(p.city)}</b>, ${esc(p.country)}<br/><span style="color:#544d72">Demand index ${Number(p.city_demand_index).toFixed(0)} · ${Number(p.inbound_routes)} inbound routes · ${esc(p.iatas)}</span>`).addTo(m);
      });
      m.on("mouseleave", "cities", () => { m.getCanvas().style.cursor = ""; popup.remove(); });
      m.on("click", "cities", (e: MapLayerMouseEvent) => { const p = e.features?.[0]?.properties; if (p) cb.current?.(p as Rec); });
      setReady(true);
    });
    return () => m.remove();
  }, []);

  useEffect(() => {
    if (!ready) return;
    (map.current!.getSource("cities") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: cities.filter((c) => c.lat != null).map((c) => ({ type: "Feature", geometry: { type: "Point", coordinates: [c.lon, c.lat] }, properties: c })),
    });
  }, [ready, cities]);

  return <div className="mini-map" style={{ height }}><div ref={el} style={{ position: "absolute", inset: 0 }} /></div>;
}
