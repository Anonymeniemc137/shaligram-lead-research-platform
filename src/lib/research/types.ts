/** Types shared between the research engine, scoring and UI. */

export type SignalCategory =
  | "hiring"
  | "financial"
  | "technology"
  | "product"
  | "expansion"
  | "partnership"
  | "leadership"
  | "funding"
  | "other";

export type ConfidenceLevel = "high" | "medium" | "low";

export type FreshnessBand = "recent" | "relevant" | "older" | "historical" | "unverified";

/** A single buying signal extracted by Claude. */
export interface ExtractedSignal {
  category: SignalCategory;
  title: string;
  explanation: string;
  evidence: string;
  source_url: string;
  source_published_at: string | null; // ISO date or null
  confidence: ConfidenceLevel;
  is_verified_fact: boolean;
  relevance: string;
}

/** What Claude returns as structured JSON. */
export interface ResearchOutput {
  summary: {
    why_contact: string;
    what_is_happening: string;
    why_it_creates_need: string;
    which_service_fits: string;
    why_now: string;
    best_angle: string;
  };
  signals: ExtractedSignal[];
}

/** Scoring weights from organizations.scoring_weights. */
export interface ScoringWeights {
  signal_strength: number;
  relevance: number;
  recency: number;
  evidence_quality: number;
  growth: number;
  project_value: number;
  signal_count: number;
}

/** Per-factor breakdown stored in lead_scores.breakdown. */
export interface ScoreBreakdown {
  signal_strength: { points: number; max: number; detail: string };
  relevance: { points: number; max: number; detail: string };
  recency: { points: number; max: number; detail: string };
  evidence_quality: { points: number; max: number; detail: string };
  growth: { points: number; max: number; detail: string };
  project_value: { points: number; max: number; detail: string };
  signal_count: { points: number; max: number; detail: string };
  total: number;
}

export type PriorityLevel = "high" | "medium" | "low";

/** Value multiplier band from organizations.value_multipliers. */
export interface ValueBand {
  min_employees: number;
  max_employees: number | null;
  multiplier: number;
}

/** Freshness bands from organizations.freshness_bands. */
export interface FreshnessBands {
  recent: number;
  relevant: number;
  older: number;
}

/** Token/cost usage tracked per research run. */
export interface UsageAccumulator {
  input_tokens: number;
  output_tokens: number;
  web_searches: number;
  cost_usd: number;
}
