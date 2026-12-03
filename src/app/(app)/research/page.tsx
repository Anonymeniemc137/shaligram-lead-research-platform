import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ResearchQueue } from "./research-queue";

export const metadata: Metadata = { title: "Research queue" };

export default async function ResearchQueuePage() {
  const ctx = await getSessionContext();
  const supabase = await createClient();

  // Load all active runs + recently completed ones
  const { data: runs } = await supabase
    .from("research_runs")
    .select(`
      id, lead_id, status, attempt, error, model,
      input_tokens, output_tokens, web_searches, cost_usd,
      queued_at, started_at, finished_at,
      lead:leads!inner(first_name, last_name, email, company_name)
    `)
    .eq("org_id", ctx.orgId)
    .order("queued_at", { ascending: false })
    .limit(200);

  // Normalize the lead join (Supabase returns object for !inner, but TS sees array)
  const normalizedRuns = (runs ?? []).map((r) => ({
    ...r,
    lead: (Array.isArray(r.lead) ? r.lead[0] : r.lead) as { first_name: string | null; last_name: string | null; email: string; company_name: string } | null,
  }));

  return (
    <>
      <PageHeader
        title="Research queue"
        description="Background research jobs and their progress. Jobs continue even if you close the browser."
      />
      <ResearchQueue
        initialRuns={normalizedRuns}
        orgId={ctx.orgId}
        timezone={ctx.timezone}
      />
    </>
  );
}
