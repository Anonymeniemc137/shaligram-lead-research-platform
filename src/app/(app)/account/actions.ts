"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export async function saveMyName(formData: FormData) {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const name = String(formData.get("full_name") ?? "").trim();

  const { error } = await supabase
    .from("profiles")
    .update({ full_name: name || null })
    .eq("id", ctx.userId);

  if (error) redirect(`/account?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/account");
  revalidatePath("/");
  redirect("/account?saved=Name+saved.");
}

export async function saveMyApolloAccount(formData: FormData) {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const apolloId = String(formData.get("apollo_email_account_id") ?? "").trim();

  const { error } = await supabase
    .from("memberships")
    .update({ apollo_email_account_id: apolloId || null })
    .eq("user_id", ctx.userId)
    .eq("org_id", ctx.orgId);

  if (error) redirect(`/account?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/account");
  redirect("/account?saved=Apollo+email+account+saved.");
}

export async function addApolloAccount(formData: FormData) {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const apolloId = String(formData.get("apollo_id") ?? "").trim();
  const sendingName = String(formData.get("sending_name") ?? "").trim();
  const senderEmail = String(formData.get("sender_email") ?? "").trim();

  if (!apolloId) redirect("/account?error=Apollo+email+account+ID+is+required.");
  if (!sendingName) redirect("/account?error=Sending+name+is+required.");
  if (!senderEmail) redirect("/account?error=Sender+email+is+required.");

  // Check limit: max 10 accounts per BA
  const { count } = await supabase
    .from("ba_apollo_accounts")
    .select("id", { count: "exact", head: true })
    .eq("user_id", ctx.userId)
    .eq("org_id", ctx.orgId);

  if ((count ?? 0) >= 10) redirect("/account?error=Maximum+10+Apollo+accounts+allowed.");

  const { error } = await supabase
    .from("ba_apollo_accounts")
    .insert({
      org_id: ctx.orgId,
      user_id: ctx.userId,
      apollo_email_account_id: apolloId,
      sending_name: sendingName,
      sender_email: senderEmail,
    });

  if (error) {
    if (error.code === "23505") redirect("/account?error=This+Apollo+account+is+already+added.");
    redirect(`/account?error=${encodeURIComponent(error.message)}`);
  }
  revalidatePath("/account");
  redirect("/account?saved=Apollo+account+added.");
}

export async function removeApolloAccount(formData: FormData) {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const accountId = String(formData.get("account_id") ?? "").trim();
  if (!accountId) return;

  await supabase
    .from("ba_apollo_accounts")
    .delete()
    .eq("id", accountId)
    .eq("user_id", ctx.userId);

  revalidatePath("/account");
  redirect("/account?saved=Account+removed.");
}

export async function toggleApolloAccount(formData: FormData) {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const accountId = String(formData.get("account_id") ?? "").trim();
  const isActive = formData.get("is_active") === "true";
  if (!accountId) return;

  await supabase
    .from("ba_apollo_accounts")
    .update({ is_active: isActive })
    .eq("id", accountId)
    .eq("user_id", ctx.userId);

  revalidatePath("/account");
}
