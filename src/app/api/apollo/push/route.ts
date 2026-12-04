import { NextResponse, type NextRequest } from "next/server";
import { pushSequenceToApollo } from "@/lib/apollo/push-to-apollo";

/** POST /api/apollo/push — Push an approved sequence to Apollo. */
export async function POST(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const expectedKey = process.env.SUPABASE_SECRET_KEY;
  if (!expectedKey || authHeader !== `Bearer ${expectedKey}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json()) as { sequence_id: string };
  if (!body.sequence_id) {
    return NextResponse.json({ error: "Missing sequence_id" }, { status: 400 });
  }

  pushSequenceToApollo(body.sequence_id).catch((err) => {
    console.error("Push to Apollo failed:", body.sequence_id, err);
  });

  return NextResponse.json({ ok: true, sequence_id: body.sequence_id });
}
