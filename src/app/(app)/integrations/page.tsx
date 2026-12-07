import type { Metadata } from "next";
import { CheckCircle2, CircleDashed } from "lucide-react";
import { Flash } from "@/components/flash";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { removeSecret, saveSecrets } from "./actions";

export const metadata: Metadata = { title: "API & integrations" };

function KeyStatus({ set }: { set: boolean }) {
  return set ? (
    <Badge tone="success">
      <CheckCircle2 aria-hidden className="size-3" /> Saved
    </Badge>
  ) : (
    <Badge tone="neutral">
      <CircleDashed aria-hidden className="size-3" /> Not set
    </Badge>
  );
}

function daysUntil(date: string | null) {
  if (!date) return null;
  return Math.ceil((new Date(`${date}T00:00:00Z`).getTime() - Date.now()) / 86_400_000);
}

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctx = await requireAdmin();
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_org_secret_status", { p_org: ctx.orgId });
  const status = (data as { has_anthropic_key: boolean; has_apollo_key: boolean; ms_client_secret_expires_on: string | null; apollo_email_account_id: string | null }[] | null)?.[0];
  const msDays = daysUntil(status?.ms_client_secret_expires_on ?? null);

  return (
    <>
      <PageHeader
        title="API & integrations"
        description="Keys are encrypted before they are stored, never sent to the browser, and can’t be viewed after saving."
      />
      <Flash saved={sp.saved} error={sp.error} />

      {msDays !== null && msDays <= 30 ? (
        <p role="alert" className="mb-4 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
          The Microsoft Entra client secret {msDays <= 0 ? "has expired" : `expires in ${msDays} day${msDays === 1 ? "" : "s"}`}. When it
          expires, every Microsoft mailbox stops sending. Create a new secret in Entra and update the server settings.
        </p>
      ) : null}

      <form action={saveSecrets} className="space-y-5">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Anthropic (Claude)</CardTitle>
              <KeyStatus set={Boolean(status?.has_anthropic_key)} />
            </div>
            <CardDescription>Used for research, scoring explanations, case study matching and email writing.</CardDescription>
          </CardHeader>
          <CardContent>
            <Field label="API key" htmlFor="anthropic_api_key" hint="From the Claude Console. Leave empty to keep the current key. The key is tested before saving.">
              <Input id="anthropic_api_key" name="anthropic_api_key" type="password" autoComplete="off" placeholder="sk-ant-…" />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Apollo</CardTitle>
              <KeyStatus set={Boolean(status?.has_apollo_key)} />
            </div>
            <CardDescription>Used for hiring signals (job postings). Each page of job postings uses 1 Apollo credit.</CardDescription>
          </CardHeader>
          <CardContent>
            <Field label="API key" htmlFor="apollo_api_key" hint="Leave empty to keep the current key.">
              <Input id="apollo_api_key" name="apollo_api_key" type="password" autoComplete="off" />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Microsoft Entra app</CardTitle>
            <CardDescription>
              The app registration that lets BAs sign in and send from their Microsoft 365 mailbox. The client ID and secret are
              server settings; record the secret’s expiry here so admins are warned 30, 7 and 1 days before it lapses.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Field label="Client secret expires on" htmlFor="ms_client_secret_expires_on">
              <Input
                id="ms_client_secret_expires_on"
                name="ms_client_secret_expires_on"
                type="date"
                defaultValue={status?.ms_client_secret_expires_on ?? ""}
                className="max-w-56"
              />
            </Field>
          </CardContent>
        </Card>

        <div className="flex justify-end">
          <Button type="submit">Save</Button>
        </div>
      </form>

      <div className="mt-5 flex flex-wrap gap-2">
        {status?.has_anthropic_key ? (
          <form action={removeSecret}>
            <input type="hidden" name="which" value="anthropic_api_key_enc" />
            <Button type="submit" variant="ghost" size="sm" className="text-destructive">
              Remove Anthropic key
            </Button>
          </form>
        ) : null}
        {status?.has_apollo_key ? (
          <form action={removeSecret}>
            <input type="hidden" name="which" value="apollo_api_key_enc" />
            <Button type="submit" variant="ghost" size="sm" className="text-destructive">
              Remove Apollo key
            </Button>
          </form>
        ) : null}
      </div>

      <Card className="mt-6">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle>Apollo sending account</CardTitle>
            {status?.apollo_email_account_id ? (
              <Badge tone="success">
                <CheckCircle2 aria-hidden className="size-3" /> Connected
              </Badge>
            ) : (
              <Badge tone="neutral">
                <CircleDashed aria-hidden className="size-3" /> Not configured
              </Badge>
            )}
          </div>
          <CardDescription>
            The Apollo email account used to send outreach. After saving the Apollo API key above, go to Apollo → Settings → Email Accounts
            to find the email account ID of the mailbox you want to send from.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {status?.apollo_email_account_id ? (
            <div className="space-y-3">
              <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/30 px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-foreground">Account ID</p>
                  <p className="font-mono text-xs text-muted-foreground">{status.apollo_email_account_id}</p>
                </div>
              </div>
              <div className="flex gap-2">
                <form action={saveSecrets} className="flex gap-2">
                  <Input name="apollo_email_account_id" autoComplete="off" placeholder="New account ID" className="w-72" />
                  <Button type="submit" variant="secondary" size="sm">Update</Button>
                </form>
                <form action={removeSecret}>
                  <input type="hidden" name="which" value="apollo_email_account_id" />
                  <Button type="submit" variant="ghost" size="sm" className="text-destructive">Remove</Button>
                </form>
              </div>
            </div>
          ) : (
            <form action={saveSecrets}>
              <Field label="Apollo email account ID" htmlFor="apollo_email_account_id" hint="From Apollo → Settings → Email Accounts. Required before pushing sequences to Apollo.">
                <Input id="apollo_email_account_id" name="apollo_email_account_id" autoComplete="off" placeholder="e.g. 6633baaece5fbd01c791d7ca" />
              </Field>
              <div className="mt-3">
                <Button type="submit" variant="secondary" size="sm">Save account ID</Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </>
  );
}
