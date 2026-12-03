import "server-only";
import type {
  ConfidenceLevel,
  ExtractedSignal,
  FreshnessBand,
  FreshnessBands,
  PriorityLevel,
  ScoreBreakdown,
  ScoringWeights,
  ValueBand,
} from "./types";

/** Classify a signal's age into a freshness band. */
export function classifyFreshness(
  publishedAt: string | null,
  bands: FreshnessBands,
): FreshnessBand {
  if (!publishedAt) return "unverified";
  const days = Math.floor(
    (Date.now() - new Date(publishedAt).getTime()) / 86_400_000,
  );
  if (days <= bands.recent) return "recent";
  if (days <= bands.relevant) return "relevant";
  if (days <= bands.older) return "older";
  return "historical";
}

/** Map freshness to a 0–1 multiplier for scoring. */
function freshnessMultiplier(band: FreshnessBand): number {
  switch (band) {
    case "recent": return 1.0;
    case "relevant": return 0.75;
    case "older": return 0.4;
    case "historical": return 0.15;
    case "unverified": return 0.5;
  }
}

/** Map confidence to a 0–1 multiplier. */
function confidenceMultiplier(c: ConfidenceLevel): number {
  switch (c) {
    case "high": return 1.0;
    case "medium": return 0.7;
    case "low": return 0.4;
  }
}

/** Compute the estimated project value. */
export function estimateValue(
  employeeCount: number | null,
  minProjectSize: number,
  bands: ValueBand[],
): number {
  if (!employeeCount || !bands.length) return minProjectSize;
  const band = bands.find(
    (b) =>
      employeeCount >= b.min_employees &&
      (b.max_employees === null || employeeCount <= b.max_employees),
  );
  return minProjectSize * (band?.multiplier ?? 1);
}

/**
 * Formula-based scoring. Each factor is scored 0–100 and weighted.
 * The weights come from organizations.scoring_weights (they sum to 100).
 */
export function computeScore(
  signals: ExtractedSignal[],
  weights: ScoringWeights,
  freshnessBands: FreshnessBands,
  employeeCount: number | null,
  minProjectSize: number,
  valueBands: ValueBand[],
): { score: number; priority: PriorityLevel; breakdown: ScoreBreakdown; estimatedValue: number; recommendedService: string | null; reasons: string[] } {
  const active = signals.filter((s) => !("rejected_at" in s && s.rejected_at));
  const reasons: string[] = [];

  // --- Signal strength: average confidence of active signals ---
  const avgConfidence = active.length
    ? active.reduce((sum, s) => sum + confidenceMultiplier(s.confidence), 0) / active.length
    : 0;
  const signalStrengthRaw = Math.round(avgConfidence * 100);
  if (avgConfidence >= 0.8) reasons.push("Strong signal evidence");

  // --- Relevance: how many signals are verified facts vs inferences ---
  const verifiedRatio = active.length
    ? active.filter((s) => s.is_verified_fact).length / active.length
    : 0;
  const relevanceRaw = Math.round(verifiedRatio * 100);
  if (verifiedRatio >= 0.6) reasons.push("Mostly verified facts");

  // --- Recency: average freshness of signals ---
  const avgFreshness = active.length
    ? active.reduce(
        (sum, s) =>
          sum + freshnessMultiplier(classifyFreshness(s.source_published_at, freshnessBands)),
        0,
      ) / active.length
    : 0;
  const recencyRaw = Math.round(avgFreshness * 100);
  if (avgFreshness >= 0.7) reasons.push("Signals are recent");

  // --- Evidence quality: signals with high confidence AND verified ---
  const highQuality = active.filter(
    (s) => s.confidence === "high" && s.is_verified_fact,
  ).length;
  const evidenceRaw = active.length
    ? Math.round((highQuality / active.length) * 100)
    : 0;
  if (highQuality >= 2) reasons.push(`${highQuality} high-quality verified signals`);

  // --- Growth: hiring and expansion signals ---
  const growthSignals = active.filter(
    (s) => s.category === "hiring" || s.category === "expansion" || s.category === "funding",
  ).length;
  const growthRaw = Math.min(100, growthSignals * 25); // cap at 4 growth signals = 100
  if (growthSignals >= 2) reasons.push("Active hiring or expansion");

  // --- Project value: estimated value relative to min ---
  const estimatedValue = estimateValue(employeeCount, minProjectSize, valueBands);
  const valueRatio = estimatedValue / Math.max(minProjectSize, 1);
  const projectValueRaw = Math.min(100, Math.round(valueRatio * 50)); // 2x = 100
  if (valueRatio >= 1.5) reasons.push("Above-average project value");

  // --- Signal count: more signals = more opportunity ---
  const countRaw = Math.min(100, active.length * 15); // 7+ signals = 100
  if (active.length >= 5) reasons.push(`${active.length} distinct signals found`);

  // Weighted total
  const total = Math.round(
    (signalStrengthRaw * weights.signal_strength +
      relevanceRaw * weights.relevance +
      recencyRaw * weights.recency +
      evidenceRaw * weights.evidence_quality +
      growthRaw * weights.growth +
      projectValueRaw * weights.project_value +
      countRaw * weights.signal_count) /
      100,
  );
  const score = Math.max(0, Math.min(100, total));

  const priority: PriorityLevel =
    score >= 70 ? "high" : score >= 40 ? "medium" : "low";

  // Best-guess recommended service from the most common signal categories
  const categoryCounts = new Map<string, number>();
  for (const s of active) {
    categoryCounts.set(s.category, (categoryCounts.get(s.category) ?? 0) + 1);
  }
  const topCategory = [...categoryCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const recommendedService = topCategory
    ? `Opportunity in ${topCategory} area`
    : null;

  const breakdown: ScoreBreakdown = {
    signal_strength: { points: signalStrengthRaw, max: weights.signal_strength, detail: `Avg confidence: ${(avgConfidence * 100).toFixed(0)}%` },
    relevance: { points: relevanceRaw, max: weights.relevance, detail: `${(verifiedRatio * 100).toFixed(0)}% verified facts` },
    recency: { points: recencyRaw, max: weights.recency, detail: `Avg freshness: ${(avgFreshness * 100).toFixed(0)}%` },
    evidence_quality: { points: evidenceRaw, max: weights.evidence_quality, detail: `${highQuality} high-confidence verified signals` },
    growth: { points: growthRaw, max: weights.growth, detail: `${growthSignals} growth signals` },
    project_value: { points: projectValueRaw, max: weights.project_value, detail: `Est. $${estimatedValue.toLocaleString()}` },
    signal_count: { points: countRaw, max: weights.signal_count, detail: `${active.length} active signals` },
    total: score,
  };

  return { score, priority, breakdown, estimatedValue, recommendedService, reasons };
}
