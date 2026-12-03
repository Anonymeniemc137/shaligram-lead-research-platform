import type { Metadata } from "next";
import Link from "next/link";
import { FileUp } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ImportStatusBadge } from "@/components/status-badge";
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

  const [total, researched, failed, imports] = await Promise.all([
    countLeads(),
    countLeads("research_completed"),
    countLeads("failed"),
    supabase
      .from("lead_imports")
      .select("id, file_name, imported_count, status, created_at")
      .eq("org_id", ctx.orgId)
      .order("created_at", { ascending: false })
      .limit(5),
  ]);

  const firstName = ctx.fullName?.split(" ")[0];

  return (
    <>
      <PageHeader
        title={firstName ? `Welcome, ${firstName}` : "Dashboard"}
        description={isAdmin(ctx) ? `Organisation-wide figures for ${ctx.orgName}.` : "Figures for your own leads."}
        actions={
          <Button asChild>
            <Link href="/leads/upload">
              <FileUp aria-hidden /> Upload leads
            </Link>
          </Button>
        }
      />
      {sp.denied ? (
        <p role="alert" className="mb-4 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning">
          That page is only available to organisation admins.
        </p>
      ) : null}

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Total imported leads" value={(total.count ?? 0).toLocaleString()} />
        <Stat label="Leads researched" value={(researched.count ?? 0).toLocaleString()} hint="Research starts in Phase 2" />
        <Stat label="Failed research jobs" value={(failed.count ?? 0).toLocaleString()} />
        <Stat label="Awaiting approval" value="—" hint="Available with email drafts" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recent imports</CardTitle>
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
                  <TD>
                    <ImportStatusBadge status={imp.status} />
                  </TD>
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
    </>
  );
}
