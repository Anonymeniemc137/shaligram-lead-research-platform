import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import { decryptSecret } from "@/lib/crypto";
import { buildResearchPrompt } from "./prompt";
import { matchCaseStudies } from "./case-study-matching";
import { generateEmailSequence } from "./email-generation";
import { computeScore } from "./scoring";
import type {
  FreshnessBands,
  ResearchOutput,
  ScoringWeights,
  UsageAccumulator,
  ValueBand,
} from "./types";

// Pricing (approximate, per Anthropic docs as of late 2026)
const TOKEN_COST_PER_1K_INPUT = 0.003; // Sonnet 5.5 default
const TOKEN_COST_PER_1K_OUTPUT = 0.015;
const WEB_SEARCH_COST = 0.01; // $10 per 1,000 searches

/**
 * Run the full research pipeline for one lead.
 * Called from the research API route. Updates the database directly
 * using the admin client (service role) since this runs server-side.
 */
export async function runResearch(runId: string): Promise<void> {
  console.log("[engine] runResearch started for run:", runId);
  const admin = createAdminClient();

  // 1. Load the research run
  const { data: run, error: runErr } = await admin
    .from("research_runs")
    .select("*")
    .eq("id", runId)
    .single();

  if (runErr || !run) {
    console.error("[engine] Research run not found:", runId, runErr?.message);
    throw new Error(`Research run not found: ${runErr?.message ?? "no data"}`);
  }
  console.log("[engine] Run loaded. lead_id:", run.lead_id, "org_id:", run.org_id);

  // Load lead and org separately to avoid join issues
  const { data: lead, error: leadErr } = await admin
    .from("leads")
    .select("*")
    .eq("id", run.lead_id)
    .single();

  const { data: org, error: orgErr } = await admin
    .from("organizations")
    .select("*")
    .eq("id", run.org_id)
    .single();

  if (leadErr || !lead || orgErr || !org) {
    const msg = `Data not found: ${leadErr?.message ?? ""} ${orgErr?.message ?? ""}`.trim();
    console.error("[engine] Lead or org not found:", msg);
    await admin.from("research_runs").update({
      status: "failed",
      error: msg,
      finished_at: new Date().toISOString(),
    }).eq("id", runId);
    throw new Error(msg);
  }
  console.log("[engine] Lead:", lead.company_name, "| Org:", org.name);

  // Mark as running
  await admin
    .from("research_runs")
    .update({ status: "running", started_at: new Date().toISOString() })
    .eq("id", runId);
  console.log("[engine] Marked as running");

  try {
    // 2. Decrypt the Anthropic key
    const { data: secrets } = await admin
      .from("org_secrets")
      .select("anthropic_api_key_enc")
      .eq("org_id", run.org_id)
      .single();

    if (!secrets?.anthropic_api_key_enc) {
      throw new Error("No Anthropic API key configured. Go to Integrations to add one.");
    }
    console.log("[engine] Anthropic key found, decrypting...");

    const apiKey = decryptSecret(secrets.anthropic_api_key_enc);
    console.log("[engine] Key decrypted, last 4:", apiKey.slice(-4));
    const model = (org.claude_model as string) || "claude-sonnet-4-5";
    const costCap = org.research_cost_cap_usd as number | null;
    console.log("[engine] Model:", model, "| Cost cap:", costCap);

    // 3. Call Claude with web search
    console.log("[engine] Calling Claude API...");
    const client = new Anthropic({ apiKey });
    const prompt = buildResearchPrompt(
      {
        first_name: lead.first_name as string | null,
        last_name: lead.last_name as string | null,
        email: lead.email as string,
        title: lead.title as string | null,
        company_name: lead.company_name as string,
        company_website: lead.company_website as string | null,
        company_linkedin_url: lead.company_linkedin_url as string | null,
        person_linkedin_url: lead.person_linkedin_url as string | null,
        industry: lead.industry as string | null,
        employee_count: lead.employee_count as number | null,
        country: lead.country as string | null,
      },
      {
        name: org.name as string,
        description: org.description as string | null,
        services: (org.services as string[]) ?? [],
        target_industries: (org.target_industries as string[]) ?? [],
        differentiators: org.differentiators as string | null,
      },
    );

    const response = await client.messages.create({
      model,
      max_tokens: 16384,
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 10 } as unknown as Anthropic.Tool],
      messages: [{ role: "user", content: prompt }],
    });
    console.log("[engine] Claude response received. Stop reason:", response.stop_reason, "| Blocks:", response.content.length);

    // If Claude hit max_tokens, the JSON is likely truncated — try to recover
    if (response.stop_reason === "max_tokens") {
      console.warn("[engine] Response was truncated (max_tokens). Will attempt to parse partial JSON.");
    }

    // 4. Track usage
    const usage: UsageAccumulator = {
      input_tokens: response.usage?.input_tokens ?? 0,
      output_tokens: response.usage?.output_tokens ?? 0,
      web_searches: 0,
      cost_usd: 0,
    };

    // Count web searches from the response
    const visitedUrls = new Set<string>();
    for (const block of response.content) {
      if (block.type === "web_search_tool_result" && "content" in block) {
        usage.web_searches++;
        const results = (block as unknown as { content: unknown[] }).content;
        if (Array.isArray(results)) {
          for (const r of results) {
            if (typeof r === "object" && r && "url" in r && typeof (r as { url?: string }).url === "string") {
              visitedUrls.add((r as { url: string }).url);
            }
          }
        }
      }
    }

    usage.cost_usd =
      (usage.input_tokens / 1000) * TOKEN_COST_PER_1K_INPUT +
      (usage.output_tokens / 1000) * TOKEN_COST_PER_1K_OUTPUT +
      usage.web_searches * WEB_SEARCH_COST;

    // Check cost cap
    if (costCap && usage.cost_usd > costCap) {
      await markFailed(admin, runId, usage, `Cost cap exceeded: $${usage.cost_usd.toFixed(4)} > $${costCap}`);
      return;
    }

    // 5. Extract the JSON response
    // Claude with web_search returns many content blocks (web_search_tool_use,
    // web_search_tool_result, text). Concatenate ALL text blocks, then find the JSON.
    const allText = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("\n");

    if (!allText.trim()) {
      await markFailed(admin, runId, usage, "Claude returned no text response.");
      return;
    }
    console.log("[engine] Combined text length:", allText.length, "chars from", response.content.filter((b) => b.type === "text").length, "text blocks");

    let parsed: ResearchOutput;
    try {
      // Try to find and extract JSON from the combined text
      let jsonStr = allText.trim();

      // Remove code fences if present
      const fenceMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
      if (fenceMatch) jsonStr = fenceMatch[1].trim();

      // Find the first { that starts a JSON object
      const jsonStart = jsonStr.indexOf("{");
      if (jsonStart > 0) {
        jsonStr = jsonStr.substring(jsonStart);
      }

      // Find the matching closing }
      const jsonEnd = jsonStr.lastIndexOf("}");
      if (jsonEnd > 0) {
        jsonStr = jsonStr.substring(0, jsonEnd + 1);
      }

      try {
        parsed = JSON.parse(jsonStr);
        console.log("[engine] JSON parsed successfully. Signals:", parsed.signals?.length ?? 0);
      } catch {
        console.warn("[engine] JSON parse failed, attempting repair. First 300 chars:", jsonStr.substring(0, 300));
        // Try to extract signals array even from broken JSON
        const signalMatches = allText.match(/\{[^{}]*?"category"\s*:\s*"[^"]*?"[^{}]*?"title"\s*:\s*"[^"]*?"[^{}]*?\}/g);
        if (signalMatches?.length) {
          const signals = signalMatches
            .map((m) => { try { return JSON.parse(m); } catch { return null; } })
            .filter(Boolean);
          parsed = {
            summary: { why_contact: "Research completed (response partially parsed).", what_is_happening: "", why_it_creates_need: "", which_service_fits: "", why_now: "", best_angle: "" },
            signals,
          } as ResearchOutput;
          console.log("[engine] Extracted", signals.length, "signals from broken JSON");
        } else {
          throw new Error("No parseable signals found");
        }
      }
    } catch (parseErr) {
      const preview = allText.substring(0, 300);
      console.error("[engine] JSON parse completely failed. Preview:", preview);
      await markFailed(admin, runId, usage, `Could not parse response as JSON. Stop reason: ${response.stop_reason}. Preview: ${preview}`);
      return;
    }

    if (!parsed.signals || !Array.isArray(parsed.signals)) {
      await markFailed(admin, runId, usage, "Claude returned no signals array.");
      return;
    }

    // 6. Validate signals — drop any whose source_url wasn't visited
    const validSignals = parsed.signals.filter((s) => {
      if (!s.source_url) return false;
      // Check if the URL (or its domain) was in the web search results
      try {
        const signalDomain = new URL(s.source_url).hostname;
        for (const visited of visitedUrls) {
          try {
            if (new URL(visited).hostname === signalDomain) return true;
          } catch { /* skip invalid URLs */ }
        }
      } catch { /* invalid signal URL */ }
      return false;
    });

    // 7. Score
    const freshnessBands = (org.freshness_bands as FreshnessBands) ?? { recent: 30, relevant: 90, older: 180 };
    const scoringWeights = (org.scoring_weights as ScoringWeights) ?? {
      signal_strength: 25, relevance: 20, recency: 15, evidence_quality: 15,
      growth: 10, project_value: 10, signal_count: 5,
    };
    const valueBands = (org.value_multipliers as ValueBand[]) ?? [];
    const minProjectSize = (org.min_project_size_usd as number) ?? 25000;

    const { score, priority, breakdown, estimatedValue, recommendedService, reasons } =
      computeScore(
        validSignals,
        scoringWeights,
        freshnessBands,
        lead.employee_count as number | null,
        minProjectSize,
        valueBands,
      );

    // 8. Write results to the database
    const now = new Date().toISOString();

    // Insert signals
    if (validSignals.length > 0) {
      const signalRows = validSignals.map((s) => ({
        org_id: run.org_id,
        lead_id: run.lead_id,
        owner_id: run.owner_id,
        research_run_id: runId,
        category: s.category,
        title: s.title,
        explanation: s.explanation,
        evidence: s.evidence,
        source_url: s.source_url,
        source_published_at: s.source_published_at || null,
        confidence: s.confidence,
        is_verified_fact: s.is_verified_fact,
        relevance: s.relevance,
        discovered_at: now,
      }));
      await admin.from("signals").insert(signalRows);
    }

    // Insert lead score
    await admin.from("lead_scores").insert({
      org_id: run.org_id,
      lead_id: run.lead_id,
      owner_id: run.owner_id,
      research_run_id: runId,
      score,
      priority,
      breakdown,
      reasons,
      recommended_service: recommendedService,
      estimated_value_usd: estimatedValue,
      computed_at: now,
    });

    // Check for job posting and high-growth signals
    const cat = (s: { category: string }) => s.category;
    const hasJobPostings = validSignals.some((s) =>
      cat(s) === "hiring" || s.title?.toLowerCase().includes("hiring") || s.title?.toLowerCase().includes("job posting"),
    );
    const isHighGrowth = validSignals.some((s) =>
      cat(s) === "funding" || cat(s) === "expansion" ||
      s.title?.toLowerCase().includes("funding") || s.title?.toLowerCase().includes("growth"),
    );
    const growthCategories = new Set(["funding", "expansion", "hiring"]);
    const growthSignals = validSignals
      .filter((s) => growthCategories.has(cat(s)))
      .map((s) => ({ category: s.category, title: s.title }));

    // Update cached fields on the lead
    await admin
      .from("leads")
      .update({
        research_status: "research_completed",
        opportunity_score: score,
        priority,
        estimated_value_usd: estimatedValue,
        service_opportunity: recommendedService,
        last_researched_at: now,
        has_job_postings: hasJobPostings,
        is_high_growth: isHighGrowth,
        growth_signals: growthSignals.length > 0 ? growthSignals : null,
      })
      .eq("id", run.lead_id);

    // Mark run as completed
    await admin
      .from("research_runs")
      .update({
        status: "completed",
        summary: typeof parsed.summary === "string" ? parsed.summary : JSON.stringify(parsed.summary),
        model,
        input_tokens: usage.input_tokens,
        output_tokens: usage.output_tokens,
        web_searches: usage.web_searches,
        cost_usd: usage.cost_usd,
        finished_at: now,
      })
      .eq("id", runId);

    // Log usage
    await admin.from("usage_log").insert({
      org_id: run.org_id,
      user_id: run.owner_id,
      lead_id: run.lead_id,
      research_run_id: runId,
      provider: "anthropic",
      operation: "research",
      input_tokens: usage.input_tokens,
      output_tokens: usage.output_tokens,
      units: usage.web_searches,
      cost_usd: usage.cost_usd,
    });

    // 9. Match case studies (non-critical — failures are logged but don't fail the run)
    await matchCaseStudies({
      admin,
      apiKey,
      model,
      orgId: run.org_id,
      leadId: run.lead_id,
      ownerId: run.owner_id,
      runId,
      lead: {
        company_name: lead.company_name as string,
        industry: lead.industry as string | null,
        employee_count: lead.employee_count as number | null,
        title: lead.title as string | null,
      },
      signals: validSignals.map((s) => ({
        category: s.category,
        title: s.title,
        explanation: s.explanation,
      })),
    });

    // 10. Generate email sequence (non-critical — failures don't fail the run)
    // Load sender name for email signatures
    const { data: ownerProfile } = await admin
      .from("profiles")
      .select("full_name, email")
      .eq("id", run.owner_id)
      .single();

    try {
      const seqId = await generateEmailSequence({
        runId,
        orgId: run.org_id,
        leadId: run.lead_id,
        ownerId: run.owner_id,
        senderName: ownerProfile?.full_name ?? ownerProfile?.email?.split("@")[0] ?? undefined,
      });
      if (seqId) {
        // Update lead status to drafted
        await admin
          .from("leads")
          .update({ research_status: "drafted" as unknown as string })
          .eq("id", run.lead_id);
      }
    } catch (emailErr) {
      console.error("Email generation failed (non-critical):", emailErr);
    }

  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await markFailed(admin, runId, { input_tokens: 0, output_tokens: 0, web_searches: 0, cost_usd: 0 }, message);
  }
}

async function markFailed(
  admin: ReturnType<typeof createAdminClient>,
  runId: string,
  usage: UsageAccumulator,
  error: string,
) {
  const now = new Date().toISOString();
  await admin
    .from("research_runs")
    .update({
      status: "failed",
      error,
      input_tokens: usage.input_tokens,
      output_tokens: usage.output_tokens,
      web_searches: usage.web_searches,
      cost_usd: usage.cost_usd,
      finished_at: now,
    })
    .eq("id", runId);

  // Also update lead status
  const { data: run } = await admin
    .from("research_runs")
    .select("lead_id")
    .eq("id", runId)
    .single();
  if (run) {
    await admin
      .from("leads")
      .update({ research_status: "failed" })
      .eq("id", run.lead_id);
  }
}
