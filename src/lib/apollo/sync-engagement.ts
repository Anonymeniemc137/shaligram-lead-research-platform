import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import { decryptSecret } from "@/lib/crypto";
import { getEmailStats, searchSentEmails, removeContactFromSequence } from "./client";

type ReplyCategory =
  | "interested" | "not_interested" | "more_info" | "meeting_requested"
  | "follow_up_later" | "out_of_office" | "referral" | "unclear";

/**
 * Poll Apollo for engagement events on all active sequences for an org.
 * Inserts new events, updates lead statuses, classifies replies.
 */
export async function syncOrgEngagement(orgId: string): Promise<{ processed: number; failed: number }> {
  const admin = createAdminClient();
  let processed = 0;
  let failed = 0;

  // Start sync log
  const { data: syncLog } = await admin
    .from("apollo_sync_log")
    .insert({ org_id: orgId, sync_type: "poll_engagement", status: "running" })
    .select("id")
    .single();

  try {
    // Load all active Apollo sequences for this org
    const { data: activeSeqs } = await admin
      .from("apollo_sequences")
      .select("id, lead_id, sequence_id, apollo_sequence_id, apollo_email_account_id")
      .eq("org_id", orgId)
      .in("status", ["created", "active"]);

    // Also sync individually sent emails (not via sequences)
    await syncIndividualEmails(admin, orgId).catch((err) =>
      console.error("[sync] Individual email sync error:", err),
    );

    if (!activeSeqs?.length) {
      await finishSyncLog(admin, syncLog?.id, processed, failed);
      return { processed, failed };
    }

    for (const aseq of activeSeqs) {
      try {
        // Get sent emails from Apollo
        const sentEmails = await searchSentEmails(orgId, aseq.apollo_sequence_id);

        for (const msg of sentEmails) {
          // Get detailed stats for each email
          const stats = await getEmailStats(orgId, msg.id);

          // Map Apollo message to our sequence_email
          const { data: mapping } = await admin
            .from("apollo_messages")
            .select("sequence_email_id")
            .eq("org_id", orgId)
            .eq("apollo_step_id", msg.id) // try step ID first
            .maybeSingle();

          const sequenceEmailId = mapping?.sequence_email_id ?? null;

          // Load campaign_id from the lead (sequences table has no campaign_id column)
          const { data: leadData } = await admin
            .from("leads")
            .select("campaign_id")
            .eq("id", aseq.lead_id)
            .single();

          const campaignId = leadData?.campaign_id ?? null;

          // Insert "sent" event
          await insertEvent(admin, orgId, aseq.lead_id, sequenceEmailId, campaignId, "sent", `sent_${msg.id}`, false, msg.created_at, {});

          // Insert open/click events
          for (const ev of stats.events) {
            const eventType = mapApolloEventType(ev.type);
            if (!eventType) continue;

            const eventId = `${msg.id}_${ev.type}_${ev.created_at}`;
            await insertEvent(
              admin, orgId, aseq.lead_id, sequenceEmailId, campaignId,
              eventType, eventId, ev.is_bot ?? false, ev.created_at, {},
            );
          }

          // Handle replies
          if (stats.contact_reply) {
            const replyEventId = `reply_${msg.id}`;
            await insertEvent(
              admin, orgId, aseq.lead_id, sequenceEmailId, campaignId,
              "replied", replyEventId, false, new Date().toISOString(), { reply_text: stats.contact_reply },
            );

            // Classify the reply with Claude
            const category = await classifyReply(orgId, stats.contact_reply);

            // Update lead
            await admin.from("leads").update({
              research_status: "replied",
              reply_category: category,
              reply_content: stats.contact_reply.slice(0, 5000),
              reply_at: new Date().toISOString(),
            }).eq("id", aseq.lead_id);

            // If positive, insert a positive_reply event
            if (category === "interested" || category === "meeting_requested") {
              await insertEvent(
                admin, orgId, aseq.lead_id, sequenceEmailId, campaignId,
                "positive_reply", `positive_${msg.id}`, false, new Date().toISOString(), {},
              );
            }

            // Stop the sequence in Apollo (reply auto-stops)
            await admin.from("apollo_sequences").update({ status: "finished" })
              .eq("id", aseq.id);
          }

          processed++;
        }

        // Check for bounces — if Apollo marks the sequence as finished with no reply,
        // check the sent status of messages
        for (const msg of sentEmails) {
          if (msg.status === "bounced") {
            const eventId = `bounce_${msg.id}`;
            const { data: mapping } = await admin
              .from("apollo_messages")
              .select("sequence_email_id")
              .eq("org_id", orgId)
              .eq("apollo_step_id", msg.id)
              .maybeSingle();

            await insertEvent(admin, orgId, aseq.lead_id, mapping?.sequence_email_id ?? null, null, "bounced", eventId, false, msg.created_at, {});

            await admin.from("leads").update({ research_status: "bounced" })
              .eq("id", aseq.lead_id);

            // Stop sequence
            try {
              const { data: ac } = await admin.from("apollo_contacts")
                .select("apollo_contact_id")
                .eq("lead_id", aseq.lead_id).eq("org_id", orgId).single();
              if (ac) await removeContactFromSequence(orgId, aseq.apollo_sequence_id, ac.apollo_contact_id);
            } catch { /* best effort */ }

            await admin.from("apollo_sequences").update({ status: "finished" }).eq("id", aseq.id);
          }
        }

        // Update last synced
        await admin.from("apollo_sequences").update({ last_synced_at: new Date().toISOString() })
          .eq("id", aseq.id);

      } catch (err) {
        console.error(`Engagement sync failed for sequence ${aseq.id}:`, err);
        failed++;
      }
    }

    await finishSyncLog(admin, syncLog?.id, processed, failed);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (syncLog?.id) {
      await admin.from("apollo_sync_log").update({
        status: "failed", error: message, records_failed: failed, finished_at: new Date().toISOString(),
      }).eq("id", syncLog.id);
    }
  }

  return { processed, failed };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mapApolloEventType(apolloType: string): string | null {
  const map: Record<string, string> = {
    email_opened: "opened",
    email_open: "opened",
    open: "opened",
    email_clicked: "clicked",
    email_click: "clicked",
    click: "clicked",
    email_replied: "replied",
    reply: "replied",
    email_bounced: "bounced",
    bounce: "bounced",
    email_unsubscribed: "unsubscribed",
    unsubscribe: "unsubscribed",
    delivered: "delivered",
  };
  return map[apolloType.toLowerCase()] ?? null;
}

async function insertEvent(
  admin: ReturnType<typeof createAdminClient>,
  orgId: string,
  leadId: string,
  sequenceEmailId: string | null,
  campaignId: string | null,
  eventType: string,
  apolloEventId: string,
  isBot: boolean,
  eventAt: string,
  metadata: Record<string, unknown>,
) {
  // Upsert to handle deduplication via unique constraint
  await admin.from("engagement_events").upsert({
    org_id: orgId,
    lead_id: leadId,
    sequence_email_id: sequenceEmailId,
    campaign_id: campaignId,
    event_type: eventType,
    apollo_event_id: apolloEventId,
    is_bot: isBot,
    metadata,
    event_at: eventAt,
  }, { onConflict: "org_id,apollo_event_id", ignoreDuplicates: true });
}

async function classifyReply(orgId: string, replyText: string): Promise<ReplyCategory> {
  try {
    const admin = createAdminClient();
    const { data: secrets } = await admin
      .from("org_secrets")
      .select("anthropic_api_key_enc")
      .eq("org_id", orgId)
      .single();

    if (!secrets?.anthropic_api_key_enc) return "unclear";

    const apiKey = decryptSecret(secrets.anthropic_api_key_enc);
    const client = new Anthropic({ apiKey });

    const response = await client.messages.create({
      model: "claude-haiku-4-5",
      max_tokens: 50,
      messages: [{
        role: "user",
        content: `Classify this email reply into exactly one category. Reply with ONLY the category name, nothing else.

Categories:
- interested (wants to learn more, positive response)
- not_interested (clear rejection or decline)
- more_info (asking for details, pricing, case studies)
- meeting_requested (wants to schedule a call or meeting)
- follow_up_later (not now but maybe later, timing isn't right)
- out_of_office (auto-reply, vacation, leave)
- referral (pointing to another person or department)
- unclear (can't determine intent)

Reply text:
${replyText.slice(0, 2000)}`,
      }],
    });

    const text = response.content[0]?.type === "text" ? response.content[0].text.trim().toLowerCase() : "unclear";
    const valid: ReplyCategory[] = ["interested", "not_interested", "more_info", "meeting_requested", "follow_up_later", "out_of_office", "referral", "unclear"];
    return valid.includes(text as ReplyCategory) ? (text as ReplyCategory) : "unclear";
  } catch {
    return "unclear";
  }
}

/**
 * Sync engagement for emails sent individually (not via Apollo sequences).
 * Looks for "sent" events with an apollo_event_id and checks their stats.
 */
async function syncIndividualEmails(
  admin: ReturnType<typeof createAdminClient>,
  orgId: string,
) {
  // Find sent events that have an Apollo message ID (individually sent emails)
  const { data: sentEvents } = await admin
    .from("engagement_events")
    .select("id, lead_id, sequence_email_id, campaign_id, apollo_event_id, event_at")
    .eq("org_id", orgId)
    .eq("event_type", "sent")
    .not("apollo_event_id", "is", null)
    .order("event_at", { ascending: false })
    .limit(100);

  if (!sentEvents?.length) return;

  for (const sent of sentEvents) {
    const msgId = sent.apollo_event_id;
    if (!msgId) continue;

    try {
      const stats = await getEmailStats(orgId, msgId);

      // If there are opens, the email was delivered
      if (stats.num_opens > 0 || stats.events.length > 0) {
        await insertEvent(
          admin, orgId, sent.lead_id, sent.sequence_email_id, sent.campaign_id,
          "delivered", `delivered_${msgId}`, false, sent.event_at, {},
        );
      }

      // Insert open/click events from stats
      for (const ev of stats.events) {
        const eventType = mapApolloEventType(ev.type);
        if (!eventType) continue;
        const eventId = `${msgId}_${ev.type}_${ev.created_at}`;
        await insertEvent(
          admin, orgId, sent.lead_id, sent.sequence_email_id, sent.campaign_id,
          eventType, eventId, ev.is_bot ?? false, ev.created_at, {},
        );
      }

      // If Apollo shows opens but no explicit open events, insert one from the count
      if (stats.num_opens > 0 && !stats.events.some((e) => mapApolloEventType(e.type) === "opened")) {
        await insertEvent(
          admin, orgId, sent.lead_id, sent.sequence_email_id, sent.campaign_id,
          "opened", `opened_${msgId}`, false, sent.event_at, { count: stats.num_opens },
        );
      }

      // Handle replies
      if (stats.contact_reply) {
        const replyEventId = `reply_${msgId}`;
        await insertEvent(
          admin, orgId, sent.lead_id, sent.sequence_email_id, sent.campaign_id,
          "replied", replyEventId, false, new Date().toISOString(), { reply_text: stats.contact_reply },
        );
      }
    } catch (err) {
      // getEmailStats may fail for individual messages — non-critical
      console.error(`[sync] Individual email stats failed for ${msgId}:`, err instanceof Error ? err.message : err);
    }
  }
}

async function finishSyncLog(
  admin: ReturnType<typeof createAdminClient>,
  logId: string | undefined,
  processed: number,
  failed: number,
) {
  if (!logId) return;
  await admin.from("apollo_sync_log").update({
    status: "completed",
    records_processed: processed,
    records_failed: failed,
    finished_at: new Date().toISOString(),
  }).eq("id", logId);
}
