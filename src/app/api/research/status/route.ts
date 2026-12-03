import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/env";

/**
 * GET /api/research/status?org_id=...
 * Returns the current state of all active and recent research runs.
 * Used by the client for live polling.
 */
export async function GET(request: NextRequest) {
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll() { /* read-only */ },
    },
  });

  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const orgId = request.nextUrl.searchParams.get("org_id");
  if (!orgId) {
    return NextResponse.json({ error: "Missing org_id" }, { status: 400 });
  }

  // Get runs from the last 24 hours or still active
  const { data: runs } = await supabase
    .from("research_runs")
    .select(`
      id, lead_id, status, attempt, error, model,
      input_tokens, output_tokens, web_searches, cost_usd,
      queued_at, started_at, finished_at,
      lead:leads(first_name, last_name, email, company_name)
    `)
    .eq("org_id", orgId)
    .or("status.in.(queued,running),finished_at.gte." + new Date(Date.now() - 86_400_000).toISOString())
    .order("queued_at", { ascending: false })
    .limit(100);

  return NextResponse.json({ runs: runs ?? [] });
}
