"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** Schedule an approved email for sending at a specific date/time. */
export async function scheduleEmail(formData: FormData): Promise<void> {
  await getSessionContext();
  const supabase = await createClient();

  const emailId = formData.get("email_id") as string;
  const scheduledAt = formData.get("scheduled_at") as string;
  const leadId = formData.get("lead_id") as string;

  if (!emailId || !scheduledAt) return;

  // Verify the email is approved
  const { data: email } = await supabase
    .from("sequence_emails")
    .select("id, status, approved_at")
    .eq("id", emailId)
    .single();

  if (!email || !email.approved_at) return; // Can only schedule approved emails

  const { error } = await supabase
    .from("sequence_emails")
    .update({ scheduled_at: scheduledAt, status: "scheduled" })
    .eq("id", emailId);

  if (error) {
    console.error("Failed to schedule email:", error.message);
  }

  if (leadId) revalidatePath(`/leads/${leadId}`);
  revalidatePath("/emails");
}

/** Pause all scheduled emails in a sequence. */
export async function pauseSequence(formData: FormData): Promise<void> {
  await getSessionContext();
  const supabase = await createClient();

  const sequenceId = formData.get("sequence_id") as string;
  const leadId = formData.get("lead_id") as string;
  if (!sequenceId) return;

  // Pause the sequence
  await supabase.from("sequences").update({ status: "paused" }).eq("id", sequenceId);

  // Pause all scheduled emails
  await supabase
    .from("sequence_emails")
    .update({ status: "cancelled" })
    .eq("sequence_id", sequenceId)
    .eq("status", "scheduled");

  if (leadId) revalidatePath(`/leads/${leadId}`);
  revalidatePath("/sequences");
}

/** Resume a paused sequence. */
export async function resumeSequence(formData: FormData): Promise<void> {
  await getSessionContext();
  const supabase = await createClient();

  const sequenceId = formData.get("sequence_id") as string;
  const leadId = formData.get("lead_id") as string;
  if (!sequenceId) return;

  await supabase.from("sequences").update({ status: "active" }).eq("id", sequenceId);

  if (leadId) revalidatePath(`/leads/${leadId}`);
  revalidatePath("/sequences");
}

/** Cancel an entire sequence. */
export async function cancelSequence(formData: FormData): Promise<void> {
  await getSessionContext();
  const supabase = await createClient();

  const sequenceId = formData.get("sequence_id") as string;
  const leadId = formData.get("lead_id") as string;
  if (!sequenceId) return;

  await supabase.from("sequences").update({ status: "stopped", stop_reason: "Cancelled by user" }).eq("id", sequenceId);

  // Cancel all unsent emails
  await supabase
    .from("sequence_emails")
    .update({ status: "cancelled" })
    .eq("sequence_id", sequenceId)
    .in("status", ["draft", "approved", "scheduled"]);

  if (leadId) revalidatePath(`/leads/${leadId}`);
  revalidatePath("/sequences");
}

/** Mark a lead as replied — stop the remaining sequence. */
export async function markReplied(formData: FormData): Promise<void> {
  const ctx = await getSessionContext();
  const supabase = await createClient();

  const sequenceId = formData.get("sequence_id") as string;
  const leadId = formData.get("lead_id") as string;
  if (!sequenceId) return;

  await supabase.from("sequences").update({ status: "stopped", stop_reason: "Prospect replied" }).eq("id", sequenceId);

  await supabase
    .from("sequence_emails")
    .update({ status: "cancelled" })
    .eq("sequence_id", sequenceId)
    .in("status", ["draft", "approved", "scheduled"]);

  // Log the reply event
  const { data: seq } = await supabase.from("sequences").select("org_id").eq("id", sequenceId).single();
  if (seq) {
    await supabase.from("send_events").insert({
      org_id: seq.org_id,
      owner_id: ctx.userId,
      event: "replied",
      detail: { sequence_id: sequenceId },
    });
  }

  if (leadId) revalidatePath(`/leads/${leadId}`);
}

/** Mark a lead as bounced — stop the remaining sequence. */
export async function markBounced(formData: FormData): Promise<void> {
  const ctx = await getSessionContext();
  const supabase = await createClient();

  const sequenceId = formData.get("sequence_id") as string;
  const leadId = formData.get("lead_id") as string;
  if (!sequenceId) return;

  await supabase.from("sequences").update({ status: "stopped", stop_reason: "Email bounced" }).eq("id", sequenceId);

  await supabase
    .from("sequence_emails")
    .update({ status: "cancelled" })
    .eq("sequence_id", sequenceId)
    .in("status", ["draft", "approved", "scheduled"]);

  const { data: seq } = await supabase.from("sequences").select("org_id").eq("id", sequenceId).single();
  if (seq) {
    await supabase.from("send_events").insert({
      org_id: seq.org_id,
      owner_id: ctx.userId,
      event: "bounced",
      detail: { sequence_id: sequenceId },
    });
  }

  if (leadId) revalidatePath(`/leads/${leadId}`);
}

/** Mark a lead as unsubscribed — stop the sequence and add to suppression list. */
export async function markUnsubscribed(formData: FormData): Promise<void> {
  const ctx = await getSessionContext();
  const supabase = await createClient();

  const sequenceId = formData.get("sequence_id") as string;
  const leadId = formData.get("lead_id") as string;
  if (!sequenceId) return;

  await supabase.from("sequences").update({ status: "stopped", stop_reason: "Prospect unsubscribed" }).eq("id", sequenceId);

  await supabase
    .from("sequence_emails")
    .update({ status: "cancelled" })
    .eq("sequence_id", sequenceId)
    .in("status", ["draft", "approved", "scheduled"]);

  // Add to suppression list
  if (leadId) {
    const { data: lead } = await supabase.from("leads").select("email, org_id").eq("id", leadId).single();
    if (lead) {
      await supabase.rpc("email_hash", { p_email: lead.email }).then(async ({ data: hash }) => {
        if (hash) {
          await supabase.from("suppression_list").upsert(
            { org_id: lead.org_id, email_hash: hash, reason: "unsubscribed", created_by: ctx.userId },
            { onConflict: "org_id,email_hash", ignoreDuplicates: true },
          );
        }
      });

      await supabase.from("send_events").insert({
        org_id: lead.org_id,
        owner_id: ctx.userId,
        event: "unsubscribed",
        detail: { sequence_id: sequenceId, lead_id: leadId },
      });
    }
  }

  if (leadId) revalidatePath(`/leads/${leadId}`);
}
