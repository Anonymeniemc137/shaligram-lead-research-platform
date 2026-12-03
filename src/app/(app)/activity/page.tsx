import type { Metadata } from "next";
import { Activity } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Activity log" };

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

export default async function ActivityPage() {
  const ctx = await requireAdmin();
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("audit_log")
    .select("id, actor_id, table_name, row_id, action, old_data, new_data, created_at")
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: false })
    .limit(200);

  const actorIds = [...new Set((rows ?? []).map((r) => r.actor_id).filter(Boolean))] as string[];
  const { data: actors } = actorIds.length
    ? await supabase.from("profiles").select("id, full_name, email").in("id", actorIds)
    : { data: [] as { id: string; full_name: string | null; email: string }[] };
  const actorName = new Map((actors ?? []).map((a) => [a.id, a.full_name ?? a.email]));

  return (
    <>
      <PageHeader title="Activity log" description="Who changed what, newest first. Shows the latest 200 changes." />
      {!rows?.length ? (
        <EmptyState icon={<Activity />} title="No activity yet" />
      ) : (
        <Card>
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
        </Card>
      )}
    </>
  );
}
