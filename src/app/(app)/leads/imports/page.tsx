import type { Metadata } from "next";
import Link from "next/link";
import { History } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { ImportStatusBadge } from "@/components/status-badge";
import { getSessionContext, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Import history" };

export default async function ImportHistoryPage() {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const { data: imports, error } = await supabase
    .from("lead_imports")
    .select(
      "id, file_name, total_rows, imported_count, duplicate_count, suppressed_count, error_count, status, created_at, owner:profiles!lead_imports_owner_id_fkey(full_name, email)",
    )
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: false })
    .limit(200);

  const admin = isAdmin(ctx);

  return (
    <>
      <PageHeader
        title="Import history"
        description="Every upload, with counts of what was imported and what was skipped."
        actions={
          <Button asChild>
            <Link href="/leads/upload">Upload leads</Link>
          </Button>
        }
      />
      {error ? (
        <p role="alert" className="rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive">
          {error.message}
        </p>
      ) : !imports?.length ? (
        <EmptyState icon={<History />} title="No imports yet" description="Uploads you make will appear here." />
      ) : (
        <Card>
          <Table>
            <THead>
              <TR>
                <TH>File</TH>
                <TH>Status</TH>
                <TH className="text-right">Rows</TH>
                <TH className="text-right">Imported</TH>
                <TH className="text-right">Duplicates</TH>
                <TH className="text-right">Suppressed</TH>
                <TH className="text-right">Errors</TH>
                {admin ? <TH>BA</TH> : null}
                <TH>Uploaded</TH>
              </TR>
            </THead>
            <TBody>
              {imports.map((imp) => {
                const owner = imp.owner as unknown as { full_name: string | null; email: string } | null;
                return (
                  <TR key={imp.id}>
                    <TD>
                      <Link href={`/leads/imports/${imp.id}`} className="font-medium hover:text-primary hover:underline">
                        {imp.file_name}
                      </Link>
                    </TD>
                    <TD>
                      <ImportStatusBadge status={imp.status} />
                    </TD>
                    <TD className="tabular text-right">{imp.total_rows.toLocaleString()}</TD>
                    <TD className="tabular text-right font-medium text-success">{imp.imported_count.toLocaleString()}</TD>
                    <TD className="tabular text-right">{imp.duplicate_count.toLocaleString()}</TD>
                    <TD className="tabular text-right">{imp.suppressed_count.toLocaleString()}</TD>
                    <TD className={`tabular text-right ${imp.error_count ? "font-medium text-destructive" : ""}`}>
                      {imp.error_count.toLocaleString()}
                    </TD>
                    {admin ? <TD className="text-muted-foreground">{owner?.full_name ?? owner?.email}</TD> : null}
                    <TD className="whitespace-nowrap text-muted-foreground">{formatDateTime(imp.created_at, ctx.timezone)}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </Card>
      )}
    </>
  );
}
