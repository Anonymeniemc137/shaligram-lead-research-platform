"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { encryptSecret } from "@/lib/crypto";
import { createAdminClient } from "@/lib/supabase/admin";

function back(params: Record<string, string>): never {
  redirect(`/integrations?${new URLSearchParams(params).toString()}`);
}

/** Confirms the Anthropic key works by listing models (no tokens are used). */
async function anthropicKeyWorks(key: string): Promise<boolean> {
  try {
    const res = await fetch("https://api.anthropic.com/v1/models?limit=1", {
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01" },
      cache: "no-store",
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function saveSecrets(formData: FormData) {
  const ctx = await requireAdmin();
  const anthropic = String(formData.get("anthropic_api_key") ?? "").trim();
  const apollo = String(formData.get("apollo_api_key") ?? "").trim();
  const expiry = String(formData.get("ms_client_secret_expires_on") ?? "").trim();

  const update: Record<string, string | null> = { updated_by: ctx.userId, updated_at: new Date().toISOString() };

  if (anthropic) {
    if (!(await anthropicKeyWorks(anthropic))) {
      back({ error: "Anthropic rejected that API key. Check it was copied in full from the Claude Console." });
    }
    update.anthropic_api_key_enc = encryptSecret(anthropic);
  }
  if (apollo) {
    if (apollo.length < 10) back({ error: "That Apollo API key looks too short." });
    update.apollo_api_key_enc = encryptSecret(apollo);
  }
  if (expiry) {
    if (!z.iso.date().safeParse(expiry).success) back({ error: "Enter the expiry as a date." });
    update.ms_client_secret_expires_on = expiry;
  }

  const apolloEmailAcct = String(formData.get("apollo_email_account_id") ?? "").trim();
  if (apolloEmailAcct) {
    update.apollo_email_account_id = apolloEmailAcct;
  }

  // org_secrets has no client access rules, so only the service role can write it.
  const admin = createAdminClient();
  const { error } = await admin.from("org_secrets").upsert({ org_id: ctx.orgId, ...update }, { onConflict: "org_id" });
  if (error) back({ error: error.message });

  revalidatePath("/integrations");
  back({ saved: "Saved. Keys are encrypted and can’t be shown again." });
}

export async function removeSecret(formData: FormData) {
  const ctx = await requireAdmin();
  const which = z.enum(["anthropic_api_key_enc", "apollo_api_key_enc", "apollo_email_account_id"]).parse(formData.get("which"));
  const admin = createAdminClient();
  const { error } = await admin.from("org_secrets").update({ [which]: null, updated_by: ctx.userId }).eq("org_id", ctx.orgId);
  if (error) back({ error: error.message });
  revalidatePath("/integrations");
  back({ saved: "Key removed." });
}
