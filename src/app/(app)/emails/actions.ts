"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { regenerateSingleEmail } from "@/lib/research/email-generation";

/** Approve a single email. */
export async function approveEmail(formData: FormData): Promise<void> {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const emailId = formData.get("email_id") as string;
  const leadId = formData.get("lead_id") as string;
  if (!emailId) return;

  await supabase
    .from("sequence_emails")
    .update({
      status: "approved",
      approved_at: new Date().toISOString(),
      approved_by: ctx.userId,
    })
    .eq("id", emailId);

  if (leadId) revalidatePath(`/leads/${leadId}`);
  revalidatePath("/emails");
}

/** Reject / revoke approval on a single email. */
export async function rejectEmail(formData: FormData): Promise<void> {
  await getSessionContext(); // auth guard
  const supabase = await createClient();
  const emailId = formData.get("email_id") as string;
  const leadId = formData.get("lead_id") as string;
  if (!emailId) return;

  await supabase
    .from("sequence_emails")
    .update({
      status: "draft",
      approved_at: null,
      approved_by: null,
    })
    .eq("id", emailId);

  if (leadId) revalidatePath(`/leads/${leadId}`);
  revalidatePath("/emails");
}

/** Update email subject and body (triggers version history via DB trigger). */
export async function updateEmailContent(formData: FormData): Promise<void> {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const emailId = formData.get("email_id") as string;
  const subject = formData.get("subject") as string;
  const body = formData.get("body") as string;
  const leadId = formData.get("lead_id") as string;
  if (!emailId || !subject || !body) return;

  await supabase
    .from("sequence_emails")
    .update({
      subject,
      body,
      last_edited_by: ctx.userId,
      last_edited_at: new Date().toISOString(),
    })
    .eq("id", emailId);

  if (leadId) revalidatePath(`/leads/${leadId}`);
  revalidatePath("/emails");
}

/** Regenerate an email via Claude with optional feedback. */
export async function regenerateEmail(formData: FormData): Promise<void> {
  const ctx = await getSessionContext();
  const emailId = formData.get("email_id") as string;
  const feedback = formData.get("feedback") as string | null;
  const leadId = formData.get("lead_id") as string;
  if (!emailId) return;

  await regenerateSingleEmail(emailId, feedback, ctx.orgId, ctx.userId);

  if (leadId) revalidatePath(`/leads/${leadId}`);
  revalidatePath("/emails");
}

/** Approve all emails in a sequence. */
export async function approveSequence(formData: FormData): Promise<void> {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const sequenceId = formData.get("sequence_id") as string;
  const leadId = formData.get("lead_id") as string;
  if (!sequenceId) return;

  const now = new Date().toISOString();
  await supabase
    .from("sequence_emails")
    .update({
      status: "approved",
      approved_at: now,
      approved_by: ctx.userId,
    })
    .eq("sequence_id", sequenceId)
    .eq("status", "draft");

  if (leadId) revalidatePath(`/leads/${leadId}`);
  revalidatePath("/emails");
  revalidatePath("/sequences");
}

/** Select version A or B for email 1. */
export async function selectVersion(formData: FormData): Promise<void> {
  await getSessionContext();
  const supabase = await createClient();
  const sequenceId = formData.get("sequence_id") as string;
  const variant = formData.get("variant") as string;
  const leadId = formData.get("lead_id") as string;
  if (!sequenceId || !variant) return;

  await supabase
    .from("sequences")
    .update({ chosen_initial_variant: variant })
    .eq("id", sequenceId);

  if (leadId) revalidatePath(`/leads/${leadId}`);
  revalidatePath("/sequences");
}

/** Schedule an approved email for sending. */
export async function scheduleEmail(formData: FormData): Promise<void> {
  await getSessionContext();
  const supabase = await createClient();
  const emailId = formData.get("email_id") as string;
  const scheduledAt = formData.get("scheduled_at") as string;
  const leadId = formData.get("lead_id") as string;
  if (!emailId || !scheduledAt) return;

  // Only approved emails can be scheduled (the DB constraint enforces this too)
  await supabase
    .from("sequence_emails")
    .update({
      status: "scheduled",
      scheduled_at: scheduledAt,
    })
    .eq("id", emailId)
    .eq("status", "approved");

  if (leadId) revalidatePath(`/leads/${leadId}`);
  revalidatePath("/sequences");
}
