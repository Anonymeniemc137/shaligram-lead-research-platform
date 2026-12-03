import "server-only";
import { createClient } from "@/lib/supabase/server";
import { computeScore } from "./scoring";
import type { ExtractedSignal, FreshnessBands, ScoringWeights, ValueBand } from "./types";

/**
 * Re-compute the score for a lead after a signal was rejected or un-rejected.
 * Uses the RLS client (called from server actions in the user's session).
 */
export async function rescoreLead(leadId: string, orgId: string, ownerId: string) {
  const supabase = await createClient();

  // Load active (non-rejected) signals
  const { data: signals } = await supabase
    .from("signals")
    .select("category, title, explanation, evidence, source_url, source_published_at, confidence, is_verified_fact, relevance, rejected_at")
    .eq("lead_id", leadId)
    .is("rejected_at", null);

  // Load org settings
  const { data: org } = await supabase
    .from("organizations")
    .select("scoring_weights, freshness_bands, value_multipliers, min_project_size_usd")
    .eq("id", orgId)
    .single();

  // Load lead for employee count
  const { data: lead } = await supabase
    .from("leads")
    .select("employee_count")
    .eq("id", leadId)
    .single();

  if (!org || !lead) return;

  const activeSignals = (signals ?? []) as unknown as ExtractedSignal[];
  const weights = (org.scoring_weights as ScoringWeights) ?? {
    signal_strength: 25, relevance: 20, recency: 15, evidence_quality: 15,
    growth: 10, project_value: 10, signal_count: 5,
  };
  const freshnessBands = (org.freshness_bands as FreshnessBands) ?? { recent: 30, relevant: 90, older: 180 };
  const valueBands = (org.value_multipliers as ValueBand[]) ?? [];
  const minProjectSize = (org.min_project_size_usd as number) ?? 25000;

  const { score, priority, breakdown, estimatedValue, recommendedService, reasons } =
    computeScore(activeSignals, weights, freshnessBands, lead.employee_count, minProjectSize, valueBands);

  const now = new Date().toISOString();

  // Insert new score record
  await supabase.from("lead_scores").insert({
    org_id: orgId,
    lead_id: leadId,
    owner_id: ownerId,
    score,
    priority,
    breakdown,
    reasons,
    recommended_service: recommendedService,
    estimated_value_usd: estimatedValue,
    computed_at: now,
  });

  // Update cached fields on lead
  await supabase
    .from("leads")
    .update({
      opportunity_score: score,
      priority,
      estimated_value_usd: estimatedValue,
      service_opportunity: recommendedService,
    })
    .eq("id", leadId);
}
