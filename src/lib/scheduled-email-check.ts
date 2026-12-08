import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { pushSequenceToApollo } from "@/lib/apollo/push-to-apollo";

/**
 * Lightweight check for overdue scheduled emails.
 * Call from server pages (dashboard, sequences, lead detail).
 * Runs in the background — doesn't block page rendering.
 */
export function processOverdueEmailsInBackground() {
  // Fire-and-forget — we don't await this in page components
  processOverdueEmails().catch((err) => {
    console.error("[scheduled-check] Background processing error:", err);
  });
}

async function processOverdueEmails() {
  const admin = createAdminClient();
  const now = new Date().toISOString();

  const { data: dueEmails } = await admin
    .from("sequence_emails")
    .select("id, sequence_id")
    .eq("status", "scheduled")
    .lte("scheduled_at", now)
    .limit(50);

  if (!dueEmails?.length) return;

  // Group by sequence — push each once
  const sequenceIds = [...new Set(dueEmails.map((e) => e.sequence_id))];

  for (const seqId of sequenceIds) {
    try {
      await pushSequenceToApollo(seqId);
      // Mark as sending
      await admin
        .from("sequence_emails")
        .update({ status: "sending" })
        .eq("sequence_id", seqId)
        .eq("status", "scheduled")
        .lte("scheduled_at", now);
      console.log(`[scheduled-check] Pushed sequence ${seqId} to Apollo`);
    } catch (err) {
      console.error(`[scheduled-check] Failed for sequence ${seqId}:`, err instanceof Error ? err.message : err);
    }
  }
}
