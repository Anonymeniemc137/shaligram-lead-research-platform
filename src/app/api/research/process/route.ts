import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/env";
import { runResearch } from "@/lib/research/engine";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/research/process
 *
 * Two modes:
 * 1. { lead_id } — creates a research run AND processes it (all-in-one)
 * 2. { run_id }  — processes an existing queued run
 *
 * Called directly by the browser. Runs in its OWN serverless invocation
 * with maxDuration=300, so the full research pipeline completes.
 */
export const maxDuration = 300; // 5 minutes — Vercel Pro limit

export async function POST(request: NextRequest) {
  // Authenticate via session cookie
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll() { /* read-only */ },
    },
  });

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  let body: { run_id?: string; lead_id?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const admin = createAdminClient();
  let runId = body.run_id;

  // Mode 1: create + process from a lead_id
  if (!runId && body.lead_id) {
    // Find the user's org membership
    const { data: membership } = await supabase
      .from("memberships")
      .select("org_id")
      .eq("user_id", user.id)
      .limit(1)
      .single();

    if (!membership) {
      return NextResponse.json({ error: "No org membership" }, { status: 403 });
    }

    // Verify lead belongs to this org
    const { data: lead } = await supabase
      .from("leads")
      .select("id, research_status")
      .eq("id", body.lead_id)
      .eq("org_id", membership.org_id)
      .single();

    if (!lead) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }

    if (lead.research_status === "queued" || lead.research_status === "researching") {
      return NextResponse.json({ error: "Lead is already being researched" }, { status: 409 });
    }

    // Create the research run
    const { data: run, error: insertErr } = await supabase
      .from("research_runs")
      .insert({
        org_id: membership.org_id,
        lead_id: body.lead_id,
        owner_id: user.id,
        status: "queued",
      })
      .select("id")
      .single();

    if (insertErr || !run) {
      return NextResponse.json({ error: insertErr?.message ?? "Could not create run" }, { status: 500 });
    }

    // Update lead status immediately
    await supabase
      .from("leads")
      .update({ research_status: "queued" })
      .eq("id", body.lead_id);

    runId = run.id;
  }

  if (!runId) {
    return NextResponse.json({ error: "Missing run_id or lead_id" }, { status: 400 });
  }

  // Verify access to the run
  const { data: runCheck } = await supabase
    .from("research_runs")
    .select("id")
    .eq("id", runId)
    .single();

  if (!runCheck) {
    return NextResponse.json({ error: "Run not found or access denied" }, { status: 404 });
  }

  // Process the research
  try {
    await runResearch(runId);
    return NextResponse.json({ ok: true, run_id: runId });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("Research failed for run", runId, ":", message);

    // Mark as failed
    try {
      const { data: failedRun } = await admin
        .from("research_runs")
        .select("lead_id, status")
        .eq("id", runId)
        .single();

      if (failedRun && (failedRun.status === "running" || failedRun.status === "queued")) {
        await admin.from("research_runs").update({
          status: "failed",
          error: message,
          finished_at: new Date().toISOString(),
        }).eq("id", runId);

        await admin.from("leads").update({
          research_status: "failed",
        }).eq("id", failedRun.lead_id);
      }
    } catch (cleanupErr) {
      console.error("Cleanup failed:", cleanupErr);
    }

    return NextResponse.json({ error: message, run_id: runId }, { status: 500 });
  }
}
