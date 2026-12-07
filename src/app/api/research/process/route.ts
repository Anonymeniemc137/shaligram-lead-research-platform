import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/env";
import { runResearch } from "@/lib/research/engine";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/research/process
 *
 * All-in-one: creates a research run for a lead AND processes it.
 * Called directly by the browser — no server actions involved.
 *
 * Before creating a new run, it cancels any stuck queued/running runs
 * for the same lead (prevents the unique index from blocking).
 */
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  console.log("[research/process] Request received");

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll() { /* read-only */ },
    },
  });

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    console.log("[research/process] Auth failed — no user");
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }
  console.log("[research/process] Authenticated as", user.id);

  let body: { lead_id?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const leadId = body.lead_id;
  if (!leadId) {
    return NextResponse.json({ error: "Missing lead_id" }, { status: 400 });
  }
  console.log("[research/process] Processing lead_id:", leadId);

  const admin = createAdminClient();

  // Find the user's org
  const { data: membership } = await supabase
    .from("memberships")
    .select("org_id")
    .eq("user_id", user.id)
    .limit(1)
    .single();

  if (!membership) {
    console.log("[research/process] No org membership for user", user.id);
    return NextResponse.json({ error: "No org membership" }, { status: 403 });
  }
  console.log("[research/process] Org:", membership.org_id);

  // Verify lead exists and belongs to this org
  const { data: lead, error: leadErr } = await supabase
    .from("leads")
    .select("id, research_status")
    .eq("id", leadId)
    .eq("org_id", membership.org_id)
    .single();

  if (!lead) {
    console.log("[research/process] Lead not found:", leadId, leadErr?.message);
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }
  console.log("[research/process] Lead found, current status:", lead.research_status);

  // Cancel any existing queued/running runs for this lead.
  // The unique index (research_runs_one_active) only allows one active run per lead.
  // Use the authenticated client for UPDATE (service_role lacks table perms on this project).
  const { data: existingRuns } = await supabase
    .from("research_runs")
    .select("id, status")
    .eq("lead_id", leadId)
    .in("status", ["queued", "running"]);

  if (existingRuns?.length) {
    console.log("[research/process] Cancelling", existingRuns.length, "stuck runs for lead", leadId);
    for (const existing of existingRuns) {
      await supabase.from("research_runs").update({
        status: "failed",
        error: "Superseded by new research request.",
        finished_at: new Date().toISOString(),
      }).eq("id", existing.id);
    }
  }

  // Create a fresh research run using the AUTHENTICATED client
  // (service_role doesn't have INSERT on research_runs in this Supabase project)
  const { data: run, error: insertErr } = await supabase
    .from("research_runs")
    .insert({
      org_id: membership.org_id,
      lead_id: leadId,
      owner_id: user.id,
      status: "queued",
    })
    .select("id")
    .single();

  if (insertErr || !run) {
    console.error("[research/process] Failed to create run:", insertErr?.message);
    return NextResponse.json({ error: insertErr?.message ?? "Could not create run" }, { status: 500 });
  }
  console.log("[research/process] Created run:", run.id);

  // Update lead status
  await supabase
    .from("leads")
    .update({ research_status: "queued" })
    .eq("id", leadId);

  // Process the research
  try {
    console.log("[research/process] Starting runResearch for run:", run.id);
    await runResearch(run.id);
    console.log("[research/process] Research completed for run:", run.id);
    return NextResponse.json({ ok: true, run_id: run.id });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[research/process] Research FAILED for run", run.id, ":", message);

    // Mark as failed
    try {
      await admin.from("research_runs").update({
        status: "failed",
        error: message,
        finished_at: new Date().toISOString(),
      }).eq("id", run.id);

      await admin.from("leads").update({
        research_status: "failed",
      }).eq("id", leadId);
    } catch (cleanupErr) {
      console.error("[research/process] Cleanup also failed:", cleanupErr);
    }

    return NextResponse.json({ error: message, run_id: run.id }, { status: 500 });
  }
}
