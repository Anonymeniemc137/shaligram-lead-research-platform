import type { Metadata } from "next";
import Link from "next/link";
import { FileUp, ListChecks, Search } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/form-controls";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { PriorityBadge, RESEARCH_STATUS_OPTIONS, ResearchStatusBadge } from "@/components/status-badge";
import { getSessionContext, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Leads" };

const PAGE_SIZE = 50;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function LeadsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const q = one(params.q).trim();
  const status = one(params.status);
  const country = one(params.country).trim();
  const industry = one(params.industry).trim();
  const owner = one(params.owner);
  const page = Math.max(1, Number(one(params.page)) || 1);

  const ctx = await getSessionContext();
  const admin = isAdmin(ctx);
  const supabase = await createClient();

  let query = supabase
    .from("leads")
    .select(
      "id, first_name, last_name, email, title, company_name, company_domain, industry, country, employee_count, research_status, opportunity_score, priority, created_at, owner:profiles!leads_owner_id_fkey(full_name, email)",
      { count: "exact" },
    )
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  if (q) {
    const safe = q.replace(/[%,()]/g, " ");
    query = query.or(
      `email.ilike.%${safe}%,company_name.ilike.%${safe}%,first_name.ilike.%${safe}%,last_name.ilike.%${safe}%,title.ilike.%${safe}%`,
    );
  }
  if (status) query = query.eq("research_status", status);
  if (country) query = query.ilike("country", `%${country}%`);
  if (industry) query = query.ilike("industry", `%${industry}%`);
  if (admin && owner) query = query.eq("owner_id", owner);

  const [{ data: leads, count, error }, { data: members }] = await Promise.all([
    query,
    admin
      ? supabase.from("memberships").select("user_id, profiles(full_name, email)").eq("org_id", ctx.orgId)
      : Promise.resolve({ data: null }),
  ]);

  const total = count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilters = Boolean(q || status || country || industry || owner);

  const pageHref = (p: number) => {
    const sp = new URLSearchParams();
    if (q) sp.set("q", q);
    if (status) sp.set("status", status);
    if (country) sp.set("country", country);
    if (industry) sp.set("industry", industry);
    if (owner) sp.set("owner", owner);
    sp.set("page", String(p));
    return `/leads?${sp.toString()}`;
  };

  return (
    <>
      <PageHeader
        title="Leads"
        description={admin ? "All leads in your organisation." : "Your leads. Other BAs’ leads are not visible to you."}
        actions={
          <Button asChild>
            <Link href="/leads/upload">
              <FileUp aria-hidden /> Upload leads
            </Link>
          </Button>
        }
      />

      <form className="mb-4 flex flex-wrap items-end gap-2" role="search" aria-label="Filter leads">
        <div className="relative min-w-64 flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input name="q" defaultValue={q} placeholder="Search name, email, company, title" aria-label="Search" className="pl-8" />
        </div>
        <Select name="status" defaultValue={status} aria-label="Research status" className="w-48">
          <option value="">All statuses</option>
          {RESEARCH_STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
        <Input name="country" defaultValue={country} placeholder="Country" aria-label="Country" className="w-36" />
        <Input name="industry" defaultValue={industry} placeholder="Industry" aria-label="Industry" className="w-40" />
        {admin && members ? (
          <Select name="owner" defaultValue={owner} aria-label="BA" className="w-44">
            <option value="">All BAs</option>
            {members.map((m) => {
              const p = m.profiles as unknown as { full_name: string | null; email: string } | null;
              return (
                <option key={m.user_id} value={m.user_id}>
                  {p?.full_name ?? p?.email}
                </option>
              );
            })}
          </Select>
        ) : null}
        <Button type="submit" variant="secondary">
          Apply
        </Button>
        {hasFilters ? (
          <Button asChild variant="ghost">
            <Link href="/leads">Clear</Link>
          </Button>
        ) : null}
      </form>

      {error ? (
        <p role="alert" className="rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive">
          Could not load leads: {error.message}
        </p>
      ) : !leads?.length ? (
        <EmptyState
          icon={<ListChecks />}
          title={hasFilters ? "No leads match these filters" : "No leads yet"}
          description={hasFilters ? "Try removing a filter." : "Upload a CSV or Excel file to add your first prospects."}
          action={
            hasFilters ? null : (
              <Button asChild>
                <Link href="/leads/upload">Upload leads</Link>
              </Button>
            )
          }
        />
      ) : (
        <Card>
          <Table>
            <THead>
              <TR>
                <TH>Contact</TH>
                <TH>Company</TH>
                <TH>Industry</TH>
                <TH>Country</TH>
                <TH className="text-right">Employees</TH>
                <TH>Research</TH>
                <TH className="text-right">Score</TH>
                <TH>Priority</TH>
                {admin ? <TH>BA</TH> : null}
                <TH>Added</TH>
              </TR>
            </THead>
            <TBody>
              {leads.map((lead) => {
                const ownerProfile = lead.owner as unknown as { full_name: string | null; email: string } | null;
                const name = [lead.first_name, lead.last_name].filter(Boolean).join(" ");
                return (
                  <TR key={lead.id}>
                    <TD>
                      <Link
                        href={`/leads/${lead.id}`}
                        className="font-medium text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {name || lead.email}
                      </Link>
                      <p className="text-xs text-muted-foreground">{lead.title ?? lead.email}</p>
                    </TD>
                    <TD>
                      {lead.company_name}
                      {lead.company_domain ? <p className="text-xs text-muted-foreground">{lead.company_domain}</p> : null}
                    </TD>
                    <TD className="text-muted-foreground">{lead.industry ?? "—"}</TD>
                    <TD className="text-muted-foreground">{lead.country ?? "—"}</TD>
                    <TD className="tabular text-right text-muted-foreground">{lead.employee_count?.toLocaleString() ?? "—"}</TD>
                    <TD>
                      <ResearchStatusBadge status={lead.research_status} />
                    </TD>
                    <TD className="tabular text-right font-medium">{lead.opportunity_score ?? "—"}</TD>
                    <TD>
                      <PriorityBadge priority={lead.priority} />
                    </TD>
                    {admin ? <TD className="text-muted-foreground">{ownerProfile?.full_name ?? ownerProfile?.email ?? "—"}</TD> : null}
                    <TD className="whitespace-nowrap text-muted-foreground">{formatDateTime(lead.created_at, ctx.timezone)}</TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
          <div className="flex items-center justify-between border-t border-border px-4 py-3 text-sm text-muted-foreground">
            <span className="tabular">
              {((page - 1) * PAGE_SIZE + 1).toLocaleString()}–{Math.min(page * PAGE_SIZE, total).toLocaleString()} of{" "}
              {total.toLocaleString()}
            </span>
            <div className="flex gap-2">
              {page > 1 ? (
                <Button asChild variant="secondary" size="sm">
                  <Link href={pageHref(page - 1)}>Previous</Link>
                </Button>
              ) : null}
              {page < pages ? (
                <Button asChild variant="secondary" size="sm">
                  <Link href={pageHref(page + 1)}>Next</Link>
                </Button>
              ) : null}
            </div>
          </div>
        </Card>
      )}
    </>
  );
}
