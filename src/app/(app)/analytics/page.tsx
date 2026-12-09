import type { Metadata } from "next";
import Link from "next/link";
import { Download } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/form-controls";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ResearchStatusBadge, RESEARCH_STATUS_OPTIONS, CampaignStatusBadge } from "@/components/status-badge";
import { MetricCard, DonutChart, FunnelChart, HorizontalBarChart } from "@/components/charts";
import { getSessionContext, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { syncEngagement } from "@/app/(app)/emails/apollo-actions";
import { syncApolloInBackground } from "@/lib/apollo-sync-background";

export const metadata: Metadata = { title: "Analytics" };

// Statuses that mean "not yet researched" — everything else counts as researched
const PRE_RESEARCH = new Set(["new", "queued", "researching"]);

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="tabular mt-1 text-2xl font-semibold text-foreground">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function Ratio({ label, value }: { label: string; value: string }) {
  return (
    <div className="text-center">
      <p className="tabular text-lg font-semibold text-foreground">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

function pct(num: number, den: number): string {
  if (den === 0) return "—";
  return `${((num / den) * 100).toFixed(1)}%`;
}

export default async function AnalyticsPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const ctx = await getSessionContext();
  const admin = isAdmin(ctx);
  const supabase = await createClient();
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const db = createAdminClient(); // bypass RLS for reliable counts

  // Fire-and-forget: sync Apollo engagement data
  syncApolloInBackground(ctx.orgId);

  // Filters
  const countryFilter = one(sp.country);
  const industryFilter = one(sp.industry);
  const statusFilter = one(sp.status);
  const campaignFilter = one(sp.campaign);
  const baFilter = admin ? one(sp.ba) : "";

  // Helper to build event count query — uses admin client for reliability
  const eventCount = (type: string, excludeBots = false) => {
    let q = db
      .from("engagement_events")
      .select("id", { count: "exact", head: true })
      .eq("org_id", ctx.orgId)
      .eq("event_type", type);
    if (excludeBots) q = q.eq("is_bot", false);
    if (campaignFilter) q = q.eq("campaign_id", campaignFilter);
    return q;
  };

  // Run ALL queries in parallel instead of sequentially
  const [
    pipelineRes,
    sentRes,
    deliveredRes,
    openedRes,
    clickedRes,
    repliedRes,
    positiveRes,
    bouncedRes,
    unsubRes,
    meetingRes,
    contactedRes,
    scheduledRes,
    campaignsRes,
    highPriorityRes,
    allCampaignsRes,
    allMembersRes,
    conversionRes,
  ] = await Promise.all([
    // All leads — single source of truth for pipeline counts
    db.from("leads").select("research_status, opportunity_score").eq("org_id", ctx.orgId),
    eventCount("sent"),
    eventCount("delivered"),
    eventCount("opened", true),
    eventCount("clicked", true),
    eventCount("replied"),
    eventCount("positive_reply"),
    eventCount("bounced"),
    eventCount("unsubscribed"),
    eventCount("meeting_booked"),
    db.from("engagement_events").select("lead_id").eq("org_id", ctx.orgId).eq("event_type", "sent"),
    db.from("sequence_emails").select("id", { count: "exact", head: true }).eq("org_id", ctx.orgId).eq("status", "scheduled"),
    db.from("campaigns").select("id, name, status").eq("org_id", ctx.orgId).order("created_at", { ascending: false }).limit(20),
    db.from("leads").select("id, first_name, last_name, email, company_name, opportunity_score, research_status, manual_priority").eq("org_id", ctx.orgId).eq("priority", "high").order("opportunity_score", { ascending: false }).limit(10),
    db.from("campaigns").select("id, name").eq("org_id", ctx.orgId),
    admin ? db.from("memberships").select("user_id, profiles(full_name, email)").eq("org_id", ctx.orgId) : Promise.resolve({ data: null }),
    db.from("conversion_events").select("event_type").eq("org_id", ctx.orgId),
  ]);

  // Compute all lead counts from pipeline data
  const allLeads = pipelineRes.data ?? [];
  const totalLeads = allLeads.length;

  const pipeline = new Map<string, number>();
  let researchedCount = 0;
  const scores: number[] = [];

  for (const l of allLeads) {
    const s = l.research_status as string;
    pipeline.set(s, (pipeline.get(s) ?? 0) + 1);
    // "Researched" = any lead past the research stage (not new/queued/researching/failed)
    if (!PRE_RESEARCH.has(s) && s !== "failed") researchedCount++;
    if (l.opportunity_score != null) scores.push(l.opportunity_score as number);
  }

  const avgScore = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;

  const sentCount = sentRes.count ?? 0;
  const deliveredCount = deliveredRes.count ?? 0;
  const openedCount = openedRes.count ?? 0;
  const clickedCount = clickedRes.count ?? 0;
  const repliedCount = repliedRes.count ?? 0;
  const positiveCount = positiveRes.count ?? 0;
  const bouncedCount = bouncedRes.count ?? 0;
  const unsubCount = unsubRes.count ?? 0;
  const meetingCount = meetingRes.count ?? 0;
  const contactedCount = new Set((contactedRes.data ?? []).map((e) => e.lead_id)).size;
  const scheduledCount = scheduledRes.count ?? 0;

  // Conversion tracking counters
  const conversionCounts = new Map<string, number>();
  for (const e of conversionRes.data ?? []) {
    conversionCounts.set(e.event_type, (conversionCounts.get(e.event_type) ?? 0) + 1);
  }

  const campaigns = campaignsRes.data;
  const highPriority = highPriorityRes.data;
  const allCampaigns = allCampaignsRes.data;
  const allMembers = allMembersRes.data;

  // BA Performance — run in parallel if admin
  let baPerf: { name: string; leads: number; researched: number; avgScore: number }[] = [];
  if (admin && allMembers?.length) {
    const perfs = await Promise.all(
      allMembers.map(async (m) => {
        const p = m.profiles as unknown as { full_name: string | null; email: string } | null;
        const { data: baLeads } = await supabase
          .from("leads")
          .select("research_status, opportunity_score")
          .eq("org_id", ctx.orgId)
          .eq("owner_id", m.user_id);
        const bl = baLeads ?? [];
        let researched = 0;
        const baScores: number[] = [];
        for (const l of bl) {
          if (!PRE_RESEARCH.has(l.research_status) && l.research_status !== "failed") researched++;
          if (l.opportunity_score != null) baScores.push(l.opportunity_score as number);
        }
        return {
          name: p?.full_name ?? p?.email ?? "Unknown",
          leads: bl.length,
          researched,
          avgScore: baScores.length ? Math.round(baScores.reduce((a, b) => a + b, 0) / baScores.length) : 0,
        };
      }),
    );
    baPerf = perfs;
  }

  const exportUrl = `/api/analytics/export?org_id=${ctx.orgId}${countryFilter ? `&country=${encodeURIComponent(countryFilter)}` : ""}${industryFilter ? `&industry=${encodeURIComponent(industryFilter)}` : ""}${statusFilter ? `&status=${encodeURIComponent(statusFilter)}` : ""}`;

  return (
    <>
      <PageHeader
        title="Analytics"
        description="Pipeline, research activity, campaign performance and email engagement."
        actions={
          <div className="flex gap-2">
            <form action={async () => { "use server"; await syncEngagement(); }}>
              <Button type="submit" variant="secondary" size="sm">Sync Apollo</Button>
            </form>
            <Button asChild variant="secondary" size="sm">
              <a href={exportUrl}><Download className="size-3.5" /> Export CSV</a>
            </Button>
          </div>
        }
      />

      {/* Filters */}
      <form className="mb-5 flex flex-wrap items-end gap-2" role="search">
        <Input name="country" defaultValue={countryFilter} placeholder="Country" className="w-36" />
        <Input name="industry" defaultValue={industryFilter} placeholder="Industry" className="w-40" />
        <Select name="status" defaultValue={statusFilter} className="w-48">
          <option value="">All statuses</option>
          {RESEARCH_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
        {allCampaigns?.length ? (
          <Select name="campaign" defaultValue={campaignFilter} className="w-48">
            <option value="">All campaigns</option>
            {allCampaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        ) : null}
        {admin && allMembers ? (
          <Select name="ba" defaultValue={baFilter} className="w-44">
            <option value="">All BAs</option>
            {allMembers.map((m) => {
              const p = m.profiles as unknown as { full_name: string | null; email: string } | null;
              return <option key={m.user_id} value={m.user_id}>{p?.full_name ?? p?.email}</option>;
            })}
          </Select>
        ) : null}
        <Button type="submit" variant="secondary">Apply</Button>
      </form>

      {/* KPI Cards */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
        <MetricCard label="Total prospects" value={totalLeads} />
        <MetricCard label="Researched" value={researchedCount} hint={pct(researchedCount, totalLeads)} />
        <MetricCard label="Contacted" value={contactedCount} hint={pct(contactedCount, totalLeads)} />
        <MetricCard label="Emails sent" value={sentCount} />
        <MetricCard label="Delivered" value={deliveredCount} hint={pct(deliveredCount, sentCount)} />
        <MetricCard label="Opened" value={openedCount} hint={`${pct(openedCount, deliveredCount)} excl. bots`} />
        <MetricCard label="Clicked" value={clickedCount} hint={`${pct(clickedCount, deliveredCount)} excl. bots`} />
        <MetricCard label="Replies" value={repliedCount} hint={pct(repliedCount, deliveredCount)} />
        <MetricCard label="Positive replies" value={positiveCount} />
        <MetricCard label="Meetings booked" value={meetingCount} />
        <MetricCard label="Bounced" value={bouncedCount} hint={pct(bouncedCount, sentCount)} />
        <MetricCard label="Unsubscribed" value={unsubCount} />
        <MetricCard label="Avg. score" value={avgScore} hint="out of 100" />
        <MetricCard label="Scheduled" value={scheduledCount} />
      </div>

      {/* Conversion Tracking */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <MetricCard label="Showed interest" value={pipeline.get("interested") ?? 0} />
        <MetricCard label="Not interested" value={pipeline.get("not_interested") ?? 0} />
        <MetricCard label="Do not contact" value={pipeline.get("do_not_contact") ?? 0} />
        <MetricCard label="Meetings booked" value={conversionCounts.get("meeting_booked") ?? 0} />
        <MetricCard label="Calls scheduled" value={conversionCounts.get("call_scheduled") ?? 0} />
        <MetricCard label="Converted" value={conversionCounts.get("client_converted") ?? 0} />
      </div>

      {/* Charts row */}
      <div className="mb-6 grid gap-5 lg:grid-cols-2">
        {/* Outreach funnel */}
        <Card>
          <CardHeader><CardTitle>Outreach funnel</CardTitle></CardHeader>
          <CardContent className="py-6">
            <FunnelChart
              steps={[
                { label: "Prospects", value: totalLeads },
                { label: "Researched", value: researchedCount, pct: pct(researchedCount, totalLeads) },
                { label: "Contacted", value: contactedCount, pct: pct(contactedCount, totalLeads) },
                { label: "Emails sent", value: sentCount },
                { label: "Delivered", value: deliveredCount, pct: pct(deliveredCount, sentCount) },
                { label: "Opened", value: openedCount, pct: pct(openedCount, deliveredCount) },
                { label: "Clicked", value: clickedCount, pct: pct(clickedCount, deliveredCount) },
                { label: "Replied", value: repliedCount, pct: pct(repliedCount, deliveredCount) },
                { label: "Positive", value: positiveCount, pct: pct(positiveCount, repliedCount) },
              ]}
            />
          </CardContent>
        </Card>

        {/* Pipeline donut */}
        <Card>
          <CardHeader><CardTitle>Pipeline breakdown</CardTitle></CardHeader>
          <CardContent className="flex justify-center py-6">
            <DonutChart
              label="total"
              segments={[
                { label: "New", value: pipeline.get("new") ?? 0, color: "#94a3b8" },
                { label: "Researching", value: (pipeline.get("queued") ?? 0) + (pipeline.get("researching") ?? 0), color: "#3b82f6" },
                { label: "Researched", value: pipeline.get("research_completed") ?? 0, color: "#22c55e" },
                { label: "Emails drafted", value: (pipeline.get("drafted") ?? 0) + (pipeline.get("pending_approval") ?? 0), color: "#8b5cf6" },
                { label: "Sending", value: (pipeline.get("approved") ?? 0) + (pipeline.get("scheduled") ?? 0) + (pipeline.get("sending") ?? 0), color: "#06b6d4" },
                { label: "Interested", value: (pipeline.get("interested") ?? 0) + (pipeline.get("replied") ?? 0), color: "#10b981" },
                { label: "Meeting/Converted", value: (pipeline.get("meeting_booked") ?? 0) + (pipeline.get("converted") ?? 0), color: "#f59e0b" },
                { label: "Bounced/Failed", value: (pipeline.get("bounced") ?? 0) + (pipeline.get("failed") ?? 0), color: "#ef4444" },
              ].filter((s) => s.value > 0)}
            />
          </CardContent>
        </Card>
      </div>

      {/* Email engagement bar chart */}
      <Card className="mb-6">
        <CardHeader><CardTitle>Email engagement breakdown</CardTitle></CardHeader>
        <CardContent>
          <HorizontalBarChart
            items={[
              { label: "Sent", value: sentCount, color: "#3b82f6" },
              { label: "Delivered", value: deliveredCount, color: "#06b6d4" },
              { label: "Opened", value: openedCount, color: "#22c55e" },
              { label: "Clicked", value: clickedCount, color: "#8b5cf6" },
              { label: "Replied", value: repliedCount, color: "#10b981" },
              { label: "Positive replies", value: positiveCount, color: "#f59e0b" },
              { label: "Bounced", value: bouncedCount, color: "#ef4444" },
              { label: "Unsubscribed", value: unsubCount, color: "#f97316" },
            ]}
            maxValue={sentCount || 1}
          />
        </CardContent>
      </Card>

      {/* Performance Ratios */}
      <Card className="mb-6">
        <CardHeader><CardTitle>Performance ratios</CardTitle></CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
            <Ratio label="Delivery rate" value={pct(deliveredCount, sentCount)} />
            <Ratio label="Open rate" value={pct(openedCount, deliveredCount)} />
            <Ratio label="Click rate" value={pct(clickedCount, deliveredCount)} />
            <Ratio label="Reply rate" value={pct(repliedCount, deliveredCount)} />
            <Ratio label="Positive reply rate" value={pct(positiveCount, deliveredCount)} />
            <Ratio label="Bounce rate" value={pct(bouncedCount, sentCount)} />
            <Ratio label="Unsubscribe rate" value={pct(unsubCount, deliveredCount)} />
          </div>
        </CardContent>
      </Card>

      {/* Pipeline detail */}
      <Card className="mb-6">
        <CardHeader><CardTitle>Lead pipeline detail</CardTitle></CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            {["new", "queued", "researching", "research_completed", "drafted", "pending_approval", "approved", "scheduled", "sending", "replied", "interested", "not_interested", "do_not_contact", "meeting_booked", "converted", "bounced", "completed"].map((s) => (
              <div key={s} className="flex items-center gap-2 rounded border border-border px-3 py-2">
                <ResearchStatusBadge status={s} />
                <span className="tabular text-sm font-semibold">{pipeline.get(s) ?? 0}</span>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* BA Performance */}
        {admin && baPerf.length > 0 && (
          <Card>
            <CardHeader><CardTitle>BA performance</CardTitle></CardHeader>
            <CardContent>
              <Table>
                <THead>
                  <TR>
                    <TH>BA</TH>
                    <TH className="text-right">Leads</TH>
                    <TH className="text-right">Researched</TH>
                    <TH className="text-right">Avg. score</TH>
                  </TR>
                </THead>
                <TBody>
                  {baPerf.map((b, i) => (
                    <TR key={i}>
                      <TD>{b.name}</TD>
                      <TD className="tabular text-right">{b.leads}</TD>
                      <TD className="tabular text-right">{b.researched}</TD>
                      <TD className="tabular text-right font-medium">{b.avgScore || "—"}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {/* Campaign Performance */}
        {(campaigns?.length ?? 0) > 0 && (
          <Card>
            <CardHeader><CardTitle>Campaign performance</CardTitle></CardHeader>
            <CardContent>
              <Table>
                <THead>
                  <TR>
                    <TH>Campaign</TH>
                    <TH>Status</TH>
                  </TR>
                </THead>
                <TBody>
                  {(campaigns ?? []).map((c) => (
                    <TR key={c.id}>
                      <TD><Link href={`/campaigns/${c.id}`} className="text-primary hover:underline">{c.name}</Link></TD>
                      <TD><CampaignStatusBadge status={c.status} /></TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {/* High Priority */}
        {(highPriority?.length ?? 0) > 0 && (
          <Card>
            <CardHeader><CardTitle>High-priority prospects</CardTitle></CardHeader>
            <CardContent>
              <Table>
                <THead>
                  <TR><TH>Prospect</TH><TH>Company</TH><TH className="text-right">Score</TH><TH>Status</TH></TR>
                </THead>
                <TBody>
                  {(highPriority ?? []).map((l) => (
                    <TR key={l.id}>
                      <TD><Link href={`/leads/${l.id}`} className="font-medium text-primary hover:underline">
                        {[l.first_name, l.last_name].filter(Boolean).join(" ") || l.email}
                      </Link></TD>
                      <TD className="text-muted-foreground">{l.company_name}</TD>
                      <TD className="tabular text-right font-semibold">{l.opportunity_score}</TD>
                      <TD><ResearchStatusBadge status={l.research_status} /></TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}
