"use server";

import { revalidatePath } from "next/cache";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

/** Push an approved sequence to Apollo for sending. */
export async function pushToApollo(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await getSessionContext();
  const sequenceId = formData.get("sequence_id") as string;
  if (!sequenceId) return { error: "Missing sequence_id." };

  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : "http://localhost:3000";

  try {
    const res = await fetch(`${baseUrl}/api/apollo/push`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.SUPABASE_SECRET_KEY}`,
      },
      body: JSON.stringify({ sequence_id: sequenceId }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return { error: (data as { error?: string }).error ?? "Failed to push to Apollo." };
    }
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to push to Apollo." };
  }

  revalidatePath("/sequences");
  revalidatePath("/emails");
  revalidatePath("/leads");
  revalidatePath("/dashboard");
  return { ok: true };
}

/** Trigger a manual engagement sync from Apollo. */
export async function syncEngagement(): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await getSessionContext();

  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : "http://localhost:3000";

  try {
    await fetch(`${baseUrl}/api/apollo/sync`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.SUPABASE_SECRET_KEY}`,
      },
      body: JSON.stringify({ org_id: ctx.orgId }),
    });
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Failed to sync." };
  }

  revalidatePath("/analytics");
  revalidatePath("/leads");
  return { ok: true };
}

/** Manually override the reply classification for a lead. */
export async function classifyReplyManual(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const leadId = formData.get("lead_id") as string;
  const category = formData.get("category") as string;

  if (!leadId || !category) return { error: "Missing lead_id or category." };

  const { error } = await supabase
    .from("leads")
    .update({ reply_category: category, reply_category_manual: true })
    .eq("id", leadId);

  if (error) return { error: error.message };

  revalidatePath(`/leads/${leadId}`);
  return { ok: true };
}

/** Stop a sequence: remove from Apollo and mark as stopped. */
export async function stopApolloSequence(formData: FormData): Promise<{ ok?: boolean; error?: string }> {
  await getSessionContext();
  const supabase = await createClient();
  const sequenceId = formData.get("sequence_id") as string;

  if (!sequenceId) return { error: "Missing sequence_id." };

  // Update our DB
  const { error } = await supabase
    .from("sequences")
    .update({ status: "stopped" })
    .eq("id", sequenceId);

  if (error) return { error: error.message };

  // Update Apollo mapping
  await supabase
    .from("apollo_sequences")
    .update({ status: "finished" })
    .eq("sequence_id", sequenceId);

  revalidatePath("/sequences");
  return { ok: true };
}
