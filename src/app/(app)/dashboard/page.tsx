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
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctx = await getSessionContext();
  const supabase = await createClient();

  const countLeads = (status?: string) => {
    let q = supabase.from("leads").select("id", { count: "exact", head: true }).eq("org_id", ctx.orgId);
    if (status) q = q.eq("research_status", status);
    return q;
  };

  const countEvents = (type: string) =>
    supabase.from("engagement_events").select("id", { count: "exact", head: true }).eq("org_id", ctx.orgId).eq("event_type", type);

  const [
    total, researched, failed, queued, drafted, pendingApproval, approved,
    sentEv, deliveredEv, openedEv, repliedEv,
    campaigns, imports, topLeads, pipelineData,
  ] = await Promise.all([
    countLeads(),
    countLeads("research_completed"),
    countLeads("failed"),
    countLeads("queued"),
    countLeads("drafted"),
    countLeads("pending_approval"),
    countLeads("approved"),
    countEvents("sent"),
    countEvents("delivered"),
    countEvents("opened"),
    countEvents("replied"),
    supabase.from("campaigns").select("id", { count: "exact", head: true }).eq("org_id", ctx.orgId).in("status", ["draft", "active"]),
    supabase.from("lead_imports").select("id, file_name, imported_count, status, created_at").eq("org_id", ctx.orgId).order("created_at", { ascending: false }).limit(5),
    supabase.from("leads").select("id, first_name, last_name, company_name, opportunity_score, priority").eq("org_id", ctx.orgId).not("opportunity_score", "is", null).order("opportunity_score", { ascending: false }).limit(5),
    supabase.from("leads").select("research_status").eq("org_id", ctx.orgId),
  ]);

  // Pipeline counts
  const pipeline = new Map<string, number>();
  for (const l of pipelineData.data ?? []) {
    pipeline.set(l.research_status, (pipeline.get(l.research_status) ?? 0) + 1);
  }

  const totalCount = total.count ?? 0;
  const sentCount = sentEv.count ?? 0;
  const deliveredCount = deliveredEv.count ?? 0;
  const openedCount = openedEv.count ?? 0;
  const repliedCount = repliedEv.count ?? 0;

  const firstName = ctx.fullName?.split(" ")[0];

  const pct = (n: number, d: number) => d > 0 ? `${((n / d) * 100).toFixed(1)}%` : "—";

  return (
    <>
      <PageHeader
        title={firstName ? `Welcome, ${firstName}` : "Dashboard"}
        description={isAdmin(ctx) ? `Organisation-wide figures for ${ctx.orgName}.` : "Figures for your own leads."}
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
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <MetricCard label="Total prospects" value={totalCount} />
        <MetricCard label="Researched" value={researched.count ?? 0} hint={pct(researched.count ?? 0, totalCount)} />
        <MetricCard label="Emails sent" value={sentCount} />
        <MetricCard label="Opened" value={openedCount} hint={pct(openedCount, deliveredCount)} />
        <MetricCard label="Replied" value={repliedCount} hint={pct(repliedCount, deliveredCount)} />
        <MetricCard label="Active campaigns" value={campaigns.count ?? 0} />
      </div>

      <div className="mb-6 grid gap-5 lg:grid-cols-2">
        {/* Pipeline donut */}
        <Card>
          <CardHeader><CardTitle>Lead pipeline</CardTitle></CardHeader>
          <CardContent className="flex justify-center py-6">
            <DonutChart
              label="total"
              segments={[
                { label: "New", value: pipeline.get("new") ?? 0, color: "#94a3b8" },
                { label: "Queued", value: (pipeline.get("queued") ?? 0) + (pipeline.get("researching") ?? 0), color: "#3b82f6" },
                { label: "Researched", value: pipeline.get("research_completed") ?? 0, color: "#22c55e" },
                { label: "Drafted", value: pipeline.get("drafted") ?? 0, color: "#8b5cf6" },
                { label: "Approved", value: (pipeline.get("approved") ?? 0) + (pipeline.get("pending_approval") ?? 0), color: "#f59e0b" },
                { label: "Sending", value: (pipeline.get("sending") ?? 0) + (pipeline.get("scheduled") ?? 0), color: "#06b6d4" },
                { label: "Replied", value: pipeline.get("replied") ?? 0, color: "#10b981" },
                { label: "Failed", value: pipeline.get("failed") ?? 0, color: "#ef4444" },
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
                { label: "Researched", value: researched.count ?? 0, pct: pct(researched.count ?? 0, totalCount) },
                { label: "Emails sent", value: sentCount, pct: pct(sentCount, totalCount) },
                { label: "Delivered", value: deliveredCount, pct: pct(deliveredCount, sentCount) },
                { label: "Opened", value: openedCount, pct: pct(openedCount, deliveredCount) },
                { label: "Replied", value: repliedCount, pct: pct(repliedCount, deliveredCount) },
              ]}
            />
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Top prospects */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Top prospects</CardTitle>
              <Button asChild variant="ghost" size="sm"><Link href="/leads?status=research_completed">View all</Link></Button>
            </div>
          </CardHeader>
          {topLeads.data?.length ? (
            <Table>
              <THead><TR><TH>Contact</TH><TH>Company</TH><TH className="text-right">Score</TH><TH>Priority</TH></TR></THead>
              <TBody>
                {topLeads.data.map((lead) => (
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
          {imports.data?.length ? (
            <Table>
              <THead><TR><TH>File</TH><TH>Status</TH><TH className="text-right">Imported</TH><TH>Uploaded</TH></TR></THead>
              <TBody>
                {imports.data.map((imp) => (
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
