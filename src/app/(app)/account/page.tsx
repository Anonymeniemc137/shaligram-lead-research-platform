import type { Metadata } from "next";
import { Flash } from "@/components/flash";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { saveMyApolloAccount, saveMyName } from "./actions";

export const metadata: Metadata = { title: "My account" };

export default async function AccountPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctx = await getSessionContext();
  const supabase = await createClient();

  // Load the user's membership to get their Apollo email account ID
  const { data: membership } = await supabase
    .from("memberships")
    .select("apollo_email_account_id")
    .eq("user_id", ctx.userId)
    .eq("org_id", ctx.orgId)
    .single();

  return (
    <>
      <PageHeader
        title="My account"
        description="Personal settings that apply to your outreach."
      />
      <Flash saved={sp.saved} error={sp.error} />

      <div className="max-w-2xl space-y-5">
        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
          </CardHeader>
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

        <Card>
          <CardHeader>
            <CardTitle>My Apollo sending account</CardTitle>
            <CardDescription>
              Set your personal Apollo email account ID. When you push sequences to Apollo, emails will be sent from this account.
              Each BA can send from a different Apollo email account. Find your account ID in Apollo → Settings → Email Accounts.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={saveMyApolloAccount} className="space-y-3">
              <Field label="Apollo email account ID" htmlFor="apollo_email_account_id">
                <Input
                  id="apollo_email_account_id"
                  name="apollo_email_account_id"
                  defaultValue={membership?.apollo_email_account_id ?? ""}
                  placeholder="e.g. 6633baaece5fbd01c791d7ca"
                />
              </Field>
              <Button type="submit" variant="secondary" size="sm">Save</Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
