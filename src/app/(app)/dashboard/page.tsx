import type { Metadata } from "next";
import Link from "next/link";
import { FileUp, FlaskConical, Mail, BarChart3 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ImportStatusBadge, PriorityBadge } from "@/components/status-badge";
import { MetricCard, DonutChart, FunnelChart, HorizontalBarChart } from "@/components/charts";
import { getSessionContext, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTime } from "@/lib/utils";
import { processOverdueEmailsInBackground } from "@/lib/scheduled-email-check";
import { syncApolloInBackground } from "@/lib/apollo-sync-background";

export const metadata: Metadata = { title: "Dashboard" };

// Statuses that mean "not yet researched" — everything else counts as researched
const PRE_RESEARCH = new Set(["new", "queued", "researching"]);

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctx = await getSessionContext();
  const isAdm = isAdmin(ctx);
  const supabase = await createClient();
  const db = createAdminClient(); // bypass RLS for reliable counts

  // Fire-and-forget background tasks
  processOverdueEmailsInBackground();
  syncApolloInBackground(ctx.orgId);

  // ── Parallel queries ──────────────────────────────────────────────
  const [
    pipelineRes,
    sentEv, deliveredEv, openedEv, repliedEv,
    campaignsRes, importsRes, topLeadsRes,
    usageCostRes, baMembersRes,
  ] = await Promise.all([
    // Pipeline: fetch every lead's status
    (() => {
      let q = db.from("leads").select("research_status, opportunity_score").eq("org_id", ctx.orgId);
      if (!isAdm) q = q.eq("owner_id", ctx.userId);
      return q;
    })(),

    // Engagement events — use isAdm client
    db.from("engagement_events").select("id", { count: "exact", head: true }).eq("org_id", ctx.orgId).eq("event_type", "sent"),
    db.from("engagement_events").select("id", { count: "exact", head: true }).eq("org_id", ctx.orgId).eq("event_type", "delivered"),
    db.from("engagement_events").select("id", { count: "exact", head: true }).eq("org_id", ctx.orgId).eq("event_type", "opened"),
    db.from("engagement_events").select("id", { count: "exact", head: true }).eq("org_id", ctx.orgId).eq("event_type", "replied"),

    // Campaigns
    supabase.from("campaigns").select("id", { count: "exact", head: true }).eq("org_id", ctx.orgId).in("status", ["draft", "active"]),

    // Recent imports
    supabase.from("lead_imports").select("id, file_name, imported_count, status, created_at").eq("org_id", ctx.orgId).order("created_at", { ascending: false }).limit(5),

    // Top prospects by score
    (() => {
      let q = db.from("leads").select("id, first_name, last_name, company_name, opportunity_score, priority").eq("org_id", ctx.orgId).not("opportunity_score", "is", null).order("opportunity_score", { ascending: false }).limit(5);
      if (!isAdm) q = q.eq("owner_id", ctx.userId);
      return q;
    })(),

    // Admin: total API cost
    isAdm
      ? db.from("usage_log").select("cost_usd").eq("org_id", ctx.orgId)
      : Promise.resolve({ data: null }),

    // Admin: BA performance
    isAdm
      ? db.from("memberships").select("user_id, profiles(full_name, email)").eq("org_id", ctx.orgId)
      : Promise.resolve({ data: null }),
  ]);

  // Debug: log event counts to Vercel function logs
  console.log("[dashboard] engagement counts:", {
    sent: sentEv.count, sentErr: sentEv.error?.message,
    delivered: deliveredEv.count, deliveredErr: deliveredEv.error?.message,
    opened: openedEv.count, openedErr: openedEv.error?.message,
    replied: repliedEv.count, repliedErr: repliedEv.error?.message,
  });

  // ── Compute all lead counts from pipeline data ────────────────────
  const allLeads = pipelineRes.data ?? [];
  const totalCount = allLeads.length;

  const pipeline = new Map<string, number>();
  let researchedCount = 0;
  let failedCount = 0;
  let queuedCount = 0;
  const scores: number[] = [];

  for (const l of allLeads) {
    const s = l.research_status as string;
    pipeline.set(s, (pipeline.get(s) ?? 0) + 1);

    // "Researched" = any lead past the research stage (not new/queued/researching/failed)
    if (!PRE_RESEARCH.has(s) && s !== "failed") researchedCount++;
    if (s === "failed") failedCount++;
    if (s === "queued") queuedCount++;
    if (l.opportunity_score != null) scores.push(l.opportunity_score as number);
  }

  const avgScore = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;

  const sentCount = sentEv.count ?? 0;
  const deliveredCount = deliveredEv.count ?? 0;
  const openedCount = openedEv.count ?? 0;
  const repliedCount = repliedEv.count ?? 0;
  const totalCost = (usageCostRes?.data ?? []).reduce((s, r) => s + ((r as { cost_usd: number }).cost_usd ?? 0), 0);

  // ── Admin: BA performance ────────────────────────────────────────
  let baPerf: { name: string; leads: number; researched: number; avgScore: number }[] = [];
  if (isAdm && baMembersRes?.data?.length) {
    baPerf = await Promise.all(
      (baMembersRes.data as { user_id: string; profiles: unknown }[]).map(async (m) => {
        const p = m.profiles as { full_name: string | null; email: string } | null;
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
  }

  const firstName = ctx.fullName?.split(" ")[0];
  const pct = (n: number, d: number) => d > 0 ? `${((n / d) * 100).toFixed(1)}%` : "—";

  return (
    <>
      <PageHeader
        title={firstName ? `Welcome, ${firstName}` : "Dashboard"}
        description={isAdm ? `Organisation-wide overview for ${ctx.orgName}.` : "Your personal outreach dashboard."}
      />
      {sp.denied ? (
        <p role="alert" className="mb-4 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
          That page is only available to organisation admins.
        </p>
      ) : null}

      {/* Quick actions */}
      <div className="mb-6 flex flex-wrap gap-2">
        <Button asChild><Link href="/leads/upload"><FileUp aria-hidden className="size-3.5" /> Upload leads</Link></Button>
        <Button asChild variant="secondary"><Link href="/research"><FlaskConical aria-hidden className="size-3.5" /> Research queue</Link></Button>
        <Button asChild variant="secondary"><Link href="/emails"><Mail aria-hidden className="size-3.5" /> Review emails</Link></Button>
        <Button asChild variant="secondary"><Link href="/analytics"><BarChart3 aria-hidden className="size-3.5" /> Analytics</Link></Button>
      </div>

      {/* KPI Metrics */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        <MetricCard label={isAdm ? "Total prospects (org)" : "My prospects"} value={totalCount} />
        <MetricCard label="Researched" value={researchedCount} hint={pct(researchedCount, totalCount)} />
        <MetricCard label="Avg. score" value={avgScore} hint="out of 100" />
        <MetricCard label="Emails sent" value={sentCount} />
        <MetricCard label="Opened" value={openedCount} hint={pct(openedCount, deliveredCount)} />
        <MetricCard label="Active campaigns" value={campaignsRes.count ?? 0} />
      </div>

      {/* Admin-only: cost + BA performance */}
      {isAdm && (
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <MetricCard label="Total API cost" value={`$${totalCost.toFixed(2)}`} hint="Research + emails" />
          <MetricCard label="Queued" value={queuedCount} />
          <MetricCard label="Failed" value={failedCount} />
          <MetricCard label="Team size" value={baMembersRes?.data?.length ?? 0} hint="BAs in this org" />
        </div>
      )}

      <div className="mb-6 grid gap-5 lg:grid-cols-2">
        {/* Pipeline donut */}
        <Card>
          <CardHeader><CardTitle>{isAdm ? "Organisation pipeline" : "My pipeline"}</CardTitle></CardHeader>
          <CardContent className="flex justify-center py-6">
            <DonutChart
              label="total"
              segments={[
                { label: "New", value: pipeline.get("new") ?? 0, color: "#94a3b8" },
                { label: "Researching", value: (pipeline.get("queued") ?? 0) + (pipeline.get("researching") ?? 0), color: "#3b82f6" },
                { label: "Researched", value: pipeline.get("research_completed") ?? 0, color: "#22c55e" },
                { label: "Emails", value: (pipeline.get("drafted") ?? 0) + (pipeline.get("pending_approval") ?? 0) + (pipeline.get("approved") ?? 0), color: "#8b5cf6" },
                { label: "Sending", value: (pipeline.get("sending") ?? 0) + (pipeline.get("scheduled") ?? 0), color: "#06b6d4" },
                { label: "Interested", value: (pipeline.get("interested") ?? 0) + (pipeline.get("replied") ?? 0), color: "#10b981" },
                { label: "Converted", value: (pipeline.get("meeting_booked") ?? 0) + (pipeline.get("converted") ?? 0), color: "#f59e0b" },
                { label: "Failed/Bounced", value: (pipeline.get("bounced") ?? 0) + (pipeline.get("failed") ?? 0), color: "#ef4444" },
              ].filter((s) => s.value > 0)}
            />
          </CardContent>
        </Card>

        {/* Outreach funnel */}
        <Card>
          <CardHeader><CardTitle>Outreach funnel</CardTitle></CardHeader>
          <CardContent className="py-6">
            <FunnelChart
              steps={[
                { label: "Prospects", value: totalCount },
                { label: "Researched", value: researchedCount, pct: pct(researchedCount, totalCount) },
                { label: "Sent", value: sentCount, pct: pct(sentCount, totalCount) },
                { label: "Delivered", value: deliveredCount, pct: pct(deliveredCount, sentCount) },
                { label: "Opened", value: openedCount, pct: pct(openedCount, deliveredCount) },
                { label: "Replied", value: repliedCount, pct: pct(repliedCount, deliveredCount) },
              ]}
            />
          </CardContent>
        </Card>
      </div>

      {/* Admin: BA performance */}
      {isAdm && baPerf.length > 0 && (
        <Card className="mb-6">
          <CardHeader><CardTitle>BA workload</CardTitle></CardHeader>
          <CardContent>
            <HorizontalBarChart
              items={baPerf.map((b) => ({ label: `${b.name} (${b.researched}/${b.leads})`, value: b.leads }))}
            />
            <div className="mt-4">
              <Table>
                <THead>
                  <TR><TH>BA</TH><TH className="text-right">Leads</TH><TH className="text-right">Researched</TH><TH className="text-right">Avg. score</TH></TR>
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
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Top prospects */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Top prospects</CardTitle>
              <Button asChild variant="ghost" size="sm"><Link href="/leads">View all</Link></Button>
            </div>
          </CardHeader>
          {topLeadsRes.data?.length ? (
            <Table>
              <THead><TR><TH>Contact</TH><TH>Company</TH><TH className="text-right">Score</TH><TH>Priority</TH></TR></THead>
              <TBody>
                {topLeadsRes.data.map((lead) => (
                  <TR key={lead.id}>
                    <TD><Link href={`/leads/${lead.id}`} className="font-medium hover:text-primary hover:underline">
                      {[lead.first_name, lead.last_name].filter(Boolean).join(" ") || "—"}
                    </Link></TD>
                    <TD className="text-muted-foreground">{lead.company_name}</TD>
                    <TD className="tabular text-right font-semibold">{lead.opportunity_score}</TD>
                    <TD><PriorityBadge priority={lead.priority} /></TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          ) : (
            <CardContent className="text-sm text-muted-foreground">No researched leads yet.</CardContent>
          )}
        </Card>

        {/* Recent imports */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Recent imports</CardTitle>
              <Button asChild variant="ghost" size="sm"><Link href="/leads/imports">View all</Link></Button>
            </div>
          </CardHeader>
          {importsRes.data?.length ? (
            <Table>
              <THead><TR><TH>File</TH><TH>Status</TH><TH className="text-right">Imported</TH><TH>Uploaded</TH></TR></THead>
              <TBody>
                {importsRes.data.map((imp) => (
                  <TR key={imp.id}>
                    <TD><Link href={`/leads/imports/${imp.id}`} className="font-medium hover:text-primary hover:underline">{imp.file_name}</Link></TD>
                    <TD><ImportStatusBadge status={imp.status} /></TD>
                    <TD className="tabular text-right">{imp.imported_count.toLocaleString()}</TD>
                    <TD className="text-muted-foreground">{formatDateTime(imp.created_at, ctx.timezone)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          ) : (
            <CardContent className="text-sm text-muted-foreground">No imports yet.</CardContent>
          )}
        </Card>
      </div>
    </>
  );
}
