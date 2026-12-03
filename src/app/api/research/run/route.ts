import { NextResponse, type NextRequest } from "next/server";
import { runResearch } from "@/lib/research/engine";

/**
 * POST /api/research/run
 * Triggered by the startResearch server action. Runs the research pipeline
 * for a single lead. The action creates the research_run record first, then
 * calls this route with the run ID.
 *
 * In production this would be an Inngest function; for now we use a simple
 * fire-and-forget approach. The route returns immediately and the research
 * runs asynchronously via waitUntil (or as a promise).
 */
export async function POST(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const expectedKey = process.env.SUPABASE_SECRET_KEY;
  if (!expectedKey || authHeader !== `Bearer ${expectedKey}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json() as { run_id: string };
  if (!body.run_id) {
    return NextResponse.json({ error: "Missing run_id" }, { status: 400 });
  }

  // Fire and forget — the research runs in the background
  // On Vercel, this keeps running after the response is sent
  runResearch(body.run_id).catch((err) => {
    console.error("Research failed for run", body.run_id, err);
  });

  return NextResponse.json({ ok: true, run_id: body.run_id });
}
