"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export async function createCampaign(formData: FormData): Promise<void> {
  const ctx = await getSessionContext();
  const supabase = await createClient();

  const name = (formData.get("name") as string)?.trim();
  if (!name) { redirect("/campaigns?error=Campaign+name+is+required"); return; }

  const gapStr = (formData.get("step_gaps") as string) || "3,4,5,7";
  const gaps = gapStr.split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => !isNaN(n));

  const { data, error } = await supabase
    .from("campaigns")
    .insert({
      org_id: ctx.orgId,
      owner_id: ctx.userId,
      name,
      description: (formData.get("description") as string)?.trim() || null,
      target_geography: (formData.get("target_geography") as string)?.trim() || null,
      target_industry: (formData.get("target_industry") as string)?.trim() || null,
      sequence_length: parseInt(formData.get("sequence_length") as string, 10) || 5,
      step_gaps_business_days: gaps.length ? gaps : [3, 4, 5, 7],
    })
    .select("id")
    .single();

  if (error) { redirect(`/campaigns?error=${encodeURIComponent(error.message)}`); return; }
  redirect(`/campaigns/${data.id}?saved=1`);
}

export async function updateCampaign(formData: FormData): Promise<void> {
  await getSessionContext();
  const supabase = await createClient();

  const id = formData.get("id") as string;
  if (!id) return;

  const name = (formData.get("name") as string)?.trim();
  if (!name) { redirect(`/campaigns/${id}?error=Name+is+required`); return; }

  const gapStr = (formData.get("step_gaps") as string) || "3,4,5,7";
  const gaps = gapStr.split(",").map((s) => parseInt(s.trim(), 10)).filter((n) => !isNaN(n));

  const { error } = await supabase
    .from("campaigns")
    .update({
      name,
      description: (formData.get("description") as string)?.trim() || null,
      target_geography: (formData.get("target_geography") as string)?.trim() || null,
      target_industry: (formData.get("target_industry") as string)?.trim() || null,
      sequence_length: parseInt(formData.get("sequence_length") as string, 10) || 5,
      step_gaps_business_days: gaps.length ? gaps : [3, 4, 5, 7],
      status: (formData.get("status") as string) || undefined,
    })
    .eq("id", id);

  if (error) { redirect(`/campaigns/${id}?error=${encodeURIComponent(error.message)}`); return; }
  redirect(`/campaigns/${id}?saved=1`);
}

export async function addLeadsToCampaign(formData: FormData): Promise<void> {
  const ctx = await getSessionContext();
  const supabase = await createClient();

  const campaignId = formData.get("campaign_id") as string;
  const leadIds = formData.getAll("lead_id") as string[];
  if (!campaignId || !leadIds.length) return;

  const rows = leadIds.map((leadId) => ({
    org_id: ctx.orgId,
    campaign_id: campaignId,
    lead_id: leadId,
    owner_id: ctx.userId,
  }));

  await supabase.from("campaign_leads").upsert(rows, { onConflict: "campaign_id,lead_id", ignoreDuplicates: true });
  revalidatePath(`/campaigns/${campaignId}`);
}

export async function removeLeadFromCampaign(formData: FormData): Promise<void> {
  await getSessionContext();
  const supabase = await createClient();

  const id = formData.get("id") as string;
  const campaignId = formData.get("campaign_id") as string;
  if (!id) return;

  await supabase.from("campaign_leads").delete().eq("id", id);
  revalidatePath(`/campaigns/${campaignId}`);
}

export async function assignBA(formData: FormData): Promise<void> {
  await getSessionContext();
  const supabase = await createClient();

  const campaignId = formData.get("campaign_id") as string;
  const userId = formData.get("user_id") as string;
  if (!campaignId || !userId) return;

  await supabase.from("campaign_members").upsert({ campaign_id: campaignId, user_id: userId }, { onConflict: "campaign_id,user_id", ignoreDuplicates: true });
  revalidatePath(`/campaigns/${campaignId}`);
}

export async function removeBA(formData: FormData): Promise<void> {
  await getSessionContext();
  const supabase = await createClient();

  const campaignId = formData.get("campaign_id") as string;
  const userId = formData.get("user_id") as string;
  if (!campaignId || !userId) return;

  await supabase.from("campaign_members").delete().eq("campaign_id", campaignId).eq("user_id", userId);
  revalidatePath(`/campaigns/${campaignId}`);
}
