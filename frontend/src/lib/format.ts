export const CONTINENTS: Record<string, string> = {
  AF: "Africa", AS: "Asia", EU: "Europe", NA: "North America", OC: "Oceania", SA: "South America", World: "World",
};

const nf0 = new Intl.NumberFormat("en", { maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

export const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export const num = (v: unknown, d = 0) =>
  isNum(v) ? new Intl.NumberFormat("en", { maximumFractionDigits: d, minimumFractionDigits: d }).format(v) : "–";
export const int = (v: unknown) => (isNum(v) ? nf0.format(v) : "–");
export const big = (v: unknown) => (isNum(v) ? compact.format(v) : "–");
export const usd = (v: unknown, d = 0) => (isNum(v) ? `$${num(v, d)}` : "–");
/** v is a ratio (0.172 -> 17.2%). */
export const pct = (v: unknown, d = 1, signed = false) =>
  isNum(v) ? `${signed && v > 0 ? "+" : ""}${(v * 100).toFixed(d)}%` : "–";
export const km = (v: unknown) => (isNum(v) ? `${nf0.format(v)} km` : "–");
export const date = (s?: string | null, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) =>
  s ? new Date(s).toLocaleDateString("en", opts) : "–";
export const pValue = (p: number) => (p < 0.001 ? "p < 0.001" : `p = ${p.toFixed(3)}`);
export const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function flag(iso2?: string | null) {
  if (!iso2 || iso2.length !== 2) return "";
  return String.fromCodePoint(...[...iso2.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));
}

export function ago(epochS?: number | null) {
  if (!epochS) return "–";
  const s = Math.max(0, Math.round(Date.now() / 1000 - epochS));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}
