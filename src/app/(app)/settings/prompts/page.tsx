import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Flash } from "@/components/flash";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { getSessionContext, isAdmin, requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { saveCampaignPrompt } from "@/app/(app)/campaigns/actions";

export const metadata: Metadata = { title: "Email prompts" };

const DEFAULT_MASTER_PROMPT = `You are a B2B cold outreach email writer.

## Instructions
Generate a 5-email cold outreach sequence. Return exactly 6 email objects (2 versions of email 1 + 4 follow-ups).

### Email 1 — Two Versions
- Version A: Focus on a specific technology challenge or business problem.
- Version B: Focus on a growth opportunity or relevant case study.

### Follow-up Emails
| Step | Day | Purpose |
|------|-----|---------|
| 2    | 4   | Relevant case study |
| 3    | 8   | Quick-win recommendation |
| 4    | 13  | Low-risk pilot proposal |
| 5    | 20  | Polite final follow-up |

Each follow-up must reference the previous email naturally and introduce a different reason to respond.

## Rules
- Keep subject lines under 60 characters
- Each email body: 80–150 words
- Never invent case study details
- Use the prospect's first name
- Professional B2B tone, no generic AI language`;

export default async function PromptsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctx = await getSessionContext();
  const admin = isAdmin(ctx);
  if (!admin) requireAdmin();
  const supabase = await createClient();

  // Load master prompt
  const { data: masterPrompts } = await supabase
    .from("campaign_email_prompts")
    .select("id, prompt_name, prompt_text, updated_at")
    .eq("org_id", ctx.orgId)
    .is("campaign_id", null)
    .order("prompt_name");

  const masterPrompt = masterPrompts?.find((p) => p.prompt_name === "default");

  // Load all campaign prompts for overview
  const { data: campaignPrompts } = await supabase
    .from("campaign_email_prompts")
    .select("id, campaign_id, prompt_name, prompt_text, updated_at, campaign:campaigns(name)")
    .eq("org_id", ctx.orgId)
    .not("campaign_id", "is", null)
    .order("updated_at", { ascending: false });

  return (
    <>
      <Link href="/settings" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft aria-hidden className="size-4" /> Settings
      </Link>
      <PageHeader
        title="Email prompts"
        description="Configure the master email generation prompt and view campaign-specific overrides."
      />
      <Flash saved={sp.saved} error={sp.error} />

      <div className="space-y-6">
        {/* Master prompt */}
        <Card>
          <CardHeader>
            <CardTitle>Master email prompt</CardTitle>
            <CardDescription>
              This is the default prompt used when generating outreach emails. Campaigns without their own prompt use this one.
              The prompt receives the prospect data, research signals, and case studies as context automatically.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={saveCampaignPrompt} className="space-y-3">
              <input type="hidden" name="campaign_id" value="" />
              <input type="hidden" name="prompt_name" value="default" />
              <textarea
                name="prompt_text"
                rows={16}
                className="w-full rounded-md border border-border bg-background px-3 py-2 font-mono text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                defaultValue={masterPrompt?.prompt_text ?? DEFAULT_MASTER_PROMPT}
              />
              <div className="flex items-center gap-3">
                <Button type="submit" size="sm">Save master prompt</Button>
                {masterPrompt?.updated_at && (
                  <span className="text-xs text-muted-foreground">
                    Last updated: {new Date(masterPrompt.updated_at).toLocaleString()}
                  </span>
                )}
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Campaign-specific prompts overview */}
        {(campaignPrompts?.length ?? 0) > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Campaign-specific prompts</CardTitle>
              <CardDescription>These campaigns have custom email prompts that override the master prompt.</CardDescription>
            </CardHeader>
            <Table>
              <THead>
                <TR><TH>Campaign</TH><TH>Last updated</TH><TH>Preview</TH><TH /></TR>
              </THead>
              <TBody>
                {(campaignPrompts ?? []).map((cp) => {
                  const campaign = cp.campaign as unknown as { name: string } | null;
                  return (
                    <TR key={cp.id}>
                      <TD className="font-medium">
                        <Link href={`/campaigns/${cp.campaign_id}?tab=prompts`} className="text-primary hover:underline">
                          {campaign?.name ?? cp.campaign_id}
                        </Link>
                      </TD>
                      <TD className="text-muted-foreground">{new Date(cp.updated_at).toLocaleString()}</TD>
                      <TD className="max-w-xs truncate text-muted-foreground">{cp.prompt_text.slice(0, 80)}…</TD>
                      <TD>
                        <Button asChild variant="ghost" size="sm">
                          <Link href={`/campaigns/${cp.campaign_id}?tab=prompts`}>Edit</Link>
                        </Button>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </Card>
        )}
      </div>
    </>
  );
}
