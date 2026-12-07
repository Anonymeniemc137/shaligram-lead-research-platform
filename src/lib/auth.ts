import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";

export type Role = "org_admin" | "ba";

export type SessionContext = {
  userId: string;
  email: string;
  fullName: string | null;
  authProvider: string | null;
  isSuperAdmin: boolean;
  orgId: string;
  orgName: string;
  role: Role;
  timezone: string;
};

/**
 * Loads the signed-in user and their organisation. Redirects to /login when
 * signed out, and to /no-access when the user has no membership yet.
 * The first membership is the active organisation (one organisation at launch).
 */
export async function getSessionContext(): Promise<SessionContext> {
  // Tell Next.js 16 this is a dynamic request — Supabase auth uses Date.now()
  // internally when checking token expiry, which breaks prerendering.
  await connection();
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/login");

  const [{ data: profile }, { data: memberships }] = await Promise.all([
    supabase.from("profiles").select("email, full_name, auth_provider, is_super_admin").eq("id", userId).single(),
    supabase
      .from("memberships")
      .select("org_id, role, timezone, organizations(name)")
      .eq("user_id", userId)
      .order("created_at", { ascending: true })
      .limit(1),
  ]);

  const membership = memberships?.[0];
  if (!profile || !membership) redirect("/no-access");

  const org = membership.organizations as unknown as { name: string } | null;

  return {
    userId,
    email: profile.email,
    fullName: profile.full_name,
    authProvider: profile.auth_provider,
    isSuperAdmin: profile.is_super_admin,
    orgId: membership.org_id,
    orgName: org?.name ?? "Organisation",
    role: membership.role as Role,
    timezone: membership.timezone,
  };
}

export function isAdmin(ctx: Pick<SessionContext, "role" | "isSuperAdmin">) {
  return ctx.role === "org_admin" || ctx.isSuperAdmin;
}

/** Use at the top of admin-only pages and server actions. */
export async function requireAdmin(): Promise<SessionContext> {
  const ctx = await getSessionContext();
  if (!isAdmin(ctx)) redirect("/dashboard?denied=1");
  return ctx;
}
