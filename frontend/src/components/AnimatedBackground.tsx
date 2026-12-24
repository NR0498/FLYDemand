import { useEffect, useRef } from "react";

/**
 * Full-viewport animated backdrop: drifting aurora blobs (purple / gold / red),
 * a twinkling star field and glowing flight trails arcing across the sky.
 * Pauses when the tab is hidden; renders one static frame for reduced-motion users.
 */
interface Trail { x0: number; y0: number; x1: number; y1: number; cx: number; cy: number; t: number; speed: number; hue: string }

const BLOBS = [
  { c: [91, 63, 214], r: 0.55, x: 0.2, y: 0.25, sx: 0.00007, sy: 0.00005, a: 0.42 },
  { c: [139, 108, 240], r: 0.45, x: 0.8, y: 0.2, sx: 0.00005, sy: 0.00008, a: 0.3 },
  { c: [184, 132, 26], r: 0.38, x: 0.75, y: 0.8, sx: 0.00006, sy: 0.00004, a: 0.16 },
  { c: [224, 70, 75], r: 0.32, x: 0.15, y: 0.85, sx: 0.00004, sy: 0.00007, a: 0.11 },
];

export default function AnimatedBackground() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, dpr = 1, raf = 0, last = 0, running = true;
    let stars: { x: number; y: number; r: number; p: number }[] = [];
    const trails: Trail[] = [];

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth; h = window.innerHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      canvas.style.width = `${w}px`; canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round((w * h) / 9000);
      stars = Array.from({ length: n }, () => ({ x: Math.random() * w, y: Math.random() * h, r: Math.random() * 1.1 + 0.2, p: Math.random() * Math.PI * 2 }));
    };

    const spawn = () => {
      const fromLeft = Math.random() < 0.5;
      const y0 = h * (0.25 + Math.random() * 0.6), y1 = h * (0.1 + Math.random() * 0.6);
      const x0 = fromLeft ? -40 : w + 40, x1 = fromLeft ? w + 40 : -40;
      trails.push({ x0, y0, x1, y1, cx: w / 2 + (Math.random() - 0.5) * w * 0.4, cy: Math.min(y0, y1) - h * (0.15 + Math.random() * 0.25),
        t: 0, speed: 0.00006 + Math.random() * 0.00006, hue: Math.random() < 0.65 ? "230,193,90" : "180,160,255" });
    };

    const point = (tr: Trail, t: number) => {
      const u = 1 - t;
      return [u * u * tr.x0 + 2 * u * t * tr.cx + t * t * tr.x1, u * u * tr.y0 + 2 * u * t * tr.cy + t * t * tr.y1];
    };

    const draw = (now: number) => {
      const dt = last ? Math.min(now - last, 50) : 16;
      last = now;
      const scroll = window.scrollY || 0;
      ctx.clearRect(0, 0, w, h);
      // base wash
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#08050f"); g.addColorStop(1, "#050308");
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      // aurora blobs
      ctx.globalCompositeOperation = "lighter";
      for (const b of BLOBS) {
        const bx = (b.x + Math.sin(now * b.sx * 6) * 0.08) * w;
        const by = (b.y + Math.cos(now * b.sy * 6) * 0.06) * h - scroll * 0.08;
        const r = b.r * Math.max(w, h);
        const rg = ctx.createRadialGradient(bx, by, 0, bx, by, r);
        rg.addColorStop(0, `rgba(${b.c.join(",")},${b.a})`);
        rg.addColorStop(1, `rgba(${b.c.join(",")},0)`);
        ctx.fillStyle = rg; ctx.fillRect(0, 0, w, h);
      }
      ctx.globalCompositeOperation = "source-over";
      // stars
      for (const s of stars) {
        const tw = 0.45 + 0.55 * Math.abs(Math.sin(now * 0.0008 + s.p));
        const y = ((s.y - scroll * 0.03) % h + h) % h;
        ctx.fillStyle = `rgba(230,224,255,${0.5 * tw})`;
        ctx.beginPath(); ctx.arc(s.x, y, s.r, 0, Math.PI * 2); ctx.fill();
      }
      // flight trails
      if (!reduced && trails.length < 5 && Math.random() < dt / 2600) spawn();
      for (let i = trails.length - 1; i >= 0; i--) {
        const tr = trails[i];
        tr.t += tr.speed * dt;
        if (tr.t > 1.15) { trails.splice(i, 1); continue; }
        const head = Math.min(tr.t, 1), tail = Math.max(0, tr.t - 0.22);
        ctx.lineWidth = 1.4; ctx.lineCap = "round";
        const steps = 24;
        for (let k = 0; k < steps; k++) {
          const a = tail + ((head - tail) * k) / steps, b2 = tail + ((head - tail) * (k + 1)) / steps;
          const [x1, y1] = point(tr, a), [x2, y2] = point(tr, b2);
          ctx.strokeStyle = `rgba(${tr.hue},${(k / steps) * 0.55})`;
          ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        }
        if (tr.t <= 1) {
          const [hx, hy] = point(tr, head);
          const glow = ctx.createRadialGradient(hx, hy, 0, hx, hy, 10);
          glow.addColorStop(0, `rgba(${tr.hue},0.9)`); glow.addColorStop(1, `rgba(${tr.hue},0)`);
          ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(hx, hy, 10, 0, Math.PI * 2); ctx.fill();
        }
      }
      // vignette
      const v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.8);
      v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,0.55)");
      ctx.fillStyle = v; ctx.fillRect(0, 0, w, h);

      if (running && !reduced) raf = requestAnimationFrame(draw);
    };

    const onVis = () => {
      running = !document.hidden;
      cancelAnimationFrame(raf);
      if (running && !reduced) { last = 0; raf = requestAnimationFrame(draw); }
    };

    resize();
    raf = requestAnimationFrame(draw);
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", onVis);
    const onScroll = () => { if (reduced) requestAnimationFrame(draw); };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return <canvas ref={ref} aria-hidden style={{ position: "fixed", inset: 0, zIndex: 0, pointerEvents: "none" }} />;
}
