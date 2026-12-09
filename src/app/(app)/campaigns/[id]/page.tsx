import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, UserPlus, XCircle } from "lucide-react";
import { Flash } from "@/components/flash";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { getSessionContext, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { updateCampaign, saveCampaignPrompt } from "../actions";

export const metadata: Metadata = { title: "Campaign" };

const TABS = [
  { key: "leads", label: "Leads" },
  { key: "bas", label: "Assigned BAs" },
  { key: "prompts", label: "Email prompts" },
  { key: "settings", label: "Settings" },
] as const;

const LEAD_STATUS_TONES: Record<string, "neutral" | "info" | "success" | "warning" | "danger"> = {
  added: "neutral", drafted: "info", pending_approval: "warning", approved: "success",
  scheduled: "info", sending: "info", replied: "success", bounced: "danger",
  unsubscribed: "danger", completed: "success", failed: "danger", paused: "warning",
};

export default async function CampaignDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const tab = (typeof sp.tab === "string" ? sp.tab : "leads") as (typeof TABS)[number]["key"];
  const spFlat = Object.fromEntries(
    Object.entries(sp).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]),
  ) as Record<string, string | undefined>;

  const ctx = await getSessionContext();
  const supabase = await createClient();

  const { data: campaign } = await supabase
    .from("campaigns")
    .select("*")
    .eq("id", id)
    .single();
  if (!campaign) notFound();

  // Load leads assigned to this campaign (via leads.campaign_id)
  // Use admin client to bypass RLS — org admin should see all leads in their org
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const adminDb = createAdminClient();

  const { data: directLeads, error: directErr } = await adminDb
    .from("leads")
    .select("id, first_name, last_name, email, company_name, research_status, opportunity_score, created_at")
    .eq("org_id", ctx.orgId)
    .eq("campaign_id", id)
    .order("created_at", { ascending: false });
  if (directErr) console.error("[campaign] directLeads error:", directErr.message);
  console.log("[campaign]", id, "directLeads count:", directLeads?.length ?? 0);

  // Also load leads from the campaign_leads junction table (legacy/manual adds)
  const { data: junctionLeads, error: junctionErr } = await adminDb
    .from("campaign_leads")
    .select("id, status, added_at, lead:leads(id, first_name, last_name, email, company_name, research_status, opportunity_score)")
    .eq("campaign_id", id)
    .order("added_at", { ascending: false });
  if (junctionErr) console.error("[campaign] junctionLeads error:", junctionErr.message);
  console.log("[campaign]", id, "junctionLeads count:", junctionLeads?.length ?? 0);

  // Merge: direct leads + junction leads (deduplicated)
  const directLeadIds = new Set((directLeads ?? []).map((l) => l.id));
  const campaignLeads = [
    ...(directLeads ?? []).map((l) => ({
      id: l.id,
      status: l.research_status,
      added_at: l.created_at,
      lead: l,
      source: "direct" as const,
    })),
    ...(junctionLeads ?? [])
      .filter((cl) => {
        const lead = cl.lead as unknown as { id: string } | null;
        return lead && !directLeadIds.has(lead.id);
      })
      .map((cl) => ({
        id: cl.id,
        status: cl.status,
        added_at: cl.added_at,
        lead: cl.lead as unknown as { id: string; first_name: string | null; last_name: string | null; email: string; company_name: string; research_status: string; opportunity_score: number | null },
        source: "junction" as const,
      })),
  ];

  // Load assigned BAs
  const { data: members } = await supabase
    .from("campaign_members")
    .select("user_id, profile:profiles!campaign_members_user_id_fkey(full_name, email)")
    .eq("campaign_id", id);

  // Load campaign email prompt
  const { data: campaignPrompt } = await supabase
    .from("campaign_email_prompts")
    .select("id, prompt_text, updated_at")
    .eq("campaign_id", id)
    .eq("prompt_name", "default")
    .limit(1);

  // Load master prompt for reference
  const { data: masterPrompt } = await adminDb
    .from("campaign_email_prompts")
    .select("id, prompt_text")
    .eq("org_id", ctx.orgId)
    .is("campaign_id", null)
    .eq("prompt_name", "default")
    .limit(1);

  // Load all org members for the assign dropdown
  const { data: orgMembers } = isAdmin(ctx)
    ? await supabase.from("memberships").select("user_id, profiles(full_name, email)").eq("org_id", ctx.orgId)
    : { data: null };

  const assignedIds = new Set((members ?? []).map((m) => m.user_id));
  const unassignedMembers = (orgMembers ?? []).filter((m) => !assignedIds.has(m.user_id));

  return (
    <>
      <Link href="/campaigns" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft aria-hidden className="size-4" /> Campaigns
      </Link>
      <PageHeader
        title={campaign.name}
        description={[campaign.target_geography, campaign.target_industry].filter(Boolean).join(" · ") || campaign.description || undefined}
        actions={
          <Badge tone={campaign.status === "active" ? "success" : campaign.status === "paused" ? "warning" : "neutral"}>
            {campaign.status}
          </Badge>
        }
      />
      <Flash saved={spFlat.saved} error={spFlat.error} />

      <nav aria-label="Campaign sections" className="mb-5 flex gap-1 border-b border-border">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/campaigns/${id}?tab=${t.key}`}
            aria-current={tab === t.key ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm transition-colors duration-150",
              tab === t.key
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === "leads" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">{campaignLeads.length} lead{campaignLeads.length !== 1 ? "s" : ""} in this campaign</p>
          </div>
          {campaignLeads.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-card px-6 py-14 text-center">
              <p className="text-sm font-semibold text-foreground">No leads in this campaign</p>
              <p className="mt-1 text-sm text-muted-foreground">Go to the Leads page, select leads, and add them to a campaign.</p>
            </div>
          ) : (
            <Card>
              <Table>
                <THead>
                  <TR>
                    <TH>Contact</TH>
                    <TH>Company</TH>
                    <TH>Research</TH>
                    <TH className="text-right">Score</TH>
                    <TH>Campaign status</TH>
                    <TH>Added</TH>
                    <TH />
                  </TR>
                </THead>
                <TBody>
                  {campaignLeads.map((cl) => {
                    const lead = cl.lead as { id: string; first_name: string | null; last_name: string | null; email: string; company_name: string; research_status: string; opportunity_score: number | null } | null;
                    if (!lead) return null;
                    const name = [lead.first_name, lead.last_name].filter(Boolean).join(" ") || lead.email;
                    return (
                      <TR key={cl.id}>
                        <TD>
                          <Link href={`/leads/${lead.id}`} className="font-medium text-foreground hover:text-primary hover:underline">
                            {name}
                          </Link>
                        </TD>
                        <TD className="text-muted-foreground">{lead.company_name}</TD>
                        <TD>
                          <Badge tone={lead.research_status === "research_completed" ? "success" : "neutral"}>
                            {lead.research_status.replace(/_/g, " ")}
                          </Badge>
                        </TD>
                        <TD className="tabular text-right">{lead.opportunity_score ?? "—"}</TD>
                        <TD>
                          <Badge tone={LEAD_STATUS_TONES[cl.status] ?? "neutral"}>{cl.status.replace(/_/g, " ")}</Badge>
                        </TD>
                        <TD className="whitespace-nowrap text-muted-foreground">{formatDateTime(cl.added_at, ctx.timezone)}</TD>
                        <TD>
                          <form action={async (fd: FormData) => { "use server"; const { removeLeadFromCampaign: rm } = await import("../actions"); await rm(fd); }}>
                            <input type="hidden" name="id" value={cl.id} />
                            <input type="hidden" name="campaign_id" value={id} />
                            <Button type="submit" variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive">
                              <XCircle className="size-3.5" />
                            </Button>
                          </form>
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </Card>
          )}
        </div>
      ) : tab === "bas" ? (
        <div className="space-y-4">
          {(members ?? []).length > 0 && (
            <Card>
              <Table>
                <THead>
                  <TR>
                    <TH>BA</TH>
                    <TH>Email</TH>
                    <TH />
                  </TR>
                </THead>
                <TBody>
                  {(members ?? []).map((m) => {
                    const p = m.profile as unknown as { full_name: string | null; email: string } | null;
                    return (
                      <TR key={m.user_id}>
                        <TD className="font-medium">{p?.full_name ?? "—"}</TD>
                        <TD className="text-muted-foreground">{p?.email}</TD>
                        <TD>
                          <form action={async (fd: FormData) => { "use server"; const { removeBA: rm } = await import("../actions"); await rm(fd); }}>
                            <input type="hidden" name="campaign_id" value={id} />
                            <input type="hidden" name="user_id" value={m.user_id} />
                            <Button type="submit" variant="ghost" size="sm" className="text-muted-foreground hover:text-destructive">
                              Remove
                            </Button>
                          </form>
                        </TD>
                      </TR>
                    );
                  })}
                </TBody>
              </Table>
            </Card>
          )}
          {isAdmin(ctx) && unassignedMembers.length > 0 && (
            <Card>
              <CardHeader><CardTitle>Assign a BA</CardTitle></CardHeader>
              <CardContent>
                <form action={async (fd: FormData) => { "use server"; const { assignBA: a } = await import("../actions"); await a(fd); }} className="flex items-end gap-3">
                  <input type="hidden" name="campaign_id" value={id} />
                  <Field label="BA" htmlFor="user_id">
                    <Select id="user_id" name="user_id" required>
                      <option value="">Select a BA</option>
                      {unassignedMembers.map((m) => {
                        const p = m.profiles as unknown as { full_name: string | null; email: string } | null;
                        return <option key={m.user_id} value={m.user_id}>{p?.full_name ?? p?.email}</option>;
                      })}
                    </Select>
                  </Field>
                  <Button type="submit"><UserPlus className="size-3.5" /> Assign</Button>
                </form>
              </CardContent>
            </Card>
          )}
        </div>
      ) : tab === "prompts" ? (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Email prompt for this campaign</CardTitle>
              <CardDescription>
                Customize the email generation prompt for this campaign. When leads in this campaign get emails drafted,
                this prompt is used instead of the master prompt. Leave blank to use the master prompt.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form action={saveCampaignPrompt} className="space-y-3">
                <input type="hidden" name="campaign_id" value={id} />
                <input type="hidden" name="prompt_name" value="default" />
                <textarea
                  name="prompt_text"
                  rows={12}
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  defaultValue={campaignPrompt?.[0]?.prompt_text ?? ""}
                  placeholder="Enter custom email generation instructions for this campaign…"
                />
                <div className="flex items-center gap-3">
                  <Button type="submit" size="sm">Save prompt</Button>
                  {campaignPrompt?.[0] && (
                    <span className="text-xs text-muted-foreground">
                      Last updated: {new Date(campaignPrompt[0].updated_at).toLocaleString()}
                    </span>
                  )}
                </div>
              </form>
            </CardContent>
          </Card>

          {masterPrompt?.[0] && (
            <Card>
              <CardHeader>
                <CardTitle>Master prompt (reference)</CardTitle>
                <CardDescription>This is the org-wide default prompt. Admin can edit it in Settings → Email prompts.</CardDescription>
              </CardHeader>
              <CardContent>
                <pre className="max-h-64 overflow-auto rounded-md bg-muted p-3 text-xs text-muted-foreground whitespace-pre-wrap">{masterPrompt[0].prompt_text}</pre>
              </CardContent>
            </Card>
          )}
        </div>
      ) : tab === "settings" ? (
        <Card>
          <CardHeader><CardTitle>Campaign settings</CardTitle></CardHeader>
          <CardContent>
            <form action={updateCampaign} className="grid gap-4 md:grid-cols-2">
              <input type="hidden" name="id" value={id} />
              <Field label="Campaign name" htmlFor="name">
                <Input id="name" name="name" required defaultValue={campaign.name} />
              </Field>
              <Field label="Status" htmlFor="status">
                <Select id="status" name="status" defaultValue={campaign.status}>
                  <option value="draft">Draft</option>
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                  <option value="completed">Completed</option>
                  <option value="archived">Archived</option>
                </Select>
              </Field>
              <Field label="Target geography" htmlFor="target_geography">
                <Input id="target_geography" name="target_geography" defaultValue={campaign.target_geography ?? ""} />
              </Field>
              <Field label="Target industry" htmlFor="target_industry">
                <Input id="target_industry" name="target_industry" defaultValue={campaign.target_industry ?? ""} />
              </Field>
              <Field label="Category" htmlFor="category" hint="Matches case studies with the same category for context.">
                <Input id="category" name="category" defaultValue={campaign.category ?? ""} placeholder="e.g. Web Development, Mobile, AI/ML" />
              </Field>
              <Field label="Sequence length" htmlFor="sequence_length" hint="1–10 emails">
                <Input id="sequence_length" name="sequence_length" type="number" min={1} max={10} defaultValue={campaign.sequence_length} />
              </Field>
              <Field label="Business-day gaps" htmlFor="step_gaps" hint="Comma-separated">
                <Input id="step_gaps" name="step_gaps" defaultValue={(campaign.step_gaps_business_days ?? []).join(",")} />
              </Field>
              <div className="md:col-span-2">
                <Field label="Description" htmlFor="description">
                  <Textarea id="description" name="description" defaultValue={campaign.description ?? ""} />
                </Field>
              </div>
              <div className="md:col-span-2 flex justify-end">
                <Button type="submit">Save settings</Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
