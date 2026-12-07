import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/env";
import { runResearch } from "@/lib/research/engine";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/research/process
 *
 * Processes a single research run. Called by the BROWSER after the
 * startResearch server action returns a run ID. This runs in its OWN
 * serverless invocation with a 300-second timeout, so the full pipeline
 * (Claude API + web search + case study matching + email generation)
 * completes even if it takes 2+ minutes.
 *
 * Auth: session cookie (same user who started the research).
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

  let body: { run_id?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const runId = body.run_id;
  if (!runId || typeof runId !== "string") {
    return NextResponse.json({ error: "Missing run_id" }, { status: 400 });
  }

  // Verify this user has access to the run (owns it or is in the same org)
  const { data: run } = await supabase
    .from("research_runs")
    .select("id, org_id")
    .eq("id", runId)
    .single();

  if (!run) {
    return NextResponse.json({ error: "Run not found or access denied" }, { status: 404 });
  }

  try {
    await runResearch(runId);
    return NextResponse.json({ ok: true, run_id: runId });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("Research process failed for run", runId, message);

    // Ensure the run is marked as failed
    try {
      const admin = createAdminClient();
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
      console.error("Failed to mark run as failed:", cleanupErr);
    }

    return NextResponse.json({ error: message, run_id: runId }, { status: 500 });
  }
}
