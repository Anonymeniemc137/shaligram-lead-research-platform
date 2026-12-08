import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { decryptSecret } from "@/lib/crypto";

const APOLLO_BASE = "https://api.apollo.io/api/v1";

// ---------------------------------------------------------------------------
// Key loader
// ---------------------------------------------------------------------------

async function getApolloKey(orgId: string): Promise<string> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("org_secrets")
    .select("apollo_api_key_enc")
    .eq("org_id", orgId)
    .single();
  if (!data?.apollo_api_key_enc) {
    throw new Error("No Apollo API key configured. Go to Integrations to add one.");
  }
  return decryptSecret(data.apollo_api_key_enc);
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

async function apolloFetch(
  apiKey: string,
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<unknown> {
  const { method = "GET", body } = options;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-api-key": apiKey,
  };

  let attempts = 0;
  const maxAttempts = 3;

  while (attempts < maxAttempts) {
    attempts++;
    const res = await fetch(`${APOLLO_BASE}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    if (res.status === 429) {
      // Rate limited — wait and retry
      const retryAfter = Number(res.headers.get("retry-after") || "5");
      if (attempts < maxAttempts) {
        await new Promise((r) => setTimeout(r, retryAfter * 1000));
        continue;
      }
      throw new Error(`Apollo rate limit exceeded after ${maxAttempts} retries.`);
    }

    if (res.status === 401 || res.status === 403) {
      throw new Error("Apollo API key is invalid or lacks permission. Check the key in Integrations.");
    }

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Apollo API error ${res.status}: ${text.slice(0, 500)}`);
    }

    return res.json();
  }

  throw new Error("Apollo request failed after retries.");
}

// ---------------------------------------------------------------------------
// Contact management
// ---------------------------------------------------------------------------

export interface ApolloContact {
  apollo_contact_id: string;
  apollo_account_id: string | null;
}

/** Create a contact in Apollo CRM, or find one that already exists by email. */
export async function createOrFindContact(
  orgId: string,
  lead: {
    email: string;
    first_name: string | null;
    last_name: string | null;
    title: string | null;
    company_name: string;
    company_website: string | null;
    person_linkedin_url: string | null;
  },
): Promise<ApolloContact> {
  const apiKey = await getApolloKey(orgId);

  // Try to find existing contact by email
  const searchResult = (await apolloFetch(apiKey, "/contacts/search", {
    method: "POST",
    body: { q_keywords: lead.email, per_page: 1 },
  })) as { contacts?: { id: string; account_id?: string }[] };

  if (searchResult.contacts?.length) {
    const existing = searchResult.contacts[0];
    return {
      apollo_contact_id: existing.id,
      apollo_account_id: existing.account_id ?? null,
    };
  }

  // Create new contact
  const createResult = (await apolloFetch(apiKey, "/contacts", {
    method: "POST",
    body: {
      first_name: lead.first_name ?? "",
      last_name: lead.last_name ?? "",
      email: lead.email,
      title: lead.title ?? "",
      organization_name: lead.company_name,
      website_url: lead.company_website ?? undefined,
      linkedin_url: lead.person_linkedin_url ?? undefined,
    },
  })) as { contact?: { id: string; account_id?: string } };

  if (!createResult.contact?.id) {
    throw new Error("Apollo did not return a contact ID after creation.");
  }

  return {
    apollo_contact_id: createResult.contact.id,
    apollo_account_id: createResult.contact.account_id ?? null,
  };
}

// ---------------------------------------------------------------------------
// Sequence management
// ---------------------------------------------------------------------------

export interface ApolloSequenceResult {
  apollo_sequence_id: string;
  step_ids: string[];
}

export interface SequenceStep {
  subject: string;
  body: string;
  wait_days: number; // 0 for first email
}

/** Create an Apollo sequence with personalized email steps. */
export async function createSequence(
  orgId: string,
  name: string,
  steps: SequenceStep[],
  scheduleId?: string | null,
): Promise<ApolloSequenceResult> {
  const apiKey = await getApolloKey(orgId);

  const emailerSteps = steps.map((step, i) => ({
    type: "auto_email",
    wait_time: step.wait_days,
    wait_mode: "day",
    priority: "normal",
    emailer_touches: [
      {
        status: "approved",
        type: "reply_thread",
        emailer_template: {
          subject: step.subject,
          body_html: step.body.replace(/\n/g, "<br>"),
          type: "outbound",
        },
      },
    ],
  }));

  const body: Record<string, unknown> = {
    name,
    emailer_steps: emailerSteps,
    // Auto-stop on reply
    mark_finished_if_reply: true,
    mark_finished_if_interested: false,
    mark_paused_if_ooo: true,
  };

  if (scheduleId) {
    body.emailer_schedule_id = scheduleId;
  }

  const result = (await apolloFetch(apiKey, "/emailer_campaigns", {
    method: "POST",
    body,
  })) as {
    emailer_campaign?: {
      id: string;
      emailer_steps?: { id: string }[];
    };
  };

  if (!result.emailer_campaign?.id) {
    throw new Error("Apollo did not return a sequence ID.");
  }

  return {
    apollo_sequence_id: result.emailer_campaign.id,
    step_ids: (result.emailer_campaign.emailer_steps ?? []).map((s) => s.id),
  };
}

/** Activate (turn on) an Apollo sequence so it starts sending. */
export async function activateSequence(orgId: string, apolloSequenceId: string): Promise<void> {
  const apiKey = await getApolloKey(orgId);
  await apolloFetch(apiKey, `/emailer_campaigns/${apolloSequenceId}`, {
    method: "PUT",
    body: { active: true },
  });
}

/** Add a contact to a sequence, triggering the first email send. */
export async function addContactToSequence(
  orgId: string,
  apolloSequenceId: string,
  apolloContactId: string,
  emailAccountId: string,
): Promise<void> {
  const apiKey = await getApolloKey(orgId);
  await apolloFetch(apiKey, `/emailer_campaigns/${apolloSequenceId}/add_contact_ids`, {
    method: "POST",
    body: {
      contact_ids: [apolloContactId],
      send_email_from_email_account_id: emailAccountId,
      sequence_active_in_other_campaigns: false,
    },
  });
}

/** Remove/stop a contact in a sequence. */
export async function removeContactFromSequence(
  orgId: string,
  apolloSequenceId: string,
  apolloContactId: string,
): Promise<void> {
  const apiKey = await getApolloKey(orgId);
  await apolloFetch(apiKey, "/emailer_campaigns/remove_or_stop_contact_ids", {
    method: "POST",
    body: {
      emailer_campaign_id: apolloSequenceId,
      contact_ids: [apolloContactId],
    },
  });
}

// ---------------------------------------------------------------------------
// Engagement polling
// ---------------------------------------------------------------------------

export interface EmailStatsResult {
  num_opens: number;
  num_clicks: number;
  events: { type: string; created_at: string; is_bot?: boolean }[];
  contact_reply?: string | null;
}

/** Get engagement stats for a specific sent email. */
export async function getEmailStats(orgId: string, apolloMessageId: string): Promise<EmailStatsResult> {
  const apiKey = await getApolloKey(orgId);
  const result = (await apolloFetch(apiKey, `/emailer_messages/${apolloMessageId}/activities`)) as {
    emailer_message?: {
      num_opens?: number;
      num_clicks?: number;
      emailer_message_events?: { type: string; created_at: string; is_bot?: boolean }[];
    };
    contact_reply?: { body_text?: string } | null;
  };

  return {
    num_opens: result.emailer_message?.num_opens ?? 0,
    num_clicks: result.emailer_message?.num_clicks ?? 0,
    events: result.emailer_message?.emailer_message_events ?? [],
    contact_reply: result.contact_reply?.body_text ?? null,
  };
}

/** Get the activity feed for a contact in a sequence. */
export async function getSequenceActivityFeed(
  orgId: string,
  apolloSequenceId: string,
  apolloContactId?: string,
): Promise<{ activities: { type: string; created_at: string; details?: string }[] }> {
  const apiKey = await getApolloKey(orgId);
  const params = new URLSearchParams({
    emailer_campaign_id: apolloSequenceId,
    ...(apolloContactId ? { contact_id: apolloContactId } : {}),
  });
  const result = (await apolloFetch(
    apiKey,
    `/emailer_campaigns/activity_feed?${params.toString()}`,
  )) as {
    emailer_campaign_activity_feed?: { type: string; created_at: string; details?: string }[];
  };

  return { activities: result.emailer_campaign_activity_feed ?? [] };
}

/** Search for sent emails in a sequence. Returns message IDs and basic stats. */
export async function searchSentEmails(
  orgId: string,
  apolloSequenceId: string,
): Promise<{ id: string; to_email: string; subject: string; status: string; num_opens: number; num_clicks: number; created_at: string }[]> {
  const apiKey = await getApolloKey(orgId);
  const result = (await apolloFetch(apiKey, "/emailer_messages/search", {
    method: "POST",
    body: {
      emailer_campaign_id: apolloSequenceId,
      per_page: 50,
    },
  })) as {
    emailer_messages?: {
      id: string;
      to_email: string;
      subject: string;
      send_status: string;
      num_opens: number;
      num_clicks: number;
      created_at: string;
    }[];
  };

  return (result.emailer_messages ?? []).map((m) => ({
    id: m.id,
    to_email: m.to_email,
    subject: m.subject,
    status: m.send_status,
    num_opens: m.num_opens ?? 0,
    num_clicks: m.num_clicks ?? 0,
    created_at: m.created_at,
  }));
}

// ---------------------------------------------------------------------------
// Send a single email immediately via Apollo
// ---------------------------------------------------------------------------

/**
 * Send a single email via Apollo. Two-step process:
 * 1. Create a draft message (POST /emailer_messages) — includes email_account_id for the sender mailbox
 * 2. Send it immediately (POST /emailer_messages/{id}/send_now)
 */
export async function sendSingleEmail(
  orgId: string,
  contactId: string,
  emailAccountId: string,
  senderEmail: string,
  subject: string,
  body: string,
): Promise<{ emailer_message_id: string; status: string }> {
  const apiKey = await getApolloKey(orgId);

  // Step 1: Create the draft — email_account_id tells Apollo which mailbox to send from
  const draft = (await apolloFetch(apiKey, "/emailer_messages", {
    method: "POST",
    body: {
      contact_id: contactId,
      email_account_id: emailAccountId,
      subject,
      body_html: body.replace(/\n/g, "<br>"),
    },
  })) as { emailer_message?: { id: string } };

  const messageId = draft.emailer_message?.id;
  if (!messageId) {
    throw new Error("Apollo did not return a draft message ID. Response: " + JSON.stringify(draft).slice(0, 300));
  }

  // Step 2: Send the draft immediately via POST /emailer_messages/{id}/send_now
  const sendResult = (await apolloFetch(apiKey, `/emailer_messages/${messageId}/send_now`, {
    method: "POST",
    body: {
      surface: "api",
    },
  })) as { emailer_message?: { id: string; status?: string; not_sent_reason?: string; failure_reason?: string }; status?: string };

  const msg = sendResult.emailer_message;
  const status = msg?.status ?? sendResult.status ?? "unknown";

  // Check for failure
  if (status === "failed") {
    const reason = msg?.failure_reason ?? msg?.not_sent_reason ?? "Unknown reason";
    throw new Error(`Apollo send failed: ${reason}`);
  }

  return { emailer_message_id: messageId, status };
}

// ---------------------------------------------------------------------------
// Email accounts
// ---------------------------------------------------------------------------

export interface ApolloEmailAccount {
  id: string;
  email: string;
  type: string;
  active: boolean;
}

/** List the team's connected email accounts in Apollo. */
export async function listEmailAccounts(orgId: string): Promise<ApolloEmailAccount[]> {
  const apiKey = await getApolloKey(orgId);
  const result = (await apolloFetch(apiKey, "/email_accounts")) as {
    email_accounts?: { id: string; email: string; type_display_name: string; active: boolean }[];
  };

  return (result.email_accounts ?? []).map((a) => ({
    id: a.id,
    email: a.email,
    type: a.type_display_name,
    active: a.active,
  }));
}
