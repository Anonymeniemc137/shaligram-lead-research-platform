import { NextResponse, type NextRequest } from "next/server";
import { syncOrgEngagement } from "@/lib/apollo/sync-engagement";

/** POST /api/apollo/sync — Poll Apollo for engagement events. */
export async function POST(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const expectedKey = process.env.SUPABASE_SECRET_KEY;
  if (!expectedKey || authHeader !== `Bearer ${expectedKey}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json()) as { org_id: string };
  if (!body.org_id) {
    return NextResponse.json({ error: "Missing org_id" }, { status: 400 });
  }

  syncOrgEngagement(body.org_id).catch((err) => {
    console.error("Engagement sync failed:", body.org_id, err);
  });

  return NextResponse.json({ ok: true, org_id: body.org_id });
}
