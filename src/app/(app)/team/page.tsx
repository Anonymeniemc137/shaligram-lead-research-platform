import type { Metadata } from "next";
import { UserPlus } from "lucide-react";
import { Flash } from "@/components/flash";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { changeRole, inviteMember, removeMember, revokeInvitation } from "./actions";

export const metadata: Metadata = { title: "Team" };

export default async function TeamPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctx = await requireAdmin();
  const supabase = await createClient();

  const [{ data: members }, { data: invites }] = await Promise.all([
    supabase
      .from("memberships")
      .select("id, user_id, role, timezone, created_at, profiles(full_name, email, auth_provider)")
      .eq("org_id", ctx.orgId)
      .order("created_at"),
    supabase
      .from("invitations")
      .select("id, email, role, created_at")
      .eq("org_id", ctx.orgId)
      .is("accepted_at", null)
      .is("revoked_at", null)
      .order("created_at", { ascending: false }),
  ]);

  return (
    <>
      <PageHeader title="Team" description="Invite BAs and admins. People sign in with the exact email you invite." />
      <Flash saved={sp.saved} error={sp.error} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-5">
          <Card>
            <CardHeader>
              <CardTitle>Members</CardTitle>
            </CardHeader>
            <Table>
              <THead>
                <TR>
                  <TH>Name</TH>
                  <TH>Sign-in</TH>
                  <TH>Role</TH>
                  <TH>Joined</TH>
                  <TH className="sr-only">Actions</TH>
                </TR>
              </THead>
              <TBody>
                {(members ?? []).map((m) => {
                  const p = m.profiles as unknown as { full_name: string | null; email: string; auth_provider: string | null } | null;
                  const self = m.user_id === ctx.userId;
                  return (
                    <TR key={m.id}>
                      <TD>
                        <p className="font-medium">
                          {p?.full_name ?? p?.email} {self ? <span className="text-xs text-muted-foreground">(you)</span> : null}
                        </p>
                        <p className="text-xs text-muted-foreground">{p?.email}</p>
                      </TD>
                      <TD className="text-muted-foreground">
                        {p?.auth_provider === "azure" ? "Microsoft 365" : p?.auth_provider === "google" ? "Google" : "—"}
                      </TD>
                      <TD>
                        <form action={changeRole} className="flex items-center gap-2">
                          <input type="hidden" name="id" value={m.id} />
                          <Select name="role" defaultValue={m.role} aria-label={`Role for ${p?.email}`} className="h-8 w-32">
                            <option value="ba">BA</option>
                            <option value="org_admin">Org admin</option>
                          </Select>
                          <Button type="submit" variant="ghost" size="sm">
                            Save
                          </Button>
                        </form>
                      </TD>
                      <TD className="text-muted-foreground">{formatDateTime(m.created_at, ctx.timezone)}</TD>
                      <TD className="text-right">
                        {!self ? (
                          <form action={removeMember}>
                            <input type="hidden" name="id" value={m.id} />
                            <Button type="submit" variant="ghost" size="sm" className="text-destructive">
                              Remove
                            </Button>
                          </form>
                        ) : null}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Pending invitations</CardTitle>
            </CardHeader>
            {invites?.length ? (
              <Table>
                <THead>
                  <TR>
                    <TH>Email</TH>
                    <TH>Role</TH>
                    <TH>Invited</TH>
                    <TH className="sr-only">Actions</TH>
                  </TR>
                </THead>
                <TBody>
                  {invites.map((inv) => (
                    <TR key={inv.id}>
                      <TD className="font-medium">{inv.email}</TD>
                      <TD>
                        <Badge tone={inv.role === "org_admin" ? "primary" : "neutral"}>{inv.role === "org_admin" ? "Org admin" : "BA"}</Badge>
                      </TD>
                      <TD className="text-muted-foreground">{formatDateTime(inv.created_at, ctx.timezone)}</TD>
                      <TD className="text-right">
                        <form action={revokeInvitation}>
                          <input type="hidden" name="id" value={inv.id} />
                          <Button type="submit" variant="ghost" size="sm">
                            Revoke
                          </Button>
                        </form>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            ) : (
              <CardContent className="text-sm text-muted-foreground">No pending invitations.</CardContent>
            )}
          </Card>
        </div>

        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Invite someone</CardTitle>
            <CardDescription>They become a member the first time they sign in.</CardDescription>
          </CardHeader>
          <CardContent>
            <form action={inviteMember} className="space-y-4">
              <Field label="Work email" htmlFor="invite-email" hint="Must match the Microsoft 365 or Google account they sign in with.">
                <Input id="invite-email" name="email" type="email" required autoComplete="off" />
              </Field>
              <Field label="Role" htmlFor="invite-role">
                <Select id="invite-role" name="role" defaultValue="ba">
                  <option value="ba">BA — sees only their own leads</option>
                  <option value="org_admin">Org admin — sees and edits everything</option>
                </Select>
              </Field>
              <Button type="submit" className="w-full">
                <UserPlus aria-hidden /> Add invitation
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
