"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rescoreLead } from "@/lib/research/rescore";

/**
 * Start research for one or more leads.
 * Creates research_run records and returns their IDs.
 * The CLIENT is responsible for calling /api/research/process for each run ID.
 * This avoids the Vercel serverless function lifecycle problem:
 * - fire-and-forget fetch() gets killed when the server action returns
 * - after() / waitUntil still shares the same function timeout
 * - a browser fetch() to the API route runs in its OWN serverless invocation
 */
export async function startResearch(formData: FormData): Promise<{ ok?: boolean; started?: number; skipped?: number; runIds?: string[]; error?: string }> {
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

  const eligible = leads.filter(
    (l) => l.research_status !== "queued" && l.research_status !== "researching",
  );

  if (!eligible.length) return { error: "All selected leads are already being researched." };

  const created: string[] = [];

  for (const lead of eligible) {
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

    if (error || !run) continue;

    await supabase
      .from("leads")
      .update({ research_status: "queued" })
      .eq("id", lead.id);

    created.push(run.id);
  }

  revalidatePath("/leads");
  revalidatePath("/research");

  return { ok: true, started: created.length, skipped: leads.length - eligible.length, runIds: created };
}

/** Retry a failed research run. Returns the lead_id for client-side re-triggering. */
export async function retryResearch(formData: FormData): Promise<{ ok?: boolean; leadId?: string; error?: string }> {
  await getSessionContext();
  const supabase = await createClient();
  const admin = createAdminClient();
  const runId = formData.get("run_id") as string;
  if (!runId) return { error: "Missing run_id." };

  const { data: oldRun } = await supabase
    .from("research_runs")
    .select("id, lead_id, org_id, status")
    .eq("id", runId)
    .single();

  if (!oldRun || oldRun.status !== "failed") {
    return { error: "Run not found or not in failed state." };
  }

  // Cancel any existing queued/running runs for this lead first
  // (the unique index only allows one active run per lead)
  await admin
    .from("research_runs")
    .update({ status: "failed", error: "Superseded by retry.", finished_at: new Date().toISOString() })
    .eq("lead_id", oldRun.lead_id)
    .in("status", ["queued", "running"]);

  revalidatePath("/research");
  revalidatePath("/leads");

  // Return the lead_id — the client will call the API route to create + process the new run
  return { ok: true, leadId: oldRun.lead_id };
}

/** Cancel a queued or failed research run. Uses UPDATE, not DELETE. */
export async function cancelResearchRun(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  await getSessionContext();
  const admin = createAdminClient();
  const runId = formData.get("run_id") as string;
  if (!runId) return { error: "Missing run_id." };

  const { data: run } = await admin
    .from("research_runs")
    .select("id, lead_id, status")
    .eq("id", runId)
    .single();

  if (!run) return { error: "Run not found." };
  if (run.status === "running") return { error: "Cannot cancel a running job." };

  const { error: upErr } = await admin
    .from("research_runs")
    .update({ status: "failed", error: "Cancelled by user.", finished_at: new Date().toISOString() })
    .eq("id", runId);

  if (upErr) return { error: `Failed to cancel: ${upErr.message}` };

  const { count } = await admin
    .from("research_runs")
    .select("id", { count: "exact", head: true })
    .eq("lead_id", run.lead_id)
    .in("status", ["queued", "running", "completed"]);

  if (!count) {
    await admin.from("leads").update({ research_status: "new" }).eq("id", run.lead_id);
  }

  revalidatePath("/research");
  revalidatePath("/leads");
  return { ok: true };
}

/** Clear ALL queued runs in the org. */
export async function clearQueue(): Promise<{ ok?: boolean; error?: string; cleared?: number }> {
  const ctx = await getSessionContext();
  const admin = createAdminClient();

  const { data: queued } = await admin
    .from("research_runs")
    .select("id, lead_id")
    .eq("org_id", ctx.orgId)
    .eq("status", "queued");

  if (!queued?.length) return { ok: true, cleared: 0 };

  await admin
    .from("research_runs")
    .update({ status: "failed", error: "Cleared from queue.", finished_at: new Date().toISOString() })
    .eq("org_id", ctx.orgId)
    .eq("status", "queued");

  for (const leadId of [...new Set(queued.map((r) => r.lead_id))]) {
    const { count } = await admin
      .from("research_runs")
      .select("id", { count: "exact", head: true })
      .eq("lead_id", leadId)
      .eq("status", "completed");

    await admin.from("leads")
      .update({ research_status: count ? "research_completed" : "new" })
      .eq("id", leadId);
  }

  revalidatePath("/research");
  revalidatePath("/leads");
  return { ok: true, cleared: queued.length };
}

/** Cancel stuck running jobs (>10 min). */
export async function cancelStuckRuns(): Promise<{ ok?: boolean; error?: string; cleared?: number }> {
  const ctx = await getSessionContext();
  const admin = createAdminClient();
  const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000).toISOString();

  const { data: stuck } = await admin
    .from("research_runs")
    .select("id, lead_id")
    .eq("org_id", ctx.orgId)
    .eq("status", "running")
    .lt("started_at", tenMinAgo);

  if (!stuck?.length) return { ok: true, cleared: 0 };

  for (const run of stuck) {
    await admin.from("research_runs").update({
      status: "failed", error: "Timed out — cancelled by admin.", finished_at: new Date().toISOString(),
    }).eq("id", run.id);
    await admin.from("leads").update({ research_status: "failed" }).eq("id", run.lead_id);
  }

  revalidatePath("/research");
  revalidatePath("/leads");
  return { ok: true, cleared: stuck.length };
}

export async function rejectSignal(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const signalId = formData.get("signal_id") as string;
  const reason = (formData.get("reason") as string) || "Rejected by user";
  const leadId = formData.get("lead_id") as string;
  if (!signalId || !leadId) return { error: "Missing signal_id or lead_id." };

  const { error } = await supabase.from("signals").update({
    rejected_at: new Date().toISOString(), rejected_by: ctx.userId, rejection_reason: reason,
  }).eq("id", signalId);
  if (error) return { error: error.message };

  await rescoreLead(leadId, ctx.orgId, ctx.userId);
  revalidatePath(`/leads/${leadId}`);
  return { ok: true };
}

export async function unrejectSignal(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const signalId = formData.get("signal_id") as string;
  const leadId = formData.get("lead_id") as string;
  if (!signalId || !leadId) return { error: "Missing signal_id or lead_id." };

  const { error } = await supabase.from("signals").update({
    rejected_at: null, rejected_by: null, rejection_reason: null,
  }).eq("id", signalId);
  if (error) return { error: error.message };

  await rescoreLead(leadId, ctx.orgId, ctx.userId);
  revalidatePath(`/leads/${leadId}`);
  return { ok: true };
}

export async function updateLeadPriority(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const leadId = formData.get("lead_id") as string;
  const priority = formData.get("priority") as string;
  const reason = (formData.get("reason") as string) || null;
  if (!leadId || !priority) return { error: "Missing lead_id or priority." };

  const { error } = await supabase.from("leads").update({
    manual_priority: priority, priority_locked: true, priority_reason: reason,
  }).eq("id", leadId).eq("org_id", ctx.orgId);
  if (error) return { error: error.message };

  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/leads");
  return { ok: true };
}

export async function recordConversion(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const leadId = formData.get("lead_id") as string;
  const eventType = formData.get("event_type") as string;
  const notes = (formData.get("notes") as string) || null;
  const campaignId = (formData.get("campaign_id") as string) || null;
  if (!leadId || !eventType) return { error: "Missing lead_id or event_type." };

  const { error } = await supabase.from("conversion_events").insert({
    org_id: ctx.orgId, lead_id: leadId, campaign_id: campaignId, event_type: eventType, notes, recorded_by: ctx.userId,
  });
  if (error) return { error: error.message };

  // Update lead status — use research_status text column
  // These enum values must exist in lead_status enum (added in migration 20261207000001)
  const statusMap: Record<string, string> = {
    reply_received: "interested",
    meeting_booked: "meeting_booked",
    call_scheduled: "interested", // call scheduled = still interested stage
    client_converted: "converted",
  };
  const newStatus = statusMap[eventType];
  if (newStatus) {
    const { error: statusErr } = await supabase.from("leads").update({ research_status: newStatus }).eq("id", leadId);
    if (statusErr) console.error("[recordConversion] Status update failed:", statusErr.message);
  }

  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/leads");
  revalidatePath("/analytics");
  return { ok: true };
}
