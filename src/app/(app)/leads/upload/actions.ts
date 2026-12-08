"use server";

import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { LEAD_FIELDS } from "@/lib/leads/fields";
import {
  duplicateMappings,
  missingRequiredFields,
  normalizeRow,
  type ColumnMapping,
  type RowIssue,
} from "@/lib/leads/normalize";

import { IMPORT_BATCH_SIZE, MAX_STORED_ISSUES } from "@/lib/leads/constants";

const fieldKeys = LEAD_FIELDS.map((f) => f.key) as [string, ...string[]];

const startSchema = z.object({
  fileName: z.string().min(1).max(255),
  fileSize: z.number().int().positive().max(5 * 1024 * 1024),
  totalRows: z.number().int().min(1).max(100_000),
  mapping: z.record(z.string(), z.enum(fieldKeys).nullable()),
  campaignId: z.string().uuid().nullable().optional(),
});

const batchSchema = z.object({
  importId: z.uuid(),
  rows: z
    .array(z.object({ rowNumber: z.number().int().min(2), raw: z.record(z.string(), z.string()) }))
    .min(1)
    .max(IMPORT_BATCH_SIZE),
});

type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

function emailHash(email: string) {
  return createHash("sha256").update(email.trim().toLowerCase(), "utf8").digest("hex");
}

export async function startImport(input: z.infer<typeof startSchema>): Promise<ActionResult<{ importId: string }>> {
  const parsed = startSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "The upload details were not valid." };

  const mapping = parsed.data.mapping as ColumnMapping;
  const missing = missingRequiredFields(mapping);
  if (missing.length) return { ok: false, error: `Map these required fields first: ${missing.join(", ")}.` };
  if (duplicateMappings(mapping).length) return { ok: false, error: "Each field can be mapped from only one column." };

  const ctx = await getSessionContext();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("lead_imports")
    .insert({
      org_id: ctx.orgId,
      owner_id: ctx.userId,
      file_name: parsed.data.fileName,
      file_size_bytes: parsed.data.fileSize,
      total_rows: parsed.data.totalRows,
      column_mapping: mapping,
      campaign_id: parsed.data.campaignId ?? null,
    })
    .select("id")
    .single();

  if (error || !data) return { ok: false, error: error?.message ?? "Could not start the import." };
  return { ok: true, data: { importId: data.id } };
}

export type BatchResult = { imported: number; duplicates: number; suppressed: number; errors: number };

export async function importBatch(input: z.infer<typeof batchSchema>): Promise<ActionResult<BatchResult>> {
  const parsed = batchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "The batch was not valid." };

  const ctx = await getSessionContext();
  const supabase = await createClient();

  // RLS guarantees the caller can only load their own (or, for admins, their org's) import.
  const { data: job, error: jobError } = await supabase
    .from("lead_imports")
    .select("id, org_id, owner_id, column_mapping, campaign_id, status, imported_count, duplicate_count, suppressed_count, error_count, row_issues")
    .eq("id", parsed.data.importId)
    .single();
  if (jobError || !job) return { ok: false, error: "Import not found." };
  if (job.owner_id !== ctx.userId) return { ok: false, error: "Only the person who started this import can add rows to it." };
  if (job.status !== "processing") return { ok: false, error: "This import has already finished." };

  const mapping = job.column_mapping as ColumnMapping;
  const issues: RowIssue[] = [];
  const candidates: { rowNumber: number; raw: Record<string, string>; lead: NonNullable<ReturnType<typeof normalizeRow>["lead"]> }[] = [];
  const seenInBatch = new Set<string>();

  for (const { rowNumber, raw } of parsed.data.rows) {
    const { lead, issues: rowIssues } = normalizeRow(raw, mapping, rowNumber);
    if (!lead) {
      issues.push(...rowIssues);
      continue;
    }
    if (seenInBatch.has(lead.email)) {
      issues.push({ row: rowNumber, field: "email", message: `${lead.email} appears more than once in this file`, status: "duplicate" });
      continue;
    }
    seenInBatch.add(lead.email);
    candidates.push({ rowNumber, raw, lead });
  }

  const emails = candidates.map((c) => c.lead.email);

  // Suppressed addresses (unsubscribed, bounced, erasure requests) are never imported.
  const hashes = emails.map(emailHash);
  const { data: suppressed } = hashes.length
    ? await supabase.from("suppression_list").select("email_hash").eq("org_id", ctx.orgId).in("email_hash", hashes)
    : { data: [] as { email_hash: string }[] };
  const suppressedSet = new Set((suppressed ?? []).map((s) => s.email_hash));

  // Duplicates are per BA: skip emails this BA already has.
  const { data: existing } = emails.length
    ? await supabase
        .from("leads")
        .select("email_normalized")
        .eq("org_id", ctx.orgId)
        .eq("owner_id", ctx.userId)
        .in("email_normalized", emails)
    : { data: [] as { email_normalized: string }[] };
  const existingSet = new Set((existing ?? []).map((e) => e.email_normalized));

  const toInsert = [];
  for (const c of candidates) {
    if (suppressedSet.has(emailHash(c.lead.email))) {
      issues.push({ row: c.rowNumber, field: "email", message: `${c.lead.email} is on the suppression list`, status: "suppressed" });
      continue;
    }
    if (existingSet.has(c.lead.email)) {
      issues.push({ row: c.rowNumber, field: "email", message: `${c.lead.email} is already in your leads`, status: "duplicate" });
      continue;
    }
    toInsert.push({ ...c.lead, org_id: ctx.orgId, owner_id: ctx.userId, import_id: job.id, raw: c.raw, campaign_id: (job as Record<string, unknown>).campaign_id ?? null });
  }

  let imported = 0;
  if (toInsert.length) {
    // ignoreDuplicates covers a race with another tab importing the same email.
    const { data: inserted, error } = await supabase
      .from("leads")
      .upsert(toInsert, { onConflict: "org_id,owner_id,email_normalized", ignoreDuplicates: true })
      .select("id");
    if (error) return { ok: false, error: `Saving leads failed: ${error.message}` };
    imported = inserted?.length ?? 0;
    const raced = toInsert.length - imported;
    if (raced > 0) {
      issues.push({ row: 0, message: `${raced} lead(s) were added by another import at the same time and skipped`, status: "duplicate" });
    }
  }

  const result: BatchResult = {
    imported,
    duplicates: issues.filter((i) => i.status === "duplicate").length,
    suppressed: issues.filter((i) => i.status === "suppressed").length,
    errors: issues.filter((i) => i.status === "error").length,
  };

  const storedIssues = [...((job.row_issues as RowIssue[]) ?? []), ...issues].slice(0, MAX_STORED_ISSUES);
  const { error: updateError } = await supabase
    .from("lead_imports")
    .update({
      imported_count: job.imported_count + result.imported,
      duplicate_count: job.duplicate_count + result.duplicates,
      suppressed_count: job.suppressed_count + result.suppressed,
      error_count: job.error_count + result.errors,
      row_issues: storedIssues,
    })
    .eq("id", job.id);
  if (updateError) return { ok: false, error: `Updating the import record failed: ${updateError.message}` };

  return { ok: true, data: result };
}

export async function createCampaignInline(name: string): Promise<ActionResult<{ id: string; name: string }>> {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 200) return { ok: false, error: "Campaign name must be between 1 and 200 characters." };
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("campaigns")
    .insert({ org_id: ctx.orgId, owner_id: ctx.userId, name: trimmed, status: "draft" })
    .select("id, name")
    .single();
  if (error) return { ok: false, error: error.message };
  return { ok: true, data: { id: data.id, name: data.name } };
}

export async function finishImport(importId: string, failed = false): Promise<ActionResult<null>> {
  if (!z.uuid().safeParse(importId).success) return { ok: false, error: "Invalid import." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("lead_imports")
    .update({ status: failed ? "failed" : "completed", completed_at: new Date().toISOString() })
    .eq("id", importId)
    .eq("status", "processing");
  if (error) return { ok: false, error: error.message };
  revalidatePath("/leads");
  revalidatePath("/leads/imports");
  revalidatePath("/dashboard");
  return { ok: true, data: null };
}
