import type { Metadata } from "next";
import { Mail, Plus, Trash2 } from "lucide-react";
import { Flash } from "@/components/flash";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { addApolloAccount, removeApolloAccount, saveMyName, toggleApolloAccount } from "./actions";

export const metadata: Metadata = { title: "My account" };

export default async function AccountPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctx = await getSessionContext();
  const supabase = await createClient();

  // Load the BA's Apollo sending accounts
  const { data: apolloAccounts } = await supabase
    .from("ba_apollo_accounts")
    .select("id, apollo_email_account_id, sending_name, sender_email, emails_sent_today, daily_limit, is_active, last_reset_at")
    .eq("user_id", ctx.userId)
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: true });

  const accounts = apolloAccounts ?? [];

  return (
    <>
      <PageHeader
        title="My account"
        description="Personal settings that apply to your outreach."
      />
      <Flash saved={sp.saved} error={sp.error} />

      <div className="max-w-3xl space-y-5">
        {/* Profile */}
        <Card>
          <CardHeader><CardTitle>Profile</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <form action={saveMyName} className="flex items-end gap-3">
              <Field label="Full name" htmlFor="full_name">
                <Input id="full_name" name="full_name" defaultValue={ctx.fullName ?? ""} placeholder="Your full name" />
              </Field>
              <Button type="submit" variant="secondary" size="sm">Save</Button>
            </form>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Email</span>
                <span className="font-medium">{ctx.email}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Role</span>
                <span className="font-medium">{ctx.role === "org_admin" ? "Admin" : "BA"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Organisation</span>
                <span className="font-medium">{ctx.orgName}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Apollo sending accounts */}
        <Card>
          <CardHeader>
            <CardTitle>Apollo sending accounts</CardTitle>
            <CardDescription>
              Add up to 10 Apollo email accounts. Each account sends a maximum of 50 emails/day.
              Follow-up emails always use the same account that sent the first email.
              Find account IDs in Apollo → Settings → Email Accounts.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {accounts.length > 0 && (
              <Table>
                <THead>
                  <TR>
                    <TH>Sending name</TH>
                    <TH>Email</TH>
                    <TH>Apollo ID</TH>
                    <TH className="text-right">Sent today</TH>
                    <TH>Status</TH>
                    <TH />
                  </TR>
                </THead>
                <TBody>
                  {accounts.map((a) => (
                    <TR key={a.id}>
                      <TD className="font-medium">{a.sending_name}</TD>
                      <TD className="text-muted-foreground">{a.sender_email}</TD>
                      <TD className="font-mono text-xs text-muted-foreground">{a.apollo_email_account_id.slice(0, 12)}…</TD>
                      <TD className="tabular text-right">{a.emails_sent_today}/{a.daily_limit}</TD>
                      <TD>
                        <form action={toggleApolloAccount}>
                          <input type="hidden" name="account_id" value={a.id} />
                          <input type="hidden" name="is_active" value={String(!a.is_active)} />
                          <button type="submit">
                            <Badge tone={a.is_active ? "success" : "neutral"}>
                              {a.is_active ? "Active" : "Paused"}
                            </Badge>
                          </button>
                        </form>
                      </TD>
                      <TD>
                        <form action={removeApolloAccount}>
                          <input type="hidden" name="account_id" value={a.id} />
                          <Button type="submit" variant="ghost" size="sm" className="text-destructive hover:text-destructive">
                            <Trash2 className="size-3.5" />
                          </Button>
                        </form>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}

            {accounts.length < 10 && (
              <form action={addApolloAccount} className="rounded-lg border border-dashed border-border p-4">
                <p className="mb-3 flex items-center gap-2 text-sm font-medium text-foreground">
                  <Plus className="size-4" /> Add Apollo account
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Field label="Sending name" htmlFor="sending_name">
                    <Input id="sending_name" name="sending_name" placeholder="Mihir Dave" required />
                  </Field>
                  <Field label="Sender email" htmlFor="sender_email">
                    <Input id="sender_email" name="sender_email" type="email" placeholder="mihir@shaligram.io" required />
                  </Field>
                  <Field label="Apollo email account ID" htmlFor="apollo_id">
                    <Input id="apollo_id" name="apollo_id" placeholder="6633baaece5fbd…" required />
                  </Field>
                </div>
                <Button type="submit" size="sm" className="mt-3">
                  <Mail className="size-3.5" /> Add account
                </Button>
              </form>
            )}

            {accounts.length === 0 && (
              <p className="text-sm text-muted-foreground">
                No Apollo accounts configured yet. Add one above to start sending emails.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
