export type Rec = Record<string, any>;

export interface RouteSummary {
  route: string; origin: string; destination: string; origin_city: string; destination_city: string;
  origin_iso2: string; destination_iso2: string; origin_continent: string; destination_continent: string;
  distance_km: number; haul: "short" | "medium" | "long"; is_domestic: boolean; n_carriers: number; n_lcc: number;
  median_fare: number; min_fare: number; p90_fare: number; fare_cv: number; fare_per_100km: number;
  best_lead_days: number; best_lead_fare: number; last_minute_fare: number; savings_vs_last_minute: number;
  peak_day_premium: number; pax_per_day: number; seats_per_day: number; avg_load_factor: number; segment: string;
}

export interface CountryIndex {
  iso2: string; iso3: string; country: string; continent: string; continent_name: string; rank: number;
  demand_index: number; tier: "Hotspot" | "Strong" | "Moderate" | "Emerging"; tourism_arrivals: number;
  tourism_cagr_to_2030: number | null; air_passengers: number; air_recovery_vs_2019: number | null;
  air_cagr_to_2030: number | null; spend_per_visitor_usd: number | null; connectivity_score: number | null;
  gdp_per_capita_usd: number | null; population: number | null; flights_per_capita: number | null;
  score_tourism_scale: number; score_tourism_growth: number; score_air_recovery: number;
  score_connectivity: number; score_spend_per_visitor: number;
}

export interface Insight { title: string; category: string; detail: string; metric: string; confidence: string }
export interface InsightsPayload {
  headline: string; summary: string; insights: Insight[];
  recommendations: { audience: string; action: string; rationale: string }[];
  watch_outs?: string[]; source: "llm" | "rules"; model?: string | null; provider?: string;
  generated_at?: string; cached?: boolean; fallback_reason?: string;
}

export interface Meta {
  version: string;
  llm: { provider: string; model: string; enabled: boolean };
  features: { feedback_email: boolean; live_flights_refresh_s: number; live_flights_authenticated: boolean };
  counts: { airports: number; network_routes: number; active_airlines: number; analysed_routes: number;
    fare_observations: number; countries_with_indicators: number };
  analytics: Rec;
  countries: { iso2: string; iso3: string; country: string; continent_name: string }[];
  sources: { name: string; url?: string; kind: string; license?: string; note?: string }[];
}

/** [icao24, callsign, origin_country, lon, lat, altitude_m, velocity_ms, heading, vertical_rate, on_ground, airline, position_time] */
export type Aircraft = [string, string, string, number, number, number, number, number, number, boolean, string | null, number];
export interface LiveSnapshot {
  time: number | null; fetched_at: number | null; age_s: number | null; next_refresh_s: number; stale: boolean;
  error: string | null; authenticated: boolean; provider?: string; count: number; aircraft: Aircraft[];
  stats: { top_registration_countries: { country: string; aircraft: number }[]; median_altitude_m: number; above_10km: number };
  attribution: string;
}
