import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, FlaskConical } from "lucide-react";
import { PageHeader, PhasePlaceholder } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PriorityBadge, ResearchStatusBadge } from "@/components/status-badge";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, formatNumber } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { classifyFreshness } from "@/lib/research/scoring";
import type { FreshnessBands } from "@/lib/research/types";
import { ResearchTab } from "./research-tab";

export const metadata: Metadata = { title: "Prospect" };

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "research", label: "Research & signals" },
  { key: "case-studies", label: "Case studies" },
  { key: "emails", label: "Email sequences" },
  { key: "activity", label: "Activity history" },
] as const;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[160px_minmax(0,1fr)] gap-3 py-1.5 text-sm">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-foreground">{children ?? "—"}</dd>
    </div>
  );
}

function ExtLink({ href }: { href: string | null }) {
  if (!href) return <>—</>;
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-primary hover:underline">
      {href.replace(/^https?:\/\/(www\.)?/, "")}
      <ExternalLink aria-hidden className="size-3" />
    </a>
  );
}

export default async function LeadDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const tab = (typeof sp.tab === "string" ? sp.tab : "overview") as (typeof TABS)[number]["key"];

  const ctx = await getSessionContext();
  const supabase = await createClient();
  const { data: lead } = await supabase
    .from("leads")
    .select("*, owner:profiles!leads_owner_id_fkey(full_name, email), import:lead_imports(file_name)")
    .eq("id", id)
    .maybeSingle();
  if (!lead) notFound();

  const name = [lead.first_name, lead.last_name].filter(Boolean).join(" ") || lead.email;
  const owner = lead.owner as unknown as { full_name: string | null; email: string } | null;
  const importFile = (lead.import as unknown as { file_name: string } | null)?.file_name;
  const raw = Object.entries((lead.raw as Record<string, string>) ?? {});

  // Load research data for the research tab
  let signals: Array<Record<string, unknown>> = [];
  let latestScore: Record<string, unknown> | null = null;
  let latestRun: Record<string, unknown> | null = null;

  if (tab === "research") {
    // Load org freshness bands for classifying signal age
    const { data: org } = await supabase
      .from("organizations")
      .select("freshness_bands")
      .eq("id", ctx.orgId)
      .single();
    const freshnessBands = (org?.freshness_bands as FreshnessBands) ?? { recent: 30, relevant: 90, older: 180 };

    const [signalsRes, scoreRes, runRes] = await Promise.all([
      supabase
        .from("signals")
        .select("*")
        .eq("lead_id", id)
        .order("discovered_at", { ascending: false }),
      supabase
        .from("lead_scores")
        .select("*")
        .eq("lead_id", id)
        .order("computed_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("research_runs")
        .select("id, status, summary, model, input_tokens, output_tokens, web_searches, cost_usd, finished_at")
        .eq("lead_id", id)
        .order("queued_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    // Add freshness band to each signal
    signals = (signalsRes.data ?? []).map((s) => ({
      ...s,
      freshness: classifyFreshness(s.source_published_at, freshnessBands),
    }));
    latestScore = scoreRes.data;
    latestRun = runRes.data;
  }

  const canResearch = lead.research_status !== "queued" && lead.research_status !== "researching";

  return (
    <>
      <Link href="/leads" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft aria-hidden className="size-4" /> Leads
      </Link>
      <PageHeader
        title={name}
        description={[lead.title, lead.company_name].filter(Boolean).join(" · ")}
        actions={
          <div className="flex items-center gap-3">
            {canResearch && (
              <form action={async (fd: FormData) => {
                "use server";
                const { startResearch: start } = await import("@/app/(app)/research/actions");
                await start(fd);
              }}>
                <input type="hidden" name="lead_id" value={id} />
                <Button type="submit" variant="secondary" size="sm">
                  <FlaskConical className="size-3.5" /> {lead.research_status === "new" ? "Start research" : "Re-research"}
                </Button>
              </form>
            )}
            <ResearchStatusBadge status={lead.research_status} />
            <div className="text-right">
              <p className="text-xs text-muted-foreground">Opportunity score</p>
              <p className="tabular text-lg font-semibold">{lead.opportunity_score ?? "—"}</p>
            </div>
            <PriorityBadge priority={lead.priority} />
          </div>
        }
      />

      <nav aria-label="Prospect sections" className="mb-5 flex gap-1 border-b border-border">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/leads/${id}?tab=${t.key}`}
            aria-current={tab === t.key ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-sm transition-colors duration-150",
              tab === t.key
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === "overview" ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Contact</CardTitle>
            </CardHeader>
            <CardContent>
              <dl>
                <Row label="Email">{lead.email}</Row>
                <Row label="Job title">{lead.title}</Row>
                <Row label="Seniority">{lead.seniority}</Row>
                <Row label="Corporate phone">{lead.corporate_phone}</Row>
                <Row label="LinkedIn">
                  <ExtLink href={lead.person_linkedin_url} />
                </Row>
                <Row label="Location">{[lead.city, lead.state, lead.country].filter(Boolean).join(", ") || null}</Row>
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Company</CardTitle>
            </CardHeader>
            <CardContent>
              <dl>
                <Row label="Company">{lead.company_name}</Row>
                <Row label="Website">
                  <ExtLink href={lead.company_website} />
                </Row>
                <Row label="Company LinkedIn">
                  <ExtLink href={lead.company_linkedin_url} />
                </Row>
                <Row label="Industry">{lead.industry}</Row>
                <Row label="Employees">{formatNumber(lead.employee_count)}</Row>
                <Row label="Company phone">{lead.company_phone}</Row>
                <Row label="Total funding">{lead.total_funding ? `$${formatNumber(lead.total_funding)}` : null}</Row>
                <Row label="Annual revenue">
                  {lead.annual_revenue ? (
                    <>
                      ${formatNumber(lead.annual_revenue)}{" "}
                      <span className="text-xs text-muted-foreground">(as supplied in the file; not verified)</span>
                    </>
                  ) : null}
                </Row>
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Record</CardTitle>
            </CardHeader>
            <CardContent>
              <dl>
                <Row label="BA">{owner?.full_name ?? owner?.email}</Row>
                <Row label="Imported from">{importFile}</Row>
                <Row label="Added">{formatDateTime(lead.created_at, ctx.timezone)}</Row>
                <Row label="Last researched">{formatDateTime(lead.last_researched_at, ctx.timezone)}</Row>
                <Row label="Service opportunity">{lead.service_opportunity}</Row>
                <Row label="Estimated value">
                  {lead.estimated_value_usd ? `$${formatNumber(lead.estimated_value_usd)}` : null}
                </Row>
                <Row label="Notes">{lead.notes}</Row>
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Original imported row</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="mb-2 text-xs text-muted-foreground">Exactly as uploaded. Never changed by research.</p>
              <dl>
                {raw.map(([k, v]) => (
                  <Row key={k} label={k}>
                    {v || <span className="text-muted-foreground">empty</span>}
                  </Row>
                ))}
              </dl>
            </CardContent>
          </Card>
        </div>
      ) : tab === "research" ? (
        <ResearchTab
          leadId={id}
          signals={signals as Parameters<typeof ResearchTab>[0]["signals"]}
          latestScore={latestScore as Parameters<typeof ResearchTab>[0]["latestScore"]}
          latestRun={latestRun as Parameters<typeof ResearchTab>[0]["latestRun"]}
        />
      ) : tab === "case-studies" ? (
        <PhasePlaceholder
          phase="Phase 3 · Case studies"
          title="The 2–3 best-matching case studies will appear here"
          items={["Why each case study matches this prospect", "Only case studies from your library are ever used"]}
        />
      ) : tab === "emails" ? (
        <PhasePlaceholder
          phase="Phase 3 · Emails"
          title="The email sequence will appear here"
          items={["Two versions of the first email to compare", "Four follow-ups", "Per-email approval and scheduling"]}
        />
      ) : (
        <PhasePlaceholder
          phase="Phase 3–4"
          title="Activity history will appear here"
          items={["Research runs, edits, approvals and sends for this prospect"]}
        />
      )}
    </>
  );
}
