import type { Metadata } from "next";
import Link from "next/link";
import { FileUp, FlaskConical, Mail, BarChart3 } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ImportStatusBadge, PriorityBadge } from "@/components/status-badge";
import { getSessionContext, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Dashboard" };

function Stat({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="tabular mt-1 text-2xl font-semibold text-foreground">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

export default async function DashboardPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctx = await getSessionContext();
  const supabase = await createClient();

  const countLeads = (status?: string) => {
    let q = supabase.from("leads").select("id", { count: "exact", head: true }).eq("org_id", ctx.orgId);
    if (status) q = q.eq("research_status", status);
    return q;
  };

  const [total, researched, failed, queued, pendingEmails, campaigns, imports, topLeads] = await Promise.all([
    countLeads(),
    countLeads("research_completed"),
    countLeads("failed"),
    countLeads("queued"),
    supabase.from("sequence_emails").select("id", { count: "exact", head: true }).eq("org_id", ctx.orgId).eq("status", "draft"),
    supabase.from("campaigns").select("id", { count: "exact", head: true }).eq("org_id", ctx.orgId).in("status", ["draft", "active"]),
    supabase
      .from("lead_imports")
      .select("id, file_name, imported_count, status, created_at")
      .eq("org_id", ctx.orgId)
      .order("created_at", { ascending: false })
      .limit(5),
    supabase
      .from("leads")
      .select("id, first_name, last_name, company_name, opportunity_score, priority")
      .eq("org_id", ctx.orgId)
      .not("opportunity_score", "is", null)
      .order("opportunity_score", { ascending: false })
      .limit(5),
  ]);

  const firstName = ctx.fullName?.split(" ")[0];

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
        <Button asChild>
          <Link href="/leads/upload"><FileUp aria-hidden className="size-3.5" /> Upload leads</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/research"><FlaskConical aria-hidden className="size-3.5" /> Research queue</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/emails"><Mail aria-hidden className="size-3.5" /> Review emails</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/analytics"><BarChart3 aria-hidden className="size-3.5" /> Analytics</Link>
        </Button>
      </div>

      {/* Stats */}
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Total leads" value={(total.count ?? 0).toLocaleString()} />
        <Stat label="Researched" value={(researched.count ?? 0).toLocaleString()} />
        <Stat label="Pending approval" value={(pendingEmails.count ?? 0).toLocaleString()} hint="Email drafts awaiting review" />
        <Stat label="Active campaigns" value={(campaigns.count ?? 0).toLocaleString()} />
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Queued for research" value={(queued.count ?? 0).toLocaleString()} />
        <Stat label="Failed research" value={(failed.count ?? 0).toLocaleString()} />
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
              <THead>
                <TR>
                  <TH>Contact</TH>
                  <TH>Company</TH>
                  <TH className="text-right">Score</TH>
                  <TH>Priority</TH>
                </TR>
              </THead>
              <TBody>
                {topLeads.data.map((lead) => {
                  const name = [lead.first_name, lead.last_name].filter(Boolean).join(" ") || "—";
                  return (
                    <TR key={lead.id}>
                      <TD>
                        <Link href={`/leads/${lead.id}`} className="font-medium hover:text-primary hover:underline">{name}</Link>
                      </TD>
                      <TD className="text-muted-foreground">{lead.company_name}</TD>
                      <TD className="tabular text-right font-semibold">{lead.opportunity_score}</TD>
                      <TD><PriorityBadge priority={lead.priority} /></TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          ) : (
            <CardContent className="text-sm text-muted-foreground">No researched leads yet. Upload leads and start research.</CardContent>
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
              <THead>
                <TR>
                  <TH>File</TH>
                  <TH>Status</TH>
                  <TH className="text-right">Imported</TH>
                  <TH>Uploaded</TH>
                </TR>
              </THead>
              <TBody>
                {imports.data.map((imp) => (
                  <TR key={imp.id}>
                    <TD>
                      <Link href={`/leads/imports/${imp.id}`} className="font-medium hover:text-primary hover:underline">
                        {imp.file_name}
                      </Link>
                    </TD>
                    <TD><ImportStatusBadge status={imp.status} /></TD>
                    <TD className="tabular text-right">{imp.imported_count.toLocaleString()}</TD>
                    <TD className="text-muted-foreground">{formatDateTime(imp.created_at, ctx.timezone)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          ) : (
            <CardContent className="text-sm text-muted-foreground">No imports yet. Upload a file to get started.</CardContent>
          )}
        </Card>
      </div>
    </>
  );
}
