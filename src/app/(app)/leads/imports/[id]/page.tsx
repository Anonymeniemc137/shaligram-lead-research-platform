import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ImportStatusBadge } from "@/components/status-badge";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fieldByKey, type LeadFieldKey } from "@/lib/leads/fields";
import { MAX_STORED_ISSUES } from "@/lib/leads/constants";
import type { RowIssue } from "@/lib/leads/normalize";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Import details" };

const TONE = { error: "danger", duplicate: "neutral", suppressed: "warning" } as const;
const LABEL = { error: "Error", duplicate: "Duplicate", suppressed: "Suppressed" } as const;

export default async function ImportDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();

  const ctx = await getSessionContext();
  const supabase = await createClient();
  const { data: imp } = await supabase.from("lead_imports").select("*").eq("id", id).maybeSingle();
  if (!imp) notFound();

  const issues = (imp.row_issues as RowIssue[]) ?? [];
  const mapping = Object.entries((imp.column_mapping as Record<string, string | null>) ?? {});
  const skippedTotal = imp.duplicate_count + imp.suppressed_count + imp.error_count;

  return (
    <>
      <Link href="/leads/imports" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft aria-hidden className="size-4" /> Import history
      </Link>
      <PageHeader title={imp.file_name} description={`Uploaded ${formatDateTime(imp.created_at, ctx.timezone)}`} actions={<ImportStatusBadge status={imp.status} />} />

      <dl className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-5">
        {[
          ["Rows in file", imp.total_rows],
          ["Imported", imp.imported_count],
          ["Duplicates", imp.duplicate_count],
          ["Suppressed", imp.suppressed_count],
          ["Errors", imp.error_count],
        ].map(([label, value]) => (
          <div key={label as string} className="rounded-lg border border-border bg-card px-4 py-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="tabular mt-0.5 text-xl font-semibold">{(value as number).toLocaleString()}</dd>
          </div>
        ))}
      </dl>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <Card>
          <CardHeader>
            <CardTitle>Skipped rows</CardTitle>
            {skippedTotal > issues.length ? (
              <p className="text-xs text-muted-foreground">Showing the first {MAX_STORED_ISSUES.toLocaleString()} problems.</p>
            ) : null}
          </CardHeader>
          {issues.length ? (
            <Table>
              <THead>
                <TR>
                  <TH>Row</TH>
                  <TH>Type</TH>
                  <TH>Reason</TH>
                </TR>
              </THead>
              <TBody>
                {issues.map((issue, i) => (
                  <TR key={i}>
                    <TD className="tabular text-muted-foreground">{issue.row || "—"}</TD>
                    <TD>
                      <Badge tone={TONE[issue.status]}>{LABEL[issue.status]}</Badge>
                    </TD>
                    <TD>{issue.message}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          ) : (
            <CardContent className="text-sm text-muted-foreground">No rows were skipped.</CardContent>
          )}
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Column mapping used</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {mapping.map(([header, field]) => (
              <div key={header} className="flex justify-between gap-3">
                <span className="truncate text-muted-foreground" title={header}>
                  {header}
                </span>
                <span className={field ? "font-medium" : "text-muted-foreground italic"}>
                  {field ? fieldByKey(field as LeadFieldKey).label : "Not imported"}
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
