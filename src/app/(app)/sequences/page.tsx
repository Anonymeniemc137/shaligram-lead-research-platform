import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { SequenceStatusBadge } from "@/components/status-badge";
import { getSessionContext, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";
import { pushToApollo } from "@/app/(app)/emails/apollo-actions";

export const metadata: Metadata = { title: "Sequences" };

export default async function SequencesPage() {
  const ctx = await getSessionContext();
  const admin = isAdmin(ctx);
  const supabase = await createClient();

  const { data: sequences } = await supabase
    .from("sequences")
    .select(`
      id, lead_id, status, chosen_initial_variant, created_at, updated_at,
      lead:leads!inner(first_name, last_name, email, company_name, opportunity_score),
      owner:profiles!sequences_owner_id_fkey(full_name, email),
      emails:sequence_emails(id, status)
    `)
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: false })
    .limit(100);

  return (
    <>
      <PageHeader
        title="Sequences"
        description="Email sequences generated for each researched prospect."
      />

      {!sequences?.length ? (
        <EmptyState
          icon={null}
          title="No sequences yet"
          description="Sequences are created automatically when research completes for a prospect."
        />
      ) : (
        <Card>
          <Table>
            <THead>
              <TR>
                <TH>Prospect</TH>
                <TH>Company</TH>
                <TH>Score</TH>
                <TH>Status</TH>
                <TH>Emails</TH>
                <TH>Approved</TH>
                <TH>Version</TH>
                {admin ? <TH>BA</TH> : null}
                <TH>Created</TH>
                <TH />
              </TR>
            </THead>
            <TBody>
              {(sequences ?? []).map((seq) => {
                const lead = seq.lead as unknown as { first_name: string | null; last_name: string | null; email: string; company_name: string; opportunity_score: number | null };
                const owner = seq.owner as unknown as { full_name: string | null; email: string } | null;
                const emails = seq.emails as unknown as { id: string; status: string }[];
                const name = lead ? [lead.first_name, lead.last_name].filter(Boolean).join(" ") || lead.email : "Unknown";
                const totalEmails = emails?.length ?? 0;
                const approvedCount = emails?.filter((e) => e.status === "approved" || e.status === "scheduled" || e.status === "sent").length ?? 0;

                return (
                  <TR key={seq.id}>
                    <TD>
                      <Link
                        href={`/leads/${seq.lead_id}?tab=emails`}
                        className="font-medium text-foreground hover:text-primary hover:underline"
                      >
                        {name}
                      </Link>
                    </TD>
                    <TD className="text-muted-foreground">{lead?.company_name}</TD>
                    <TD className="tabular font-medium">{lead?.opportunity_score ?? "—"}</TD>
                    <TD><SequenceStatusBadge status={seq.status} /></TD>
                    <TD className="tabular text-muted-foreground">{totalEmails}</TD>
                    <TD className="tabular">
                      <span className={approvedCount === totalEmails && totalEmails > 0 ? "text-success" : "text-muted-foreground"}>
                        {approvedCount}/{totalEmails}
                      </span>
                    </TD>
                    <TD className="text-muted-foreground">
                      {seq.chosen_initial_variant ? `Version ${seq.chosen_initial_variant}` : "Not chosen"}
                    </TD>
                    {admin ? <TD className="text-muted-foreground">{owner?.full_name ?? owner?.email ?? "—"}</TD> : null}
                    <TD className="whitespace-nowrap text-muted-foreground">
                      {formatDateTime(seq.created_at, ctx.timezone)}
                    </TD>
                    <TD>
                      <div className="flex gap-1">
                        <Button asChild variant="ghost" size="sm">
                          <Link href={`/leads/${seq.lead_id}?tab=emails`}>View</Link>
                        </Button>
                        {seq.status === "draft" && approvedCount === totalEmails && totalEmails > 0 && (
                          <form action={async (fd: FormData) => { "use server"; await pushToApollo(fd); }}>
                            <input type="hidden" name="sequence_id" value={seq.id} />
                            <Button type="submit" size="sm" className="text-xs">
                              Push to Apollo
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
      )}
    </>
  );
}
