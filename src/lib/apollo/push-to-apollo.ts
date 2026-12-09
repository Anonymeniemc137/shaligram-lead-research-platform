import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createOrFindContact,
  createSequence,
  activateSequence,
  addContactToSequence,
  type SequenceStep,
} from "./client";

/**
 * Push an approved sequence to Apollo:
 * 1. Create/find the Apollo contact
 * 2. Create a dedicated Apollo sequence with personalized email content
 * 3. Activate the sequence and enroll the contact
 * 4. Store mappings in DB
 */
export async function pushSequenceToApollo(sequenceId: string): Promise<void> {
  const admin = createAdminClient();

  // Load the sequence with its emails and lead
  const { data: seq, error: seqErr } = await admin
    .from("sequences")
    .select("*, lead:leads(*)")
    .eq("id", sequenceId)
    .single();

  if (seqErr || !seq) throw new Error(`Sequence not found: ${sequenceId}`);

  const lead = seq.lead as Record<string, unknown>;
  const orgId = seq.org_id as string;

  // Load the approved emails in step order
  const { data: emails } = await admin
    .from("sequence_emails")
    .select("id, step, variant, subject, body, status")
    .eq("sequence_id", sequenceId)
    .order("step", { ascending: true });

  if (!emails?.length) throw new Error("No emails in this sequence.");

  // For step 1, pick the chosen variant (or 'A' by default — DB stores uppercase)
  const selectedVariant = (seq.chosen_initial_variant as string) || "A";
  const emailsToSend = emails.filter(
    (e) => e.step > 1 || e.variant === selectedVariant,
  );

  // Check all are approved
  const unapproved = emailsToSend.filter((e) => e.status !== "approved");
  if (unapproved.length) {
    throw new Error(`${unapproved.length} email(s) not yet approved.`);
  }

  // Load Apollo email account ID
  const { data: secrets } = await admin
    .from("org_secrets")
    .select("apollo_email_account_id")
    .eq("org_id", orgId)
    .single();

  const emailAccountId = secrets?.apollo_email_account_id;
  if (!emailAccountId) {
    throw new Error("No Apollo email account configured. Go to Integrations and set one.");
  }

  // Load org for schedule ID
  const { data: org } = await admin
    .from("organizations")
    .select("apollo_schedule_id")
    .eq("id", orgId)
    .single();

  // Start sync log
  const { data: syncLog } = await admin
    .from("apollo_sync_log")
    .insert({ org_id: orgId, sync_type: "push_sequence", status: "running" })
    .select("id")
    .single();

  try {
    // 1. Create/find Apollo contact
    const apolloContact = await createOrFindContact(orgId, {
      email: lead.email as string,
      first_name: lead.first_name as string | null,
      last_name: lead.last_name as string | null,
      title: lead.title as string | null,
      company_name: lead.company_name as string,
      company_website: lead.company_website as string | null,
      person_linkedin_url: lead.person_linkedin_url as string | null,
    });

    // Store contact mapping
    await admin.from("apollo_contacts").upsert({
      org_id: orgId,
      lead_id: seq.lead_id,
      apollo_contact_id: apolloContact.apollo_contact_id,
      apollo_account_id: apolloContact.apollo_account_id,
    }, { onConflict: "org_id,lead_id" });

    // Update lead with Apollo contact ID
    await admin.from("leads").update({
      apollo_contact_id: apolloContact.apollo_contact_id,
    }).eq("id", seq.lead_id);

    // 2. Build sequence steps
    const contactName = [lead.first_name, lead.last_name].filter(Boolean).join(" ") || (lead.email as string);
    const companyName = lead.company_name as string;
    const seqName = `${companyName} – ${contactName}`;

    const defaultGaps = [0, 3, 4, 5, 7]; // Day 1, 4, 8, 13, 20
    const steps: SequenceStep[] = emailsToSend.map((e, i) => ({
      subject: e.subject,
      body: e.body,
      wait_days: defaultGaps[i] ?? 7,
    }));

    // 3. Create the Apollo sequence
    const apolloSeq = await createSequence(
      orgId,
      seqName,
      steps,
      org?.apollo_schedule_id,
    );

    // Store sequence mapping
    await admin.from("apollo_sequences").insert({
      org_id: orgId,
      lead_id: seq.lead_id,
      sequence_id: sequenceId,
      apollo_sequence_id: apolloSeq.apollo_sequence_id,
      apollo_email_account_id: emailAccountId,
      status: "created",
    });

    // Store email-to-step mappings
    for (let i = 0; i < emailsToSend.length && i < apolloSeq.step_ids.length; i++) {
      await admin.from("apollo_messages").insert({
        org_id: orgId,
        sequence_email_id: emailsToSend[i].id,
        apollo_message_id: "", // filled when Apollo sends
        apollo_step_id: apolloSeq.step_ids[i],
      });
    }

    // 4. Activate and enroll
    await activateSequence(orgId, apolloSeq.apollo_sequence_id);
    await addContactToSequence(
      orgId,
      apolloSeq.apollo_sequence_id,
      apolloContact.apollo_contact_id,
      emailAccountId,
    );

    // Update statuses
    await admin.from("apollo_sequences").update({ status: "active" })
      .eq("sequence_id", sequenceId);
    await admin.from("sequences").update({ status: "active" })
      .eq("id", sequenceId);
    await admin.from("leads").update({ research_status: "sending" })
      .eq("id", seq.lead_id);

    // Update sync log
    if (syncLog) {
      await admin.from("apollo_sync_log").update({
        status: "completed",
        records_processed: 1,
        finished_at: new Date().toISOString(),
      }).eq("id", syncLog.id);
    }

  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (syncLog) {
      await admin.from("apollo_sync_log").update({
        status: "failed",
        error: message,
        records_failed: 1,
        finished_at: new Date().toISOString(),
      }).eq("id", syncLog.id);
    }
    throw err;
  }
}
