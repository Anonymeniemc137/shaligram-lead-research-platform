"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { regenerateSingleEmail, generateEmailSequence } from "@/lib/research/email-generation";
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

/** Regenerate ALL emails for a lead — deletes existing sequence and creates a new one using campaign/admin prompt. */
export async function regenerateAllEmails(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await getSessionContext();
  const admin = createAdminClient();
  const leadId = formData.get("lead_id") as string;
  if (!leadId) return { error: "Missing lead_id." };

  // Find existing sequence and delete it
  const { data: existingSeqs } = await admin
    .from("sequences")
    .select("id")
    .eq("lead_id", leadId)
    .eq("org_id", ctx.orgId);

  for (const seq of existingSeqs ?? []) {
    await admin.from("sequence_emails").delete().eq("sequence_id", seq.id);
    await admin.from("sequences").delete().eq("id", seq.id);
  }

  // Find the latest completed research run
  const { data: runs } = await admin
    .from("research_runs")
    .select("id, org_id, owner_id")
    .eq("lead_id", leadId)
    .eq("status", "completed")
    .order("queued_at", { ascending: false })
    .limit(1);

  const run = runs?.[0];
  if (!run) return { error: "No completed research run. Run research first." };

  // Load sender profile
  const { data: baAccounts } = await admin
    .from("ba_apollo_accounts")
    .select("sending_name")
    .eq("user_id", ctx.userId)
    .eq("org_id", ctx.orgId)
    .eq("is_active", true)
    .limit(1);

  const senderName = baAccounts?.[0]?.sending_name ?? ctx.fullName ?? ctx.email?.split("@")[0] ?? undefined;

  try {
    const seqId = await generateEmailSequence({
      runId: run.id,
      orgId: ctx.orgId,
      leadId,
      ownerId: run.owner_id,
      senderName,
    });

    if (seqId) {
      await admin.from("leads").update({ research_status: "drafted" }).eq("id", leadId);
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Email regeneration failed." };
  }

  revalidatePath(`/leads/${leadId}`);
  revalidatePath("/emails");
  return { ok: true };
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
    .select("id, step, subject, body, status, sequence_id, org_id")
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

  // Pick the right Apollo account:
  // - Follow-ups (step > 1): MUST use the same account that sent step 1
  // - First email (step 1): pick from BA's multi-accounts (least used that day, under daily limit)
  // - Fallback: legacy single-account from memberships or org_secrets

  let emailAccountId: string | null = null;
  let senderEmail = "";
  let senderName = "";

  // Check if sequence already has a sender locked in (for follow-ups)
  const { data: seq } = await admin
    .from("sequences")
    .select("apollo_sender_account_id")
    .eq("id", email.sequence_id)
    .single();

  if (seq?.apollo_sender_account_id && email.step > 1) {
    // Follow-up: use the same account that sent step 1
    emailAccountId = seq.apollo_sender_account_id;
    const { data: acct } = await admin
      .from("ba_apollo_accounts")
      .select("sending_name")
      .eq("apollo_email_account_id", emailAccountId)
      .eq("user_id", ctx.userId)
      .limit(1);
    senderName = acct?.[0]?.sending_name ?? "";
  }

  if (!emailAccountId) {
    // First email or no lock: pick from BA's multi-accounts (least-used under daily limit)
    const today = new Date().toISOString().split("T")[0];
    const { data: baAccounts, error: baErr } = await admin
      .from("ba_apollo_accounts")
      .select("id, apollo_email_account_id, sending_name, emails_sent_today, daily_limit, is_active, last_reset_at")
      .eq("user_id", ctx.userId)
      .eq("org_id", lead.org_id)
      .eq("is_active", true)
      .order("emails_sent_today", { ascending: true });

    if (baErr) console.error("[sendEmailNow] ba_apollo_accounts query error:", baErr.message);
    console.log("[sendEmailNow] Found", baAccounts?.length ?? 0, "active BA Apollo accounts");

    if (baAccounts?.length) {
      // Reset counters for accounts that haven't been reset today
      for (const a of baAccounts) {
        if (a.last_reset_at !== today) {
          await admin.from("ba_apollo_accounts").update({ emails_sent_today: 0, last_reset_at: today }).eq("id", a.id);
          a.emails_sent_today = 0;
        }
      }
      const available = baAccounts.find((a) => a.emails_sent_today < a.daily_limit);
      if (available) {
        emailAccountId = available.apollo_email_account_id;
        senderName = available.sending_name;
        await admin.from("ba_apollo_accounts")
          .update({ emails_sent_today: available.emails_sent_today + 1 })
          .eq("id", available.id);
      } else {
        return { error: "All Apollo accounts have reached their daily send limit (50/account)." };
      }
    }
  }

  // Fallback: legacy single-account from memberships or org_secrets
  if (!emailAccountId) {
    const { data: membership } = await admin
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
    emailAccountId = membership?.apollo_email_account_id || secrets?.apollo_email_account_id || null;
  }

  if (!emailAccountId) {
    return { error: "No Apollo email account available. Add one in My Account → Apollo sending accounts." };
  }

  // Look up the actual sender email address from Apollo's API
  try {
    const apolloAccounts = await listEmailAccounts(lead.org_id);
    const matched = apolloAccounts.find((a) => a.id === emailAccountId);
    if (matched) {
      senderEmail = matched.email;
      if (!matched.active) return { error: `Apollo mailbox ${matched.email} is not active. Reconnect it in Apollo.` };
    } else {
      return { error: `Apollo email account ID ${emailAccountId} not found in Apollo. Check your account settings.` };
    }
  } catch (err) {
    return { error: `Could not verify Apollo email account: ${err instanceof Error ? err.message : "Unknown error"}` };
  }

  try {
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

    const result = await sendSingleEmail(lead.org_id, contactId, emailAccountId, senderEmail, email.subject, email.body);

    // Lock the sender account on the sequence for follow-up consistency
    if (email.step === 1 || !seq?.apollo_sender_account_id) {
      await admin.from("sequences").update({ apollo_sender_account_id: emailAccountId }).eq("id", email.sequence_id);
    }

    await admin.from("sequence_emails").update({ status: "sent", scheduled_at: new Date().toISOString() }).eq("id", emailId);
    await admin.from("leads").update({ research_status: "sending" }).eq("id", leadId);
    const { error: evtErr } = await admin.from("engagement_events").insert({
      org_id: lead.org_id,
      lead_id: leadId,
      sequence_email_id: emailId,
      event_type: "sent",
      apollo_event_id: result.emailer_message_id,
      event_at: new Date().toISOString(),
    });
    if (evtErr) console.error("[sendEmailNow] engagement_events insert failed:", evtErr.message, evtErr.code);

    revalidatePath(`/leads/${leadId}`);
    revalidatePath("/sequences");
    revalidatePath("/analytics");
    revalidatePath("/dashboard");
    return { ok: true };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to send via Apollo." };
  }
}
