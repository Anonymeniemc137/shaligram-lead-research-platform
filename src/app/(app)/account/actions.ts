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
  revalidatePath("/"); // refresh sidebar name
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
