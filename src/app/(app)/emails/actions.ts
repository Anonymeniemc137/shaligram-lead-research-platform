"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { regenerateSingleEmail } from "@/lib/research/email-generation";
import { sendSingleEmail, createOrFindContact, listEmailAccounts } from "@/lib/apollo/client";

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

/** Send a single approved email immediately via Apollo. */
export async function sendEmailNow(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const admin = createAdminClient();
  const emailId = formData.get("email_id") as string;
  const leadId = formData.get("lead_id") as string;
  if (!emailId || !leadId) return { error: "Missing email_id or lead_id." };

  const { data: email } = await supabase
    .from("sequence_emails")
    .select("id, subject, body, status, sequence_id, org_id")
    .eq("id", emailId)
    .single();
  if (!email) return { error: "Email not found." };
  if (email.status !== "approved" && email.status !== "scheduled") {
    return { error: "Only approved or scheduled emails can be sent." };
  }

  const { data: lead } = await supabase
    .from("leads")
    .select("id, email, first_name, last_name, title, company_name, company_website, person_linkedin_url, apollo_contact_id, org_id")
    .eq("id", leadId)
    .single();
  if (!lead) return { error: "Lead not found." };

  // Per-BA account first, then org default
  const { data: membership } = await supabase
    .from("memberships")
    .select("apollo_email_account_id")
    .eq("user_id", ctx.userId)
    .eq("org_id", lead.org_id)
    .single();
  const { data: secrets } = await admin
    .from("org_secrets")
    .select("apollo_email_account_id")
    .eq("org_id", lead.org_id)
    .single();
  const emailAccountId = membership?.apollo_email_account_id || secrets?.apollo_email_account_id;
  if (!emailAccountId) return { error: "No Apollo email account configured. Go to Settings → Integrations." };

  try {
    // Look up the sender email address from Apollo
    const accounts = await listEmailAccounts(lead.org_id);
    const senderAccount = accounts.find((a) => a.id === emailAccountId);
    if (!senderAccount) return { error: `Apollo email account ${emailAccountId} not found. Check Settings → Integrations.` };
    if (!senderAccount.active) return { error: `Apollo mailbox ${senderAccount.email} is not active. Reconnect it in Apollo.` };

    // Ensure a fresh Apollo contact
    const contact = await createOrFindContact(lead.org_id, {
      email: lead.email,
      first_name: lead.first_name,
      last_name: lead.last_name,
      title: lead.title,
      company_name: lead.company_name,
      company_website: lead.company_website,
      person_linkedin_url: lead.person_linkedin_url,
    });
    const contactId = contact.apollo_contact_id;
    await admin.from("leads").update({ apollo_contact_id: contactId }).eq("id", leadId);

    const result = await sendSingleEmail(lead.org_id, contactId, emailAccountId, senderAccount.email, email.subject, email.body);

    await admin.from("sequence_emails").update({ status: "sent", scheduled_at: new Date().toISOString() }).eq("id", emailId);
    await admin.from("leads").update({ research_status: "sending" }).eq("id", leadId);
    await admin.from("engagement_events").insert({
      org_id: lead.org_id, lead_id: leadId, event_type: "sent", apollo_message_id: result.emailer_message_id,
    });

    revalidatePath(`/leads/${leadId}`);
    revalidatePath("/sequences");
    revalidatePath("/analytics");
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to send via Apollo." };
  }
}
