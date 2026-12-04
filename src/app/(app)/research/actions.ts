"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { runResearch } from "@/lib/research/engine";
import { rescoreLead } from "@/lib/research/rescore";

/**
 * Start research for one or more leads.
 * Creates research_run records and runs the research directly.
 * Leads are processed one at a time within the server action.
 */
export async function startResearch(formData: FormData): Promise<{ ok?: boolean; started?: number; skipped?: number; error?: string }> {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const leadIds = formData.getAll("lead_id") as string[];

  if (!leadIds.length) return { error: "No leads selected." };

  const { data: leads } = await supabase
    .from("leads")
    .select("id, research_status")
    .in("id", leadIds)
    .eq("org_id", ctx.orgId);

  if (!leads?.length) return { error: "Leads not found." };

  // Filter out leads already being researched
  const eligible = leads.filter(
    (l) => l.research_status !== "queued" && l.research_status !== "researching",
  );

  if (!eligible.length) return { error: "All selected leads are already being researched." };

  const created: string[] = [];

  for (const lead of eligible) {
    // Create the research run
    const { data: run, error } = await supabase
      .from("research_runs")
      .insert({
        org_id: ctx.orgId,
        lead_id: lead.id,
        owner_id: ctx.userId,
        status: "queued",
      })
      .select("id")
      .single();

    if (error || !run) {
      // Likely duplicate (one active run per lead constraint)
      continue;
    }

    // Update lead status to queued
    await supabase
      .from("leads")
      .update({ research_status: "queued" })
      .eq("id", lead.id);

    // Run the research directly — no HTTP round-trip
    try {
      await runResearch(run.id);
    } catch (err) {
      console.error("Research failed for run", run.id, err);
    }

    created.push(run.id);
  }

  revalidatePath("/leads");
  revalidatePath("/research");

  return { ok: true, started: created.length, skipped: leads.length - eligible.length };
}

/** Retry a failed research run. Creates a new run with an incremented attempt. */
export async function retryResearch(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  await getSessionContext(); // auth guard
  const supabase = await createClient();
  const runId = formData.get("run_id") as string;
  if (!runId) return { error: "Missing run_id." };

  // Load the failed run
  const { data: oldRun } = await supabase
    .from("research_runs")
    .select("id, lead_id, org_id, owner_id, attempt, status")
    .eq("id", runId)
    .single();

  if (!oldRun || oldRun.status !== "failed") {
    return { error: "Run not found or not in failed state." };
  }

  // Create new run
  const { data: newRun, error } = await supabase
    .from("research_runs")
    .insert({
      org_id: oldRun.org_id,
      lead_id: oldRun.lead_id,
      owner_id: oldRun.owner_id,
      status: "queued",
      attempt: oldRun.attempt + 1,
    })
    .select("id")
    .single();

  if (error || !newRun) {
    return { error: error?.message ?? "Could not create retry run." };
  }

  await supabase
    .from("leads")
    .update({ research_status: "queued" })
    .eq("id", oldRun.lead_id);

  // Run directly
  try {
    await runResearch(newRun.id);
  } catch (err) {
    console.error("Research retry failed for run", newRun.id, err);
  }

  revalidatePath("/research");
  revalidatePath("/leads");
  return { ok: true };
}

/** Cancel/delete a queued or failed research run so the lead can be re-researched. */
export async function cancelResearchRun(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const runId = formData.get("run_id") as string;
  if (!runId) return { error: "Missing run_id." };

  const { data: run } = await supabase
    .from("research_runs")
    .select("id, lead_id, status")
    .eq("id", runId)
    .single();

  if (!run) return { error: "Run not found." };
  if (run.status === "running") return { error: "Cannot cancel a running job." };

  await supabase.from("research_runs").delete().eq("id", runId);

  // Reset lead if no other active runs
  const { count } = await supabase
    .from("research_runs")
    .select("id", { count: "exact", head: true })
    .eq("lead_id", run.lead_id)
    .in("status", ["queued", "running", "completed"]);

  if (!count) {
    await supabase.from("leads").update({ research_status: "new" }).eq("id", run.lead_id);
  }

  revalidatePath("/research");
  revalidatePath("/leads");
  return { ok: true };
}

/** Clear ALL queued runs in the org (stuck jobs). */
export async function clearQueue(): Promise<{ ok?: boolean; error?: string; cleared?: number }> {
  const ctx = await getSessionContext();
  const supabase = await createClient();

  const { data: queued } = await supabase
    .from("research_runs")
    .select("id, lead_id")
    .eq("org_id", ctx.orgId)
    .eq("status", "queued");

  if (!queued?.length) return { ok: true, cleared: 0 };

  await supabase.from("research_runs").delete().eq("org_id", ctx.orgId).eq("status", "queued");

  // Reset lead statuses for affected leads
  for (const leadId of [...new Set(queued.map((r) => r.lead_id))]) {
    const { count } = await supabase
      .from("research_runs")
      .select("id", { count: "exact", head: true })
      .eq("lead_id", leadId)
      .eq("status", "completed");

    await supabase.from("leads")
      .update({ research_status: count ? "research_completed" : "new" })
      .eq("id", leadId);
  }

  revalidatePath("/research");
  revalidatePath("/leads");
  return { ok: true, cleared: queued.length };
}

/** Reject a signal (and re-score the lead). */
export async function rejectSignal(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const signalId = formData.get("signal_id") as string;
  const reason = (formData.get("reason") as string) || "Rejected by user";
  const leadId = formData.get("lead_id") as string;

  if (!signalId || !leadId) return { error: "Missing signal_id or lead_id." };

  const { error } = await supabase
    .from("signals")
    .update({
      rejected_at: new Date().toISOString(),
      rejected_by: ctx.userId,
      rejection_reason: reason,
    })
    .eq("id", signalId);

  if (error) return { error: error.message };

  // Re-score the lead without the rejected signal
  await rescoreLead(leadId, ctx.orgId, ctx.userId);

  revalidatePath(`/leads/${leadId}`);
  return { ok: true };
}

/** Un-reject a signal (and re-score the lead). */
export async function unrejectSignal(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const signalId = formData.get("signal_id") as string;
  const leadId = formData.get("lead_id") as string;

  if (!signalId || !leadId) return { error: "Missing signal_id or lead_id." };

  const { error } = await supabase
    .from("signals")
    .update({
      rejected_at: null,
      rejected_by: null,
      rejection_reason: null,
    })
    .eq("id", signalId);

  if (error) return { error: error.message };

  await rescoreLead(leadId, ctx.orgId, ctx.userId);

  revalidatePath(`/leads/${leadId}`);
  return { ok: true };
}
