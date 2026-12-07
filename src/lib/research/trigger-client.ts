/**
 * Trigger research processing from the browser.
 * This calls the /api/research/process route which runs in its OWN
 * serverless invocation with maxDuration=300.
 *
 * The fetch is fire-and-forget from the browser's perspective —
 * we don't await it because the research queue polls for updates.
 * But crucially, the BROWSER's fetch won't get killed by Vercel
 * (unlike a fetch inside a server action).
 */
export function triggerResearchFromClient(runIds: string[]) {
  for (const runId of runIds) {
    fetch("/api/research/process", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ run_id: runId }),
      // keepalive ensures the request completes even if the page navigates
      keepalive: true,
    }).catch((err) => {
      console.error("Failed to trigger research for run", runId, err);
    });
  }
}
