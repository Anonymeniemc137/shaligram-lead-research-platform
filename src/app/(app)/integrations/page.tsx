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

export default async function IntegrationsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctx = await requireAdmin();
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_org_secret_status", { p_org: ctx.orgId });
  const status = (data as { has_anthropic_key: boolean; has_apollo_key: boolean }[] | null)?.[0];

  return (
    <>
      <PageHeader
        title="API & integrations"
        description="Keys are encrypted before they are stored, never sent to the browser, and can’t be viewed after saving."
      />
      <Flash saved={sp.saved} error={sp.error} />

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
        <CardContent className="py-4">
          <p className="text-sm text-muted-foreground">
            Apollo sending accounts are now managed per BA in <a href="/account" className="text-primary hover:underline">My Account</a>.
            Each BA can configure up to 10 sending accounts with daily limits.
          </p>
        </CardContent>
      </Card>
    </>
  );
}
