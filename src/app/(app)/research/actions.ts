"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { rescoreLead } from "@/lib/research/rescore";

/**
 * Kick off research by calling the dedicated API route.
 * The API route has maxDuration=300 so it doesn't get killed on Vercel.
 * We use a fire-and-forget fetch from the SERVER side, not `after()`,
 * because the API route runs as its own serverless invocation.
 */
async function triggerResearchApi(runId: string) {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL
    || process.env.VERCEL_URL && `https://${process.env.VERCEL_URL}`
    || "http://localhost:3000";

  // This fetch starts a NEW serverless invocation on Vercel
  // that has its own maxDuration. We don't await the result.
  fetch(`${baseUrl}/api/research/process`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-secret": process.env.SUPABASE_SECRET_KEY ?? "" },
    body: JSON.stringify({ run_id: runId }),
  }).catch((err) => console.error("Failed to trigger research API:", err));
}

/**
 * Start research for one or more leads.
 * Creates research_run records and triggers the research API.
 * Returns immediately — research runs in a separate serverless invocation.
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

  // Trigger research for each run in a separate serverless invocation
  for (const runId of created) {
    triggerResearchApi(runId);
  }

  revalidatePath("/leads");
  revalidatePath("/research");

  return { ok: true, started: created.length, skipped: leads.length - eligible.length };
}

/** Retry a failed research run. */
export async function retryResearch(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  await getSessionContext();
  const supabase = await createClient();
  const runId = formData.get("run_id") as string;
  if (!runId) return { error: "Missing run_id." };

  const { data: oldRun } = await supabase
    .from("research_runs")
    .select("id, lead_id, org_id, owner_id, attempt, status")
    .eq("id", runId)
    .single();

  if (!oldRun || oldRun.status !== "failed") {
    return { error: "Run not found or not in failed state." };
  }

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

  triggerResearchApi(newRun.id);

  revalidatePath("/research");
  revalidatePath("/leads");
  return { ok: true };
}

/**
 * Cancel a queued or failed research run.
 * Uses UPDATE (not DELETE) to avoid permission issues — marks as "cancelled".
 */
export async function cancelResearchRun(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await getSessionContext();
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

  // UPDATE instead of DELETE — avoids permission issues entirely
  const { error: upErr } = await admin
    .from("research_runs")
    .update({ status: "failed", error: "Cancelled by user.", finished_at: new Date().toISOString() })
    .eq("id", runId);

  if (upErr) {
    return { error: `Failed to cancel: ${upErr.message}` };
  }

  // Reset lead status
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

/** Clear ALL queued runs in the org. Uses UPDATE, not DELETE. */
export async function clearQueue(): Promise<{ ok?: boolean; error?: string; cleared?: number }> {
  const ctx = await getSessionContext();
  const admin = createAdminClient();

  const { data: queued } = await admin
    .from("research_runs")
    .select("id, lead_id")
    .eq("org_id", ctx.orgId)
    .eq("status", "queued");

  if (!queued?.length) return { ok: true, cleared: 0 };

  // Mark all queued as failed/cancelled
  const { error: upErr } = await admin
    .from("research_runs")
    .update({ status: "failed", error: "Cleared from queue.", finished_at: new Date().toISOString() })
    .eq("org_id", ctx.orgId)
    .eq("status", "queued");

  if (upErr) {
    return { error: `Failed to clear queue: ${upErr.message}` };
  }

  // Reset lead statuses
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
      status: "failed",
      error: "Timed out — cancelled by admin.",
      finished_at: new Date().toISOString(),
    }).eq("id", run.id);

    await admin.from("leads").update({ research_status: "failed" }).eq("id", run.lead_id);
  }

  revalidatePath("/research");
  revalidatePath("/leads");
  return { ok: true, cleared: stuck.length };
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

/** Update manual priority for a lead. */
export async function updateLeadPriority(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const leadId = formData.get("lead_id") as string;
  const priority = formData.get("priority") as string;
  const reason = (formData.get("reason") as string) || null;

  if (!leadId || !priority) return { error: "Missing lead_id or priority." };

  const { error } = await supabase
    .from("leads")
    .update({
      manual_priority: priority,
      priority_locked: true,
      priority_reason: reason,
    })
    .eq("id", leadId)
    .eq("org_id", ctx.orgId);

  if (error) return { error: error.message };

  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/leads");
  return { ok: true };
}

/** Record a conversion event. */
export async function recordConversion(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const leadId = formData.get("lead_id") as string;
  const eventType = formData.get("event_type") as string;
  const notes = (formData.get("notes") as string) || null;
  const campaignId = (formData.get("campaign_id") as string) || null;

  if (!leadId || !eventType) return { error: "Missing lead_id or event_type." };

  const { error } = await supabase.from("conversion_events").insert({
    org_id: ctx.orgId,
    lead_id: leadId,
    campaign_id: campaignId,
    event_type: eventType,
    notes,
    recorded_by: ctx.userId,
  });

  if (error) return { error: error.message };

  const statusMap: Record<string, string> = {
    reply_received: "interested",
    meeting_booked: "meeting_booked",
    client_converted: "converted",
  };
  const newStatus = statusMap[eventType];
  if (newStatus) {
    await supabase
      .from("leads")
      .update({ research_status: newStatus })
      .eq("id", leadId);
  }

  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/analytics");
  return { ok: true };
}
