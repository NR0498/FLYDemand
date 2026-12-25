import { useEffect, useRef } from "react";

export interface GlobeRoute { o_lat: number; o_lon: number; d_lat: number; d_lon: number; pax_per_day?: number }
export interface GlobeHub { lat: number; lon: number; hub_score?: number }

const RAD = Math.PI / 180;

/** Spherical interpolation between two lat/lon points (great-circle path). */
function slerp(lat1: number, lon1: number, lat2: number, lon2: number, t: number): [number, number] {
  const p1 = [Math.cos(lat1 * RAD) * Math.cos(lon1 * RAD), Math.cos(lat1 * RAD) * Math.sin(lon1 * RAD), Math.sin(lat1 * RAD)];
  const p2 = [Math.cos(lat2 * RAD) * Math.cos(lon2 * RAD), Math.cos(lat2 * RAD) * Math.sin(lon2 * RAD), Math.sin(lat2 * RAD)];
  const dot = Math.min(1, Math.max(-1, p1[0] * p2[0] + p1[1] * p2[1] + p1[2] * p2[2]));
  const om = Math.acos(dot);
  if (om < 1e-6) return [lat1, lon1];
  const a = Math.sin((1 - t) * om) / Math.sin(om), b = Math.sin(t * om) / Math.sin(om);
  const x = a * p1[0] + b * p2[0], y = a * p1[1] + b * p2[1], z = a * p1[2] + b * p2[2];
  return [Math.atan2(z, Math.hypot(x, y)) / RAD, Math.atan2(y, x) / RAD];
}

/** Rotating soft-pastel porcelain & sky-glass orthographic globe (canvas 2D) of real hubs and analysed routes, drag to spin. */
export default function HeroGlobe({ routes, hubs }: { routes: GlobeRoute[]; hubs: GlobeHub[] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const state = useRef({ rotLon: -20, rotLat: 18, drag: false, lastX: 0, lastY: 0, vel: 0.06 });

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0, size = 0, dpr = 1;
    const paths = routes.slice(0, 160).map((r, idx) => {
      const pts: [number, number][] = [];
      for (let i = 0; i <= 40; i++) pts.push(slerp(r.o_lat, r.o_lon, r.d_lat, r.d_lon, i / 40));
      return { pts, speed: 0.00006 + Math.random() * 0.00008, off: Math.random(), mint: idx % 3 === 0 };
    });
    // graticule dots for the sphere texture
    const dots: [number, number][] = [];
    for (let lat = -80; lat <= 80; lat += 8) for (let lon = -180; lon < 180; lon += 8 / Math.max(0.2, Math.cos(lat * RAD))) dots.push([lat, lon]);

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      size = canvas.clientWidth;
      canvas.width = size * dpr; canvas.height = size * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const project = (lat: number, lon: number, R: number, c: number): [number, number, number] => {
      const s = state.current;
      const l = (lon + s.rotLon) * RAD, p = lat * RAD, p0 = s.rotLat * RAD;
      const x = Math.cos(p) * Math.sin(l);
      const y = Math.cos(p0) * Math.sin(p) - Math.sin(p0) * Math.cos(p) * Math.cos(l);
      const z = Math.sin(p0) * Math.sin(p) + Math.cos(p0) * Math.cos(p) * Math.cos(l); // >0 = facing viewer
      return [c + x * R, c - y * R, z];
    };

    const draw = (now: number) => {
      const s = state.current;
      if (!s.drag && !reduced) s.rotLon += s.vel;
      const c = size / 2, R = size * 0.42;
      ctx.clearRect(0, 0, size, size);

      // soft pastel atmosphere halo
      const atm = ctx.createRadialGradient(c, c, R * 0.82, c, c, R * 1.28);
      atm.addColorStop(0, "rgba(165,148,249,0.28)");
      atm.addColorStop(0.55, "rgba(179,221,252,0.16)");
      atm.addColorStop(1, "rgba(165,148,249,0)");
      ctx.fillStyle = atm;
      ctx.beginPath(); ctx.arc(c, c, R * 1.28, 0, Math.PI * 2); ctx.fill();

      // luminous porcelain-sky sphere body
      const body = ctx.createRadialGradient(c - R * 0.34, c - R * 0.34, R * 0.08, c, c, R);
      body.addColorStop(0, "#ffffff");
      body.addColorStop(0.45, "#ece7fe");
      body.addColorStop(0.82, "#d4e6fd");
      body.addColorStop(1, "#d8cbf8");
      ctx.fillStyle = body;
      ctx.beginPath(); ctx.arc(c, c, R, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(124,106,230,0.34)";
      ctx.lineWidth = 1.25;
      ctx.stroke();

      // graticule dot texture
      for (const [lat, lon] of dots) {
        const [x, y, z] = project(lat, lon, R, c);
        if (z <= 0) continue;
        ctx.fillStyle = `rgba(99,82,212,${0.10 + z * 0.22})`;
        ctx.fillRect(x - 0.7, y - 0.7, 1.4, 1.4);
      }

      // great-circle routes & moving pastel aircraft beacons
      for (const p of paths) {
        ctx.beginPath();
        let pen = false;
        for (const [lat, lon] of p.pts) {
          const [x, y, z] = project(lat, lon, R, c);
          if (z > 0) { pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true; } else pen = false;
        }
        ctx.strokeStyle = p.mint ? "rgba(54,169,160,0.26)" : "rgba(224,139,103,0.32)";
        ctx.lineWidth = 0.95;
        ctx.stroke();

        // moving aircraft glow
        const t = (now * p.speed + p.off) % 1;
        const idx = Math.floor(t * (p.pts.length - 1));
        const [x, y, z] = project(p.pts[idx][0], p.pts[idx][1], R, c);
        if (z > 0) {
          const g = ctx.createRadialGradient(x, y, 0, x, y, 6);
          if (p.mint) {
            g.addColorStop(0, "rgba(46,154,146,0.95)");
            g.addColorStop(1, "rgba(121,212,199,0)");
          } else {
            g.addColorStop(0, "rgba(224,125,86,0.95)");
            g.addColorStop(1, "rgba(247,183,150,0)");
          }
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.beginPath(); ctx.arc(x, y, 1.4, 0, Math.PI * 2); ctx.fill();
        }
      }

      // hubs
      for (const h of hubs) {
        const [x, y, z] = project(h.lat, h.lon, R, c);
        if (z <= 0) continue;
        const r = 1.4 + ((h.hub_score ?? 80) / 100) * 2.1;
        ctx.fillStyle = `rgba(104,86,222,${0.48 + z * 0.48})`;
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      }

      // warm blush-peach specular rim on lower limb
      const rim = ctx.createRadialGradient(c + R * 0.42, c + R * 0.48, R * 0.15, c, c, R);
      rim.addColorStop(0, "rgba(247,183,150,0)");
      rim.addColorStop(0.7, "rgba(247,183,150,0.06)");
      rim.addColorStop(1, "rgba(242,153,171,0.22)");
      ctx.fillStyle = rim;
      ctx.beginPath(); ctx.arc(c, c, R, 0, Math.PI * 2); ctx.fill();

      raf = requestAnimationFrame(draw);
    };

    const down = (e: PointerEvent) => { const s = state.current; s.drag = true; s.lastX = e.clientX; s.lastY = e.clientY; canvas.setPointerCapture(e.pointerId); };
    const move = (e: PointerEvent) => {
      const s = state.current;
      if (!s.drag) return;
      s.rotLon += (e.clientX - s.lastX) * 0.35;
      s.rotLat = Math.max(-60, Math.min(60, s.rotLat + (e.clientY - s.lastY) * 0.25));
      s.lastX = e.clientX; s.lastY = e.clientY;
    };
    const up = () => { state.current.drag = false; };

    resize();
    raf = requestAnimationFrame(draw);
    window.addEventListener("resize", resize);
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", up);
    };
  }, [routes, hubs]);

  return <canvas ref={ref} style={{ width: "100%", height: "100%", cursor: "grab", touchAction: "none" }} aria-label="Rotating globe of analysed air routes" role="img" />;
}
