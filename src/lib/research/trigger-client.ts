/**
 * Start research for leads directly from the browser.
 * Calls POST /api/research/process with { lead_id } for each lead.
 * The API route creates the run AND processes it in one serverless invocation
 * (maxDuration=300). No server action involved — avoids the Vercel
 * function-lifecycle problem entirely.
 *
 * Returns a promise that resolves when ALL requests have been dispatched
 * (not when research completes — the research queue polls for that).
 */
export async function triggerResearchForLeads(leadIds: string[]): Promise<{ started: string[]; errors: string[] }> {
  const started: string[] = [];
  const errors: string[] = [];

  // Process one at a time to avoid hitting rate limits
  for (const leadId of leadIds) {
    try {
      const res = await fetch("/api/research/process", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lead_id: leadId }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        console.error(`Research API error for lead ${leadId}:`, data);
        errors.push(data.error || `HTTP ${res.status}`);
      } else {
        started.push(leadId);
      }
    } catch (err) {
      console.error(`Failed to call research API for lead ${leadId}:`, err);
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  return { started, errors };
}

/**
 * Trigger research for an already-created run by its ID.
 */
export async function triggerResearchForRun(runId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch("/api/research/process", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ run_id: runId }),
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
      console.error(`Research API error for run ${runId}:`, data);
      return { ok: false, error: data.error || `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    console.error(`Failed to call research API for run ${runId}:`, err);
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
