import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, Phone, Calendar, UserCheck, Ban } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/form-controls";
import { PriorityBadge, ResearchStatusBadge } from "@/components/status-badge";
import { updateLeadPriority, recordConversion } from "@/app/(app)/research/actions";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime, formatNumber } from "@/lib/utils";
import { cn } from "@/lib/utils";
import { classifyFreshness } from "@/lib/research/scoring";
import type { FreshnessBands } from "@/lib/research/types";
import { ResearchTab } from "./research-tab";
import { EmailsTab } from "./emails-tab";
import { ActivityTab } from "./activity-tab";
import { StartResearchButton } from "./start-research-button";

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
  let caseStudyMatches: Array<Record<string, unknown>> = [];
  let emailSequence: Record<string, unknown> | null = null;
  let sequenceEmails: Array<Record<string, unknown>> = [];
  let emailVersions: Array<Record<string, unknown>> = [];

  if (tab === "emails") {
    const { data: seq } = await supabase
      .from("sequences")
      .select("id, status, chosen_initial_variant")
      .eq("lead_id", id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    emailSequence = seq;

    if (seq) {
      const [emailsRes, versionsRes] = await Promise.all([
        supabase
          .from("sequence_emails")
          .select("id, step, variant, purpose, subject, body, status, approved_at, approved_by, scheduled_at, created_at, approver:profiles!sequence_emails_approved_by_fkey(full_name)")
          .eq("sequence_id", seq.id)
          .order("step", { ascending: true })
          .order("variant", { ascending: true }),
        supabase
          .from("email_versions")
          .select("id, sequence_email_id, version, subject, body, source, feedback, created_at")
          .eq("org_id", ctx.orgId)
          .order("version", { ascending: false }),
      ]);

      sequenceEmails = (emailsRes.data ?? []).map((e) => ({
        ...e,
        approver: Array.isArray(e.approver) ? e.approver[0] : e.approver,
      }));
      emailVersions = versionsRes.data ?? [];
    }
  }

  if (tab === "case-studies") {
    const { data: matches } = await supabase
      .from("case_study_matches")
      .select("id, relevance_score, match_reason, case_study:case_studies(id, project_name, client_industry, business_problem, solution_delivered, technologies_used, relevant_services, project_outcomes, measurable_results, case_study_url)")
      .eq("lead_id", id)
      .order("relevance_score", { ascending: false });
    caseStudyMatches = (matches ?? []).map((m) => ({
      ...m,
      case_study: Array.isArray(m.case_study) ? m.case_study[0] : m.case_study,
    }));
  }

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
              <StartResearchButton
                leadId={id}
                label={lead.research_status === "new" ? "Start research" : "Re-research"}
              />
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
          {/* Priority & Status Management */}
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Priority & status</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-4">
                {/* Manual priority override */}
                <form action={async (fd: FormData) => { "use server"; await updateLeadPriority(fd); }} className="flex items-end gap-2">
                  <input type="hidden" name="lead_id" value={id} />
                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted-foreground">Priority</label>
                    <Select name="priority" defaultValue={lead.manual_priority ?? lead.priority ?? ""} className="w-32">
                      <option value="">Auto</option>
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent</option>
                    </Select>
                  </div>
                  <Button type="submit" variant="secondary" size="sm">Set priority</Button>
                </form>

                {/* Quick status changes */}
                <div className="flex flex-wrap items-end gap-2">
                  <label className="mb-1 block w-full text-xs font-medium text-muted-foreground">Quick actions</label>
                  <form action={async (fd: FormData) => { "use server"; await recordConversion(fd); }}>
                    <input type="hidden" name="lead_id" value={id} />
                    <input type="hidden" name="event_type" value="reply_received" />
                    <Button type="submit" variant="secondary" size="sm"><UserCheck className="size-3.5" /> Mark interested</Button>
                  </form>
                  <form action={async (fd: FormData) => { "use server"; await recordConversion(fd); }}>
                    <input type="hidden" name="lead_id" value={id} />
                    <input type="hidden" name="event_type" value="meeting_booked" />
                    <Button type="submit" variant="secondary" size="sm"><Calendar className="size-3.5" /> Meeting booked</Button>
                  </form>
                  <form action={async (fd: FormData) => { "use server"; await recordConversion(fd); }}>
                    <input type="hidden" name="lead_id" value={id} />
                    <input type="hidden" name="event_type" value="call_scheduled" />
                    <Button type="submit" variant="secondary" size="sm"><Phone className="size-3.5" /> Call scheduled</Button>
                  </form>
                  <form action={async (fd: FormData) => { "use server"; await recordConversion(fd); }}>
                    <input type="hidden" name="lead_id" value={id} />
                    <input type="hidden" name="event_type" value="client_converted" />
                    <Button type="submit" variant="secondary" size="sm"><UserCheck className="size-3.5" /> Converted</Button>
                  </form>
                  <form action={async (fd: FormData) => {
                    "use server";
                    const { createClient: sc } = await import("@/lib/supabase/server");
                    const supabase = await sc();
                    await supabase.from("leads").update({ research_status: "do_not_contact" }).eq("id", fd.get("lead_id") as string);
                    const { revalidatePath } = await import("next/cache");
                    revalidatePath(`/leads/${fd.get("lead_id")}`);
                  }}>
                    <input type="hidden" name="lead_id" value={id} />
                    <Button type="submit" variant="ghost" size="sm" className="text-destructive"><Ban className="size-3.5" /> Do not contact</Button>
                  </form>
                </div>
              </div>
              {lead.priority_reason && (
                <p className="mt-2 text-xs text-muted-foreground">Priority reason: {lead.priority_reason}</p>
              )}
            </CardContent>
          </Card>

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
          latestRun={latestRun ? {
            ...latestRun,
            // summary is stored as a JSON string in the DB — parse it back to an object
            summary: typeof latestRun.summary === "string"
              ? (() => { try { return JSON.parse(latestRun.summary as string); } catch { return { why_contact: latestRun.summary }; } })()
              : latestRun.summary,
          } as Parameters<typeof ResearchTab>[0]["latestRun"] : null}
        />
      ) : tab === "case-studies" ? (
        caseStudyMatches.length > 0 ? (
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-foreground">
              Matched case studies ({caseStudyMatches.length})
            </h2>
            {caseStudyMatches.map((m) => {
              const cs = m.case_study as { id: string; project_name: string; client_industry: string | null; business_problem: string | null; solution_delivered: string | null; technologies_used: string[]; relevant_services: string[]; project_outcomes: string | null; measurable_results: string | null; case_study_url: string | null } | null;
              if (!cs) return null;
              return (
                <Card key={m.id as string}>
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <CardTitle>{cs.project_name}</CardTitle>
                      <div className="flex items-center gap-2">
                        <span className="tabular text-lg font-bold text-foreground">{m.relevance_score as number}</span>
                        <span className="text-xs text-muted-foreground">/ 100 relevance</span>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <p className="text-sm font-medium text-primary">{m.match_reason as string}</p>
                    <div className="grid gap-3 text-sm md:grid-cols-2">
                      {cs.client_industry && (
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Industry</p>
                          <p className="mt-0.5 text-foreground">{cs.client_industry}</p>
                        </div>
                      )}
                      {cs.business_problem && (
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Problem</p>
                          <p className="mt-0.5 text-foreground">{cs.business_problem}</p>
                        </div>
                      )}
                      {cs.solution_delivered && (
                        <div className="md:col-span-2">
                          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Solution</p>
                          <p className="mt-0.5 text-foreground">{cs.solution_delivered}</p>
                        </div>
                      )}
                      {cs.project_outcomes && (
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Outcomes</p>
                          <p className="mt-0.5 text-foreground">{cs.project_outcomes}</p>
                        </div>
                      )}
                      {cs.measurable_results && (
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Results</p>
                          <p className="mt-0.5 text-foreground">{cs.measurable_results}</p>
                        </div>
                      )}
                    </div>
                    {cs.case_study_url && (
                      <a href={cs.case_study_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">
                        View case study <ExternalLink className="size-3" />
                      </a>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-border bg-card px-6 py-14 text-center">
            <p className="text-sm font-semibold text-foreground">No case study matches yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {lead.research_status === "research_completed"
                ? "No matching case studies were found. Add more case studies to your library."
                : "Run research first. Claude will match case studies after analysing buying signals."}
            </p>
          </div>
        )
      ) : tab === "emails" ? (
        <EmailsTab
          leadId={id}
          sequence={emailSequence as Parameters<typeof EmailsTab>[0]["sequence"]}
          emails={sequenceEmails as Parameters<typeof EmailsTab>[0]["emails"]}
          versions={emailVersions as Parameters<typeof EmailsTab>[0]["versions"]}
          hasCompletedResearch={lead.research_status !== "new" && lead.research_status !== "queued" && lead.research_status !== "researching" && lead.research_status !== "failed"}
        />
      ) : tab === "activity" ? (
        <ActivityTab leadId={id} orgId={ctx.orgId} timezone={ctx.timezone} />
      ) : null}
    </>
  );
}
