import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/form-controls";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { SequenceStatusBadge, SEQUENCE_STATUS_OPTIONS } from "@/components/status-badge";
import { getSessionContext, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { pushToApollo } from "@/app/(app)/emails/apollo-actions";
import { processOverdueEmailsInBackground } from "@/lib/scheduled-email-check";

export const metadata: Metadata = { title: "Sequences" };

const PAGE_SIZE = 30;
type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function SequencesPage({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(one(sp.page)) || 1);
  const statusFilter = one(sp.status);
  const ctx = await getSessionContext();
  const admin = isAdmin(ctx);
  const supabase = await createClient();

  // Fire-and-forget: process any overdue scheduled emails
  processOverdueEmailsInBackground();

  let query = supabase
    .from("sequences")
    .select(`
      id, lead_id, status, chosen_initial_variant, created_at, updated_at,
      lead:leads!inner(first_name, last_name, email, company_name, opportunity_score),
      owner:profiles!sequences_owner_id_fkey(full_name, email),
      emails:sequence_emails(id, status)
    `, { count: "exact" })
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  if (statusFilter) query = query.eq("status", statusFilter);

  const { data: sequences, count } = await query;
  const total = count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const pageHref = (p: number) => {
    const s = new URLSearchParams();
    if (statusFilter) s.set("status", statusFilter);
    s.set("page", String(p));
    return `/sequences?${s.toString()}`;
  };

  return (
    <>
      <PageHeader
        title="Sequences"
        description="Email sequences generated for each researched prospect."
      />

      <form className="mb-4 flex flex-wrap items-end gap-2" role="search">
        <Select name="status" defaultValue={statusFilter} className="w-40">
          <option value="">All statuses</option>
          {SEQUENCE_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
        <Button type="submit" variant="secondary">Apply</Button>
        {statusFilter && <Button asChild variant="ghost"><Link href="/sequences">Clear</Link></Button>}
      </form>

      {!sequences?.length ? (
        <EmptyState
          icon={null}
          title="No sequences yet"
          description="Sequences are created automatically when research completes."
        />
      ) : (
        <Card className="overflow-x-auto">
          <Table>
            <THead>
              <TR>
                <TH>Prospect</TH>
                <TH className="hidden lg:table-cell">Company</TH>
                <TH className="text-right">Score</TH>
                <TH>Status</TH>
                <TH className="hidden md:table-cell">Emails</TH>
                <TH className="hidden md:table-cell">Approved</TH>
                {admin ? <TH className="hidden lg:table-cell">BA</TH> : null}
                <TH className="hidden md:table-cell">Created</TH>
                <TH />
              </TR>
            </THead>
            <TBody>
              {sequences.map((seq) => {
                const lead = seq.lead as unknown as { first_name: string | null; last_name: string | null; email: string; company_name: string; opportunity_score: number | null };
                const owner = seq.owner as unknown as { full_name: string | null; email: string } | null;
                const emails = seq.emails as unknown as { id: string; status: string }[];
                const name = lead ? [lead.first_name, lead.last_name].filter(Boolean).join(" ") || lead.email : "Unknown";
                const totalEmails = emails?.length ?? 0;
                const approvedCount = emails?.filter((e) => ["approved", "scheduled", "sent"].includes(e.status)).length ?? 0;

                return (
                  <TR key={seq.id}>
                    <TD>
                      <Link href={`/leads/${seq.lead_id}?tab=emails`} className="font-medium text-foreground hover:text-primary hover:underline">{name}</Link>
                    </TD>
                    <TD className="hidden lg:table-cell text-muted-foreground">{lead?.company_name}</TD>
                    <TD className="tabular text-right font-medium">{lead?.opportunity_score ?? "—"}</TD>
                    <TD><SequenceStatusBadge status={seq.status} /></TD>
                    <TD className="hidden md:table-cell tabular text-muted-foreground">{totalEmails}</TD>
                    <TD className="hidden md:table-cell tabular">
                      <span className={approvedCount === totalEmails && totalEmails > 0 ? "text-success" : "text-muted-foreground"}>
                        {approvedCount}/{totalEmails}
                      </span>
                    </TD>
                    {admin ? <TD className="hidden lg:table-cell text-muted-foreground">{owner?.full_name ?? owner?.email ?? "—"}</TD> : null}
                    <TD className="hidden md:table-cell whitespace-nowrap text-muted-foreground">
                      {formatDateTime(seq.created_at, ctx.timezone)}
                    </TD>
                    <TD>
                      <div className="flex gap-1">
                        <Button asChild variant="ghost" size="sm"><Link href={`/leads/${seq.lead_id}?tab=emails`}>View</Link></Button>
                        {seq.status === "draft" && approvedCount === totalEmails && totalEmails > 0 && (
                          <form action={async (fd: FormData) => { "use server"; await pushToApollo(fd); }}>
                            <input type="hidden" name="sequence_id" value={seq.id} />
                            <Button type="submit" size="sm" className="text-xs">Push to Apollo</Button>
                          </form>
                        )}
                      </div>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
          <div className="flex items-center justify-between border-t border-border px-4 py-3 text-sm text-muted-foreground">
            <span className="tabular">
              {((page - 1) * PAGE_SIZE + 1).toLocaleString()}–{Math.min(page * PAGE_SIZE, total).toLocaleString()} of {total.toLocaleString()}
            </span>
            <div className="flex gap-2">
              {page > 1 && <Button asChild variant="secondary" size="sm"><Link href={pageHref(page - 1)}>Previous</Link></Button>}
              {page < pages && <Button asChild variant="secondary" size="sm"><Link href={pageHref(page + 1)}>Next</Link></Button>}
            </div>
          </div>
        </Card>
      )}
    </>
  );
}
