import type { Metadata } from "next";
import Link from "next/link";
import { FileUp, ListChecks, Search } from "lucide-react";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/form-controls";
import { RESEARCH_STATUS_OPTIONS } from "@/components/status-badge";
import { getSessionContext, isAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { LeadsTable } from "./leads-table";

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
  const campaign = one(params.campaign);
  const page = Math.max(1, Number(one(params.page)) || 1);

  const ctx = await getSessionContext();
  const admin = isAdmin(ctx);
  const supabase = await createClient();

  let query = supabase
    .from("leads")
    .select(
      "id, first_name, last_name, email, title, company_name, company_domain, industry, country, employee_count, research_status, opportunity_score, priority, campaign_id, created_at, owner:profiles!leads_owner_id_fkey(full_name, email)",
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
  if (campaign) query = query.eq("campaign_id", campaign);

  const [{ data: leads, count, error }, { data: members }, { data: campaigns }] = await Promise.all([
    query,
    admin
      ? supabase.from("memberships").select("user_id, profiles(full_name, email)").eq("org_id", ctx.orgId)
      : Promise.resolve({ data: null }),
    supabase.from("campaigns").select("id, name").eq("org_id", ctx.orgId).order("name"),
  ]);

  const total = count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilters = Boolean(q || status || country || industry || owner || campaign);

  const normalizedLeads = (leads ?? []).map((lead) => ({
    ...lead,
    owner: lead.owner as unknown as { full_name: string | null; email: string } | null,
  }));

  return (
    <>
      <PageHeader
        title="Leads"
        description={admin ? "All leads in your organisation. Select leads and start research." : "Your leads. Select leads and start research."}
        actions={
          <Button asChild>
            <Link href="/leads/upload">
              <FileUp aria-hidden /> Upload leads
            </Link>
          </Button>
        }
      />

      <form className="mb-4 flex flex-wrap items-end gap-2" role="search" aria-label="Filter leads">
        <div className="relative min-w-48 flex-1">
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input name="q" defaultValue={q} placeholder="Search name, email, company" aria-label="Search" className="pl-8" />
        </div>
        <Select name="status" defaultValue={status} aria-label="Research status" className="w-40">
          <option value="">All statuses</option>
          {RESEARCH_STATUS_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </Select>
        {campaigns?.length ? (
          <Select name="campaign" defaultValue={campaign} aria-label="Campaign" className="w-40">
            <option value="">All campaigns</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </Select>
        ) : null}
        <Input name="country" defaultValue={country} placeholder="Country" aria-label="Country" className="w-28" />
        <Input name="industry" defaultValue={industry} placeholder="Industry" aria-label="Industry" className="w-32" />
        {admin && members ? (
          <Select name="owner" defaultValue={owner} aria-label="BA" className="w-36">
            <option value="">All BAs</option>
            {members.map((m) => {
              const p = m.profiles as unknown as { full_name: string | null; email: string } | null;
              return <option key={m.user_id} value={m.user_id}>{p?.full_name ?? p?.email}</option>;
            })}
          </Select>
        ) : null}
        <Button type="submit" variant="secondary">Apply</Button>
        {hasFilters ? (
          <Button asChild variant="ghost"><Link href="/leads">Clear</Link></Button>
        ) : null}
      </form>

      {error ? (
        <p role="alert" className="rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive">
          Could not load leads: {error.message}
        </p>
      ) : !normalizedLeads.length ? (
        <EmptyState
          icon={<ListChecks />}
          title={hasFilters ? "No leads match these filters" : "No leads yet"}
          description={hasFilters ? "Try removing a filter." : "Upload a CSV or Excel file to add your first prospects."}
          action={hasFilters ? null : <Button asChild><Link href="/leads/upload">Upload leads</Link></Button>}
        />
      ) : (
        <LeadsTable
          leads={normalizedLeads}
          showAdmin={admin}
          timezone={ctx.timezone}
          page={page}
          pages={pages}
          total={total}
          filters={{ q, status, country, industry, owner, campaign }}
          campaigns={(campaigns ?? []).map((c) => ({ id: c.id, name: c.name }))}
        />
      )}
    </>
  );
}
