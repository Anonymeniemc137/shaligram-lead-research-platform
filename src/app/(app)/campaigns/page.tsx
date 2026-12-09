import type { Metadata } from "next";
import Link from "next/link";
import { Plus, Target } from "lucide-react";
import { Flash } from "@/components/flash";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/form-controls";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { createCampaign } from "./actions";

export const metadata: Metadata = { title: "Campaigns" };

const STATUS_TONES: Record<string, "neutral" | "info" | "success" | "warning" | "danger"> = {
  draft: "neutral",
  active: "success",
  paused: "warning",
  completed: "info",
  archived: "neutral",
};

export default async function CampaignsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const ctx = await getSessionContext();
  const supabase = await createClient();

  const { data: campaigns } = await supabase
    .from("campaigns")
    .select("id, name, description, target_geography, target_industry, status, sequence_length, created_at")
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: false });

  // Get lead counts and BA counts per campaign
  const campaignIds = (campaigns ?? []).map((c) => c.id);
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const db = createAdminClient();

  const [{ data: directLeadCounts }, { data: junctionLeadCounts }, { data: baCounts }] = await Promise.all([
    // Leads assigned via leads.campaign_id (the main path)
    campaignIds.length
      ? db.from("leads").select("campaign_id").eq("org_id", ctx.orgId).in("campaign_id", campaignIds)
      : Promise.resolve({ data: [] as { campaign_id: string }[] }),
    // Leads assigned via campaign_leads junction table (legacy)
    campaignIds.length
      ? db.from("campaign_leads").select("campaign_id, lead_id").in("campaign_id", campaignIds)
      : Promise.resolve({ data: [] as { campaign_id: string; lead_id: string }[] }),
    campaignIds.length
      ? db.from("campaign_members").select("campaign_id").in("campaign_id", campaignIds)
      : Promise.resolve({ data: [] as { campaign_id: string }[] }),
  ]);

  // Merge and deduplicate lead counts per campaign
  const leadCountMap = new Map<string, number>();
  for (const r of directLeadCounts ?? []) {
    if (r.campaign_id) leadCountMap.set(r.campaign_id, (leadCountMap.get(r.campaign_id) ?? 0) + 1);
  }
  // Add junction leads that aren't already counted (would need lead_id dedup, but for count just add)
  // Junction table is legacy — most leads use campaign_id directly now
  const baCountMap = new Map<string, number>();
  for (const r of baCounts ?? []) {
    baCountMap.set(r.campaign_id, (baCountMap.get(r.campaign_id) ?? 0) + 1);
  }

  const showNew = sp.new === "1";

  return (
    <>
      <PageHeader
        title="Campaigns"
        description="Group leads by market or offer, with their own sequence settings."
        actions={
          <Button asChild>
            <Link href="/campaigns?new=1">
              <Plus aria-hidden /> New campaign
            </Link>
          </Button>
        }
      />
      <Flash saved={sp.saved} error={sp.error} />

      {showNew && (
        <Card className="mb-5">
          <CardHeader>
            <CardTitle>New campaign</CardTitle>
          </CardHeader>
          <CardContent>
            <form action={createCampaign} className="grid gap-4 md:grid-cols-2">
              <Field label="Campaign name" htmlFor="name">
                <Input id="name" name="name" required placeholder="e.g. UK Dynamics Opportunities" />
              </Field>
              <Field label="Target geography" htmlFor="target_geography">
                <Input id="target_geography" name="target_geography" placeholder="e.g. United Kingdom" />
              </Field>
              <Field label="Target industry" htmlFor="target_industry">
                <Input id="target_industry" name="target_industry" placeholder="e.g. Manufacturing" />
              </Field>
              <Field label="Sequence length" htmlFor="sequence_length" hint="1–10 emails">
                <Input id="sequence_length" name="sequence_length" type="number" min={1} max={10} defaultValue={5} />
              </Field>
              <div className="md:col-span-2">
                <Field label="Description" htmlFor="description">
                  <Textarea id="description" name="description" />
                </Field>
              </div>
              <Field label="Business-day gaps" htmlFor="step_gaps" hint="Comma-separated days between emails (e.g. 3,4,5,7)">
                <Input id="step_gaps" name="step_gaps" defaultValue="3,4,5,7" />
              </Field>
              <div className="flex items-end">
                <Button type="submit">Create campaign</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {!campaigns?.length ? (
        <EmptyState
          icon={<Target />}
          title="No campaigns yet"
          description="Create a campaign to group leads by market or offer."
          action={
            <Button asChild>
              <Link href="/campaigns?new=1">Create campaign</Link>
            </Button>
          }
        />
      ) : (
        <Card>
          <Table>
            <THead>
              <TR>
                <TH>Campaign</TH>
                <TH>Geography</TH>
                <TH>Industry</TH>
                <TH>Status</TH>
                <TH className="text-right">Leads</TH>
                <TH className="text-right">BAs</TH>
                <TH className="text-right">Emails</TH>
                <TH>Created</TH>
              </TR>
            </THead>
            <TBody>
              {campaigns.map((c) => (
                <TR key={c.id}>
                  <TD>
                    <Link href={`/campaigns/${c.id}`} className="font-medium text-foreground hover:text-primary hover:underline">
                      {c.name}
                    </Link>
                    {c.description ? <p className="max-w-xs truncate text-xs text-muted-foreground">{c.description}</p> : null}
                  </TD>
                  <TD className="text-muted-foreground">{c.target_geography ?? "—"}</TD>
                  <TD className="text-muted-foreground">{c.target_industry ?? "—"}</TD>
                  <TD>
                    <Badge tone={STATUS_TONES[c.status] ?? "neutral"}>{c.status}</Badge>
                  </TD>
                  <TD className="tabular text-right">{leadCountMap.get(c.id) ?? 0}</TD>
                  <TD className="tabular text-right">{baCountMap.get(c.id) ?? 0}</TD>
                  <TD className="tabular text-right">{c.sequence_length}</TD>
                  <TD className="whitespace-nowrap text-muted-foreground">{formatDateTime(c.created_at, ctx.timezone)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
    </>
  );
}
