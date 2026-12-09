import type { Metadata } from "next";
import Link from "next/link";
import { Check, X } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/form-controls";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { EmailStatusBadge, EMAIL_STATUS_OPTIONS } from "@/components/status-badge";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Email review" };

const PAGE_SIZE = 30;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function EmailReviewPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const statusFilter = one(params.status);
  const page = Math.max(1, Number(one(params.page)) || 1);
  const ctx = await getSessionContext();
  const supabase = await createClient();

  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;

  let query = supabase
    .from("sequence_emails")
    .select(`
      id, step, variant, subject, body, status, approved_at, scheduled_at, created_at,
      sequence:sequences!inner(id, lead_id, lead:leads!inner(first_name, last_name, email, company_name)),
      approver:profiles!sequence_emails_approved_by_fkey(full_name)
    `, { count: "exact" })
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: false })
    .range(from, to);

  if (statusFilter) {
    query = query.eq("status", statusFilter);
  } else {
    query = query.in("status", ["draft", "approved"]);
  }

  const { data: emails, count } = await query;
  const totalPages = Math.ceil((count ?? 0) / PAGE_SIZE);

  // Build page URL helper
  const pageUrl = (p: number) => {
    const parts = [`/emails?page=${p}`];
    if (statusFilter) parts.push(`status=${encodeURIComponent(statusFilter)}`);
    return parts.join("&");
  };

  return (
    <>
      <PageHeader
        title="Email review"
        description="Review research, edit drafts and approve each email before sending."
      />

      <form className="mb-4 flex items-end gap-2" role="search">
        <Select name="status" defaultValue={statusFilter} aria-label="Email status" className="w-48">
          <option value="">Draft + Approved</option>
          {EMAIL_STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </Select>
        <Button type="submit" variant="secondary">Filter</Button>
        {statusFilter && (
          <Button asChild variant="ghost">
            <Link href="/emails">Clear</Link>
          </Button>
        )}
      </form>

      {!emails?.length ? (
        <EmptyState
          icon={null}
          title="No emails to review"
          description="Emails appear here after research generates a draft sequence for a prospect."
        />
      ) : (
        <>
          <p className="mb-2 text-xs text-muted-foreground">
            Showing {from + 1}–{Math.min(from + emails.length, count ?? 0)} of {(count ?? 0).toLocaleString()} emails
          </p>
          <Card>
            <Table>
              <THead>
                <TR>
                  <TH>Prospect</TH>
                  <TH>Step</TH>
                  <TH>Subject</TH>
                  <TH>Status</TH>
                  <TH className="hidden md:table-cell">Approved by</TH>
                  <TH className="hidden lg:table-cell">Created</TH>
                  <TH />
                </TR>
              </THead>
              <TBody>
                {emails.map((email) => {
                  const seq = email.sequence as unknown as { id: string; lead_id: string; lead: { first_name: string | null; last_name: string | null; email: string; company_name: string } };
                  const lead = seq?.lead;
                  const name = lead ? [lead.first_name, lead.last_name].filter(Boolean).join(" ") || lead.email : "Unknown";
                  const approver = email.approver as unknown as { full_name: string | null } | null;

                  return (
                    <TR key={email.id}>
                      <TD>
                        <Link
                          href={`/leads/${seq?.lead_id}?tab=emails`}
                          className="font-medium text-foreground hover:text-primary hover:underline"
                        >
                          {name}
                        </Link>
                        <p className="text-xs text-muted-foreground">{lead?.company_name}</p>
                      </TD>
                      <TD>
                        <span className="tabular">{email.step}</span>
                        {email.variant === "B" && <Badge tone="info" className="ml-1">B</Badge>}
                      </TD>
                      <TD className="max-w-xs truncate">{email.subject}</TD>
                      <TD><EmailStatusBadge status={email.status} /></TD>
                      <TD className="hidden md:table-cell text-muted-foreground">{approver?.full_name ?? "—"}</TD>
                      <TD className="hidden lg:table-cell whitespace-nowrap text-muted-foreground">
                        {formatDateTime(email.created_at, ctx.timezone)}
                      </TD>
                      <TD>
                        <div className="flex gap-1">
                          {email.status === "draft" && (
                            <form action={async (fd: FormData) => { "use server"; const { approveEmail: a } = await import("./actions"); await a(fd); }}>
                              <input type="hidden" name="email_id" value={email.id} />
                              <input type="hidden" name="lead_id" value={seq?.lead_id ?? ""} />
                              <Button type="submit" variant="ghost" size="sm" className="text-success">
                                <Check className="size-3.5" /> Approve
                              </Button>
                            </form>
                          )}
                          {email.status === "approved" && (
                            <form action={async (fd: FormData) => { "use server"; const { rejectEmail: r } = await import("./actions"); await r(fd); }}>
                              <input type="hidden" name="email_id" value={email.id} />
                              <input type="hidden" name="lead_id" value={seq?.lead_id ?? ""} />
                              <Button type="submit" variant="ghost" size="sm" className="text-destructive">
                                <X className="size-3.5" /> Revoke
                              </Button>
                            </form>
                          )}
                        </div>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </Card>

          {/* Pagination */}
          {totalPages > 1 && (
            <nav aria-label="Pagination" className="mt-4 flex items-center justify-center gap-2">
              {page > 1 && (
                <Button asChild variant="ghost" size="sm"><Link href={pageUrl(page - 1)}>← Previous</Link></Button>
              )}
              <span className="text-sm text-muted-foreground">
                Page {page} of {totalPages}
              </span>
              {page < totalPages && (
                <Button asChild variant="ghost" size="sm"><Link href={pageUrl(page + 1)}>Next →</Link></Button>
              )}
            </nav>
          )}
        </>
      )}
    </>
  );
}
