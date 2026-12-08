import type { Metadata } from "next";
import Link from "next/link";
import { Activity } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Activity log" };

const PAGE_SIZE = 50;

const TABLE_LABEL: Record<string, string> = {
  campaigns: "Campaign",
  case_studies: "Case study",
  sequence_emails: "Email",
  memberships: "Team member",
  invitations: "Invitation",
  organizations: "Organisation settings",
  signals: "Signal",
  leads: "Lead",
};

function describe(row: { table_name: string; action: string; old_data: unknown; new_data: unknown }) {
  const data = (row.new_data ?? row.old_data) as Record<string, unknown> | null;
  const hint = (data?.email ?? data?.name ?? data?.project_name ?? data?.subject ?? data?.title ?? "") as string;
  return hint ? String(hint).slice(0, 80) : "";
}

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function ActivityPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const ctx = await requireAdmin();
  const supabase = await createClient();

  const { data: rows, count } = await supabase
    .from("audit_log")
    .select("id, actor_id, table_name, row_id, action, old_data, new_data, created_at", { count: "exact" })
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  const total = count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const actorIds = [...new Set((rows ?? []).map((r) => r.actor_id).filter(Boolean))] as string[];
  const { data: actors } = actorIds.length
    ? await supabase.from("profiles").select("id, full_name, email").in("id", actorIds)
    : { data: [] as { id: string; full_name: string | null; email: string }[] };
  const actorName = new Map((actors ?? []).map((a) => [a.id, a.full_name ?? a.email]));

  return (
    <>
      <PageHeader title="Activity log" description={`Who changed what, newest first. ${total.toLocaleString()} entries.`} />
      {!rows?.length ? (
        <EmptyState icon={<Activity />} title="No activity yet" />
      ) : (
        <Card className="overflow-x-auto">
          <Table>
            <THead>
              <TR>
                <TH>When</TH>
                <TH>Who</TH>
                <TH>Action</TH>
                <TH>Item</TH>
                <TH>Detail</TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD className="whitespace-nowrap text-muted-foreground">{formatDateTime(r.created_at, ctx.timezone)}</TD>
                  <TD>{r.actor_id ? actorName.get(r.actor_id) ?? "Unknown user" : "System"}</TD>
                  <TD>
                    <Badge tone={r.action === "delete" ? "danger" : r.action === "insert" ? "success" : "info"}>
                      {r.action === "insert" ? "Created" : r.action === "update" ? "Updated" : "Deleted"}
                    </Badge>
                  </TD>
                  <TD>{TABLE_LABEL[r.table_name] ?? r.table_name}</TD>
                  <TD className="max-w-md truncate text-muted-foreground">{describe(r)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
          <div className="flex items-center justify-between border-t border-border px-4 py-3 text-sm text-muted-foreground">
            <span className="tabular">
              {((page - 1) * PAGE_SIZE + 1).toLocaleString()}–{Math.min(page * PAGE_SIZE, total).toLocaleString()} of {total.toLocaleString()}
            </span>
            <div className="flex gap-2">
              {page > 1 && <Button asChild variant="secondary" size="sm"><Link href={`/activity?page=${page - 1}`}>Previous</Link></Button>}
              {page < pages && <Button asChild variant="secondary" size="sm"><Link href={`/activity?page=${page + 1}`}>Next</Link></Button>}
            </div>
          </div>
        </Card>
      )}
    </>
  );
}
