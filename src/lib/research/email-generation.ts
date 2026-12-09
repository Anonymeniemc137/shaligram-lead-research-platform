import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { createAdminClient } from "@/lib/supabase/admin";
import { decryptSecret } from "@/lib/crypto";

/** Shape of one generated email from Claude. */
interface GeneratedEmail {
  step: number;
  variant: "A" | "B";
  purpose: string;
  subject: string;
  body: string;
}

interface EmailGenerationInput {
  runId: string;
  orgId: string;
  leadId: string;
  ownerId: string;
  senderName?: string;
  senderTitle?: string;
}

/**
 * Generate a 5-email outreach sequence (2 versions of email 1 + 4 follow-ups).
 * Called from the research engine after scoring & case-study matching.
 * Returns the created sequence ID, or null on failure.
 */
export async function generateEmailSequence(input: EmailGenerationInput): Promise<string | null> {
  const admin = createAdminClient();

  // Load lead, org, signals, matched case studies
  const [{ data: lead }, { data: org }, { data: signals }, { data: matches }] = await Promise.all([
    admin.from("leads").select("*").eq("id", input.leadId).single(),
    admin.from("organizations").select("*").eq("id", input.orgId).single(),
    admin.from("signals").select("*").eq("lead_id", input.leadId).is("rejected_at", null).order("discovered_at", { ascending: false }),
    admin.from("case_study_matches").select("*, case_study:case_studies(*)").eq("lead_id", input.leadId).order("relevance_score", { ascending: false }).limit(3),
  ]);

  if (!lead) throw new Error("Lead not found in DB.");
  if (!org) throw new Error("Organization not found in DB.");

  // Load the latest research summary
  const { data: latestRun } = await admin
    .from("research_runs")
    .select("summary")
    .eq("id", input.runId)
    .single();

  // Decrypt Anthropic key
  const { data: secrets } = await admin
    .from("org_secrets")
    .select("anthropic_api_key_enc")
    .eq("org_id", input.orgId)
    .single();

  if (!secrets?.anthropic_api_key_enc) throw new Error("No Anthropic API key configured. Go to Settings → Integrations.");

  // Load campaign-specific prompt, fall back to master prompt, fall back to built-in
  let customPromptInstructions: string | null = null;
  if (lead.campaign_id) {
    const { data: cp } = await admin
      .from("campaign_email_prompts")
      .select("prompt_text")
      .eq("campaign_id", lead.campaign_id)
      .eq("prompt_name", "default")
      .limit(1);
    if (cp?.[0]?.prompt_text) customPromptInstructions = cp[0].prompt_text;
  }
  if (!customPromptInstructions) {
    const { data: mp } = await admin
      .from("campaign_email_prompts")
      .select("prompt_text")
      .eq("org_id", input.orgId)
      .is("campaign_id", null)
      .eq("prompt_name", "default")
      .limit(1);
    if (mp?.[0]?.prompt_text) customPromptInstructions = mp[0].prompt_text;
  }

  const apiKey = decryptSecret(secrets.anthropic_api_key_enc);
  const model = (org.claude_model as string) || "claude-sonnet-4-5";

  // Build the prompt
  const personName = [lead.first_name, lead.last_name].filter(Boolean).join(" ") || "the prospect";
  const signalList = (signals ?? []).map((s: Record<string, unknown>) =>
    `- [${s.category}] ${s.title}: ${s.explanation} (Source: ${s.source_url})`
  ).join("\n");

  const caseStudyList = (matches ?? []).map((m: Record<string, unknown>) => {
    const cs = m.case_study as Record<string, unknown> | null;
    if (!cs) return "";
    return `- ${cs.project_name} (${cs.client_industry}): ${cs.business_problem} → ${cs.solution_delivered}. Results: ${cs.measurable_results}`;
  }).filter(Boolean).join("\n");

  const summary = latestRun?.summary as Record<string, string> | null;
  const summaryText = summary
    ? Object.entries(summary).map(([k, v]) => `${k.replace(/_/g, " ")}: ${v}`).join("\n")
    : "No research summary available.";

  const prompt = `You are a B2B cold outreach email writer for ${org.name}.

## About Us
Company: ${org.name}
${org.description ? `Description: ${org.description}` : ""}
${(org.services as string[])?.length ? `Services: ${(org.services as string[]).join(", ")}` : ""}
${org.differentiators ? `Differentiators: ${org.differentiators}` : ""}
${org.outreach_tone ? `Writing style: ${org.outreach_tone}` : "Tone: Concise, peer-to-peer, no buzzwords, one clear question per email."}

## Prospect
Name: ${personName}
Title: ${lead.title ?? "Unknown"}
Email: ${lead.email}
Company: ${lead.company_name}
Industry: ${lead.industry ?? "Unknown"}
${lead.employee_count ? `Employees: ~${lead.employee_count}` : ""}
${lead.country ? `Country: ${lead.country}` : ""}

## Research Summary
${summaryText}

## Buying Signals
${signalList || "No signals found."}

## Relevant Case Studies
${caseStudyList || "No case studies matched."}

${customPromptInstructions ? `## Custom Instructions\n${customPromptInstructions}\n\n## Additional Instructions (always apply)` : "## Instructions"}

Generate a 5-email cold outreach sequence. Return exactly 6 email objects (2 versions of email 1 + 4 follow-ups).

### Email 1 — Two Versions
- **Version A**: Focus on a specific technology challenge or business problem identified in the signals.
- **Version B**: Focus on a growth opportunity or relevant case study match.
Both should: open with a specific observation about the prospect (not a generic intro), reference a real signal, connect to our services, end with a natural low-pressure CTA.

### Follow-up Emails
| Step | Day | Purpose |
|------|-----|---------|
| 2    | 4   | Relevant case study or past experience |
| 3    | 8   | Quick-win recommendation or specific opportunity |
| 4    | 13  | Remote development support or low-risk pilot proposal |
| 5    | 20  | Polite final follow-up |

Each follow-up must:
- Reference the previous email naturally (as if continuing a conversation)
- Introduce a DIFFERENT reason to respond
- NOT repeat the same pitch
- Stay concise (under 150 words)
- Use a professional B2B tone
- Avoid generic AI language ("I hope this email finds you well", "In today's fast-paced world")

## Sender
${input.senderName ? `Name: ${input.senderName}` : "Name: (use a generic sign-off like 'Best regards')"}
${input.senderTitle ? `Title: ${input.senderTitle}` : ""}
Company: ${org.name}

Sign every email with the sender's name and title. Keep the signature simple — name, title, company. No phone numbers or social links.

## Critical Rules
- Never invent case study details — only reference case studies provided above
- Never fabricate statistics or company information
- Keep subject lines under 60 characters
- Each email body should be 80–150 words
- Use the prospect's first name if available

## Output Format
Return ONLY valid JSON (no markdown, no code fences):
[
  { "step": 1, "variant": "A", "purpose": "...", "subject": "...", "body": "..." },
  { "step": 1, "variant": "B", "purpose": "...", "subject": "...", "body": "..." },
  { "step": 2, "variant": "A", "purpose": "...", "subject": "...", "body": "..." },
  { "step": 3, "variant": "A", "purpose": "...", "subject": "...", "body": "..." },
  { "step": 4, "variant": "A", "purpose": "...", "subject": "...", "body": "..." },
  { "step": 5, "variant": "A", "purpose": "...", "subject": "...", "body": "..." }
]`;

  try {
    const client = new Anthropic({ apiKey });
    const response = await client.messages.create({
      model,
      max_tokens: 8192,
      messages: [
        { role: "user", content: prompt },
        { role: "assistant", content: "[" }, // Force JSON array start — no preamble
      ],
    });

    console.log("[email-gen] Claude response: stop_reason =", response.stop_reason, "blocks =", response.content.length);

    // Concatenate ALL text blocks (Claude may return multiple)
    const textParts = response.content.filter((b) => b.type === "text").map((b) => b.type === "text" ? b.text : "");
    const rawText = textParts.join("").trim();
    if (!rawText) throw new Error("Claude returned no text content for email generation.");

    // We prefilled with "[", so prepend it to get the full JSON array
    let fullText = "[" + rawText;

    // Strip any trailing text after the JSON array
    const lastBracket = fullText.lastIndexOf("]");
    if (lastBracket > 0) {
      fullText = fullText.slice(0, lastBracket + 1);
    }

    // Strip markdown code fences if Claude still wrapped it
    let jsonStr = fullText;
    const fenceMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenceMatch) jsonStr = fenceMatch[1].trim();

    // Ensure starts with [
    if (!jsonStr.startsWith("[")) {
      const start = jsonStr.indexOf("[");
      const end = jsonStr.lastIndexOf("]");
      if (start !== -1 && end > start) {
        jsonStr = jsonStr.slice(start, end + 1);
      }
    }

    let emails: GeneratedEmail[];
    try {
      emails = JSON.parse(jsonStr);
    } catch {
      // Try to repair truncated JSON (stop_reason = max_tokens)
      let repaired = jsonStr;
      if (!repaired.endsWith("]")) {
        const lastBrace = repaired.lastIndexOf("}");
        if (lastBrace > 0) {
          repaired = repaired.slice(0, lastBrace + 1) + "]";
        }
      }
      try {
        emails = JSON.parse(repaired);
      } catch {
        console.error("[email-gen] JSON parse failed. stop_reason:", response.stop_reason, "Raw (first 1000 chars):", fullText.slice(0, 1000));
        throw new Error("Could not parse Claude's email response as JSON. The response may have been truncated (stop_reason: " + response.stop_reason + ").");
      }
    }
    if (!Array.isArray(emails) || emails.length < 5) {
      throw new Error(`Expected at least 5 emails, got ${Array.isArray(emails) ? emails.length : "non-array"}.`);
    }

    // Create the sequence
    const { data: sequence, error: seqErr } = await admin
      .from("sequences")
      .insert({
        org_id: input.orgId,
        lead_id: input.leadId,
        owner_id: input.ownerId,
        status: "draft",
      })
      .select("id")
      .single();

    if (seqErr || !sequence) {
      throw new Error(`Failed to create sequence: ${seqErr?.message ?? "no data returned"}`);
    }

    // Insert all emails
    const emailRows = emails.map((e) => ({
      org_id: input.orgId,
      sequence_id: sequence.id,
      owner_id: input.ownerId,
      step: e.step,
      variant: e.variant,
      purpose: e.purpose,
      subject: e.subject,
      body: e.body,
      status: "draft" as const,
    }));

    const { error: emailErr } = await admin.from("sequence_emails").insert(emailRows);
    if (emailErr) {
      console.error("Failed to insert emails:", emailErr);
      await admin.from("sequences").delete().eq("id", sequence.id);
      throw new Error(`Failed to insert emails: ${emailErr.message}`);
    }

    // Log usage for email generation
    await admin.from("usage_log").insert({
      org_id: input.orgId,
      user_id: input.ownerId,
      lead_id: input.leadId,
      research_run_id: input.runId,
      provider: "anthropic",
      operation: "email_generation",
      input_tokens: response.usage?.input_tokens ?? 0,
      output_tokens: response.usage?.output_tokens ?? 0,
      units: 0,
      cost_usd:
        ((response.usage?.input_tokens ?? 0) / 1000) * 0.003 +
        ((response.usage?.output_tokens ?? 0) / 1000) * 0.015,
    });

    return sequence.id;
  } catch (err) {
    console.error("[email-gen] Error:", err);
    throw err;
  }
}

/**
 * Regenerate a single email with optional feedback.
 * Called from the email editor when a user clicks "Regenerate".
 */
export async function regenerateSingleEmail(
  emailId: string,
  feedback: string | null,
  orgId: string,
  userId: string,
): Promise<boolean> {
  const admin = createAdminClient();

  // Load the email and its context
  const { data: email } = await admin
    .from("sequence_emails")
    .select("*, sequence:sequences(lead_id)")
    .eq("id", emailId)
    .single();

  if (!email) return false;

  const leadId = (email.sequence as unknown as { lead_id: string })?.lead_id;
  if (!leadId) return false;

  const [{ data: lead }, { data: org }, { data: secrets }] = await Promise.all([
    admin.from("leads").select("first_name, last_name, email, title, company_name, industry").eq("id", leadId).single(),
    admin.from("organizations").select("name, outreach_tone, claude_model").eq("id", orgId).single(),
    admin.from("org_secrets").select("anthropic_api_key_enc").eq("org_id", orgId).single(),
  ]);

  if (!lead || !org || !secrets?.anthropic_api_key_enc) return false;

  const apiKey = decryptSecret(secrets.anthropic_api_key_enc);
  const model = (org.claude_model as string) || "claude-sonnet-4-5";
  const personName = [lead.first_name, lead.last_name].filter(Boolean).join(" ") || "the prospect";

  const prompt = `Rewrite this cold outreach email for ${org.name}.

Prospect: ${personName}, ${lead.title ?? ""} at ${lead.company_name} (${lead.industry ?? ""})
${org.outreach_tone ? `Writing style: ${org.outreach_tone}` : ""}

Current email (step ${email.step}, purpose: ${email.purpose}):
Subject: ${email.subject}
Body: ${email.body}

${feedback ? `User feedback: ${feedback}` : "Make it better — more specific, more natural, more compelling."}

Return ONLY valid JSON (no markdown, no code fences):
{ "subject": "...", "body": "..." }`;

  try {
    const client = new Anthropic({ apiKey });
    const response = await client.messages.create({
      model,
      max_tokens: 1024,
      messages: [{ role: "user", content: prompt }],
    });

    const textBlock = response.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") return false;

    let jsonStr = textBlock.text.trim();
    const fenceMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenceMatch) jsonStr = fenceMatch[1].trim();

    const result = JSON.parse(jsonStr) as { subject: string; body: string };
    if (!result.subject || !result.body) return false;

    // Update the email — the DB trigger will create a version automatically
    // Set the version source to ai_revised via app setting
    await admin.rpc("set_config", { setting_name: "app.email_version_source", setting_value: "ai_revised" }).then(() => {});

    await admin
      .from("sequence_emails")
      .update({
        subject: result.subject,
        body: result.body,
        last_edited_by: userId,
        last_edited_at: new Date().toISOString(),
        // Clear approval if it was approved before
        approved_at: null,
        approved_by: null,
        status: "draft",
      })
      .eq("id", emailId);

    return true;
  } catch (err) {
    console.error("Email regeneration failed:", err);
    return false;
  }
}
