import { NextResponse, type NextRequest } from "next/server";
import { runResearch } from "@/lib/research/engine";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * POST /api/research/process
 * Processes a single research run. This runs in its own serverless
 * invocation with a 300-second timeout, so long-running research
 * (Claude API + web search + case study matching + email generation)
 * won't get killed.
 *
 * Authenticated via a shared secret header (x-api-secret) since this
 * is an internal server-to-server call, not a user-facing endpoint.
 */
export const maxDuration = 300; // 5 minutes — Vercel Pro limit

export async function POST(request: NextRequest) {
  // Verify the request comes from our own server action
  const secret = request.headers.get("x-api-secret");
  if (!secret || secret !== process.env.SUPABASE_SECRET_KEY) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const runId = body.run_id;

  if (!runId || typeof runId !== "string") {
    return NextResponse.json({ error: "Missing run_id" }, { status: 400 });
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
      const { data: run } = await admin
        .from("research_runs")
        .select("lead_id, status")
        .eq("id", runId)
        .single();

      // Only update if still running/queued (not already completed)
      if (run && (run.status === "running" || run.status === "queued")) {
        await admin.from("research_runs").update({
          status: "failed",
          error: message,
          finished_at: new Date().toISOString(),
        }).eq("id", runId);

        await admin.from("leads").update({
          research_status: "failed",
        }).eq("id", run.lead_id);
      }
    } catch (cleanupErr) {
      console.error("Failed to mark run as failed:", cleanupErr);
    }

    return NextResponse.json({ error: message, run_id: runId }, { status: 500 });
  }
}
