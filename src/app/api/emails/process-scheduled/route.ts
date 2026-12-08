import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { pushSequenceToApollo } from "@/lib/apollo/push-to-apollo";

export const maxDuration = 120;

/**
 * GET/POST /api/emails/process-scheduled
 * Finds all scheduled emails whose scheduled_at has passed and pushes their
 * sequences to Apollo.
 *
 * Called by:
 * - Vercel Cron (GET with CRON_SECRET header)
 * - Manual trigger (POST with Authorization: Bearer <SUPABASE_SECRET_KEY>)
 */
async function processScheduled() {
  const admin = createAdminClient();
  const now = new Date().toISOString();

  // Find scheduled emails whose time has passed
  const { data: dueEmails, error } = await admin
    .from("sequence_emails")
    .select("id, sequence_id")
    .eq("status", "scheduled")
    .lte("scheduled_at", now);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (!dueEmails?.length) {
    return NextResponse.json({ ok: true, processed: 0, message: "No scheduled emails due." });
  }

  // Group by sequence_id — push each sequence once
  const sequenceIds = [...new Set(dueEmails.map((e) => e.sequence_id))];
  const results: { sequence_id: string; ok: boolean; error?: string }[] = [];

  for (const seqId of sequenceIds) {
    try {
      await pushSequenceToApollo(seqId);
      results.push({ sequence_id: seqId, ok: true });

      // Mark the scheduled emails in this sequence as "sending"
      await admin
        .from("sequence_emails")
        .update({ status: "sending" })
        .eq("sequence_id", seqId)
        .eq("status", "scheduled")
        .lte("scheduled_at", now);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[process-scheduled] Failed for sequence ${seqId}:`, msg);
      results.push({ sequence_id: seqId, ok: false, error: msg });
    }
  }

  return NextResponse.json({
    ok: true,
    processed: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    results,
  });
}

/** Vercel Cron calls GET. Authenticated via CRON_SECRET. */
export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");
  // Vercel Cron sends: Authorization: Bearer <CRON_SECRET>
  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return processScheduled();
}

/** Manual trigger via POST with SUPABASE_SECRET_KEY. */
export async function POST(request: NextRequest) {
  const authHeader = request.headers.get("authorization");
  const expectedKey = process.env.SUPABASE_SECRET_KEY;
  if (!expectedKey || authHeader !== `Bearer ${expectedKey}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  return processScheduled();
}
