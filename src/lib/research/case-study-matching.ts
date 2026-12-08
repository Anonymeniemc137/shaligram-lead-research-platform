import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";

interface CaseStudyRow {
  id: string;
  project_name: string;
  client_industry: string | null;
  client_description: string | null;
  business_problem: string | null;
  solution_delivered: string | null;
  technologies_used: string[];
  project_outcomes: string | null;
  measurable_results: string | null;
  relevant_services: string[];
}

interface MatchResult {
  case_study_id: string;
  relevance_score: number;
  match_reason: string;
}

/**
 * After research, ask Claude to pick the 2–3 best-matching case studies
 * from the org's library. Returns early if no case studies exist.
 */
export async function matchCaseStudies({
  admin,
  apiKey,
  model,
  orgId,
  leadId,
  ownerId,
  runId,
  lead,
  signals,
}: {
  admin: SupabaseClient;
  apiKey: string;
  model: string;
  orgId: string;
  leadId: string;
  ownerId: string;
  runId: string;
  lead: { company_name: string; industry: string | null; employee_count: number | null; title: string | null };
  signals: Array<{ category: string; title: string; explanation: string }>;
}): Promise<void> {
  // Load all case studies for this org (global — all BAs can see them)
  const { data: studies } = await admin
    .from("case_studies")
    .select("id, project_name, client_industry, client_description, business_problem, solution_delivered, technologies_used, project_outcomes, measurable_results, relevant_services, category")
    .eq("org_id", orgId);

  if (!studies?.length) return; // nothing to match

  // Check if the lead is in a campaign with a category — prioritize matching case studies
  const { data: leadRow } = await admin.from("leads").select("campaign_id").eq("id", leadId).single();
  let campaignCategory: string | null = null;
  if (leadRow?.campaign_id) {
    const { data: camp } = await admin.from("campaigns").select("category").eq("id", leadRow.campaign_id).single();
    campaignCategory = (camp?.category as string) ?? null;
  }

  // Build the matching prompt
  const caseStudyList = (studies as CaseStudyRow[]).map((cs, i) => {
    const parts = [
      `[${i + 1}] ID: ${cs.id}`,
      `Project: ${cs.project_name}`,
      cs.client_industry ? `Industry: ${cs.client_industry}` : null,
      cs.client_description ? `Client: ${cs.client_description}` : null,
      cs.business_problem ? `Problem: ${cs.business_problem}` : null,
      cs.solution_delivered ? `Solution: ${cs.solution_delivered}` : null,
      cs.technologies_used.length ? `Technologies: ${cs.technologies_used.join(", ")}` : null,
      cs.project_outcomes ? `Outcomes: ${cs.project_outcomes}` : null,
      cs.measurable_results ? `Results: ${cs.measurable_results}` : null,
      cs.relevant_services.length ? `Services: ${cs.relevant_services.join(", ")}` : null,
    ];
    return parts.filter(Boolean).join("\n");
  }).join("\n\n");

  const signalSummary = signals.slice(0, 10).map((s) =>
    `- [${s.category}] ${s.title}: ${s.explanation}`
  ).join("\n");

  const prompt = `You are matching a prospect to past case studies for a B2B sales team.

## Prospect
Company: ${lead.company_name}
Industry: ${lead.industry ?? "Unknown"}
Size: ${lead.employee_count ? `~${lead.employee_count} employees` : "Unknown"}
Contact title: ${lead.title ?? "Unknown"}

## Buying signals found during research
${signalSummary || "No signals available."}

## Case study library
${caseStudyList}

## Instructions
Pick the 2–3 case studies that best match this prospect. Match on:
- Industry similarity
- Business problem similarity
- Technology requirements indicated by the signals
- Service relevance to the prospect's needs
${campaignCategory ? `- PRIORITY: This prospect belongs to a campaign in the "${campaignCategory}" category — give higher scores to case studies in the same category.` : ""}

For each match, explain specifically why this case study is relevant to THIS prospect.

IMPORTANT:
- Only use case studies from the library above. Never invent projects.
- If fewer than 2 case studies are relevant, return only the ones that genuinely match.
- If none are relevant, return an empty array.

Return ONLY valid JSON (no markdown, no code fences):
[
  {
    "case_study_id": "uuid from the library",
    "relevance_score": 0-100,
    "match_reason": "Specific explanation of why this matches"
  }
]`;

  try {
    const client = new Anthropic({ apiKey });
    const response = await client.messages.create({
      model,
      max_tokens: 1024,
      messages: [{ role: "user", content: prompt }],
    });

    const textBlock = response.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") return;

    let jsonStr = textBlock.text.trim();
    const fenceMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenceMatch) jsonStr = fenceMatch[1].trim();

    const matches: MatchResult[] = JSON.parse(jsonStr);
    if (!Array.isArray(matches) || matches.length === 0) return;

    // Validate that returned IDs exist in the library
    const validIds = new Set((studies as CaseStudyRow[]).map((s) => s.id));
    const validMatches = matches.filter(
      (m) => validIds.has(m.case_study_id) && m.relevance_score >= 0 && m.relevance_score <= 100,
    );

    if (validMatches.length === 0) return;

    // Insert matches
    const rows = validMatches.map((m) => ({
      org_id: orgId,
      lead_id: leadId,
      owner_id: ownerId,
      case_study_id: m.case_study_id,
      research_run_id: runId,
      relevance_score: Math.round(m.relevance_score),
      match_reason: m.match_reason,
    }));

    await admin.from("case_study_matches").insert(rows);
  } catch (err) {
    // Case study matching is non-critical — log but don't fail the research run
    console.error("Case study matching failed:", err instanceof Error ? err.message : err);
  }
}
