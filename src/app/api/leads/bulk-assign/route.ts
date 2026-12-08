import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/env";

/** POST /api/leads/bulk-assign — assign selected leads to a campaign. */
export async function POST(request: NextRequest) {
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll() { /* read-only */ },
    },
  });

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const body = await request.json().catch(() => null);
  if (!body?.lead_ids?.length || !body?.campaign_id) {
    return NextResponse.json({ error: "Missing lead_ids or campaign_id" }, { status: 400 });
  }

  const { error, count } = await supabase
    .from("leads")
    .update({ campaign_id: body.campaign_id })
    .in("id", body.lead_ids);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json({ ok: true, count });
}
