"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

const role = z.enum(["org_admin", "ba"]);

function back(params: Record<string, string>): never {
  redirect(`/team?${new URLSearchParams(params).toString()}`);
}

export async function inviteMember(formData: FormData) {
  const ctx = await requireAdmin();
  const parsed = z
    .object({ email: z.email().transform((v) => v.trim().toLowerCase()), role })
    .safeParse({ email: formData.get("email"), role: formData.get("role") });
  if (!parsed.success) back({ error: "Enter a valid email address and role." });

  const supabase = await createClient();
  const { data: existing } = await supabase
    .from("memberships")
    .select("id, profiles!inner(email)")
    .eq("org_id", ctx.orgId)
    .eq("profiles.email", parsed.data.email)
    .maybeSingle();
  if (existing) back({ error: `${parsed.data.email} is already a member.` });

  const { error } = await supabase
    .from("invitations")
    .insert({ org_id: ctx.orgId, email: parsed.data.email, role: parsed.data.role, invited_by: ctx.userId });
  if (error) {
    back({ error: error.code === "23505" ? `${parsed.data.email} already has a pending invitation.` : error.message });
  }
  revalidatePath("/team");
  back({ saved: `Invitation added for ${parsed.data.email}. They can now sign in.` });
}

export async function revokeInvitation(formData: FormData) {
  await requireAdmin();
  const id = z.uuid().parse(formData.get("id"));
  const supabase = await createClient();
  const { error } = await supabase.from("invitations").update({ revoked_at: new Date().toISOString() }).eq("id", id);
  if (error) back({ error: error.message });
  revalidatePath("/team");
  back({ saved: "Invitation revoked." });
}

export async function changeRole(formData: FormData) {
  const ctx = await requireAdmin();
  const id = z.uuid().parse(formData.get("id"));
  const newRole = role.parse(formData.get("role"));
  const supabase = await createClient();

  if (newRole === "ba") {
    const { count } = await supabase
      .from("memberships")
      .select("id", { count: "exact", head: true })
      .eq("org_id", ctx.orgId)
      .eq("role", "org_admin")
      .neq("id", id);
    if (!count) back({ error: "The organisation needs at least one admin." });
  }

  const { error } = await supabase.from("memberships").update({ role: newRole }).eq("id", id).eq("org_id", ctx.orgId);
  if (error) back({ error: error.message });
  revalidatePath("/team");
  back({ saved: "Role updated." });
}

export async function removeMember(formData: FormData) {
  const ctx = await requireAdmin();
  const id = z.uuid().parse(formData.get("id"));
  const supabase = await createClient();
  const { data: target } = await supabase.from("memberships").select("user_id").eq("id", id).maybeSingle();
  if (target?.user_id === ctx.userId) back({ error: "You can’t remove yourself." });
  const { error } = await supabase.from("memberships").delete().eq("id", id).eq("org_id", ctx.orgId);
  if (error) back({ error: error.message });
  revalidatePath("/team");
  back({ saved: "Member removed. Their leads stay in the organisation and remain visible to admins." });
}
