"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FlaskConical, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { triggerResearchForLeads } from "@/lib/research/trigger-client";

/**
 * Calls the research API route directly from the browser.
 * The API route creates the run AND processes it in one go.
 * No server actions involved — avoids every Vercel lifecycle issue.
 */
export function StartResearchButton({ leadId, label }: { leadId: string; label: string }) {
  const [status, setStatus] = useState<"idle" | "starting" | "running" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const router = useRouter();

  const handleClick = async () => {
    setStatus("starting");
    setErrorMsg(null);

    // The API route creates the run + starts processing.
    // It returns quickly once the run is created, but the actual
    // research happens in the same invocation (maxDuration=300).
    // We DON'T await the full research — just the initial response.
    try {
      const res = await fetch("/api/research/process", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lead_id: leadId }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
        setStatus("error");
        setErrorMsg(data.error || `Request failed with status ${res.status}`);
        return;
      }

      // Research completed successfully
      setStatus("idle");
      router.refresh();
    } catch (err) {
      setStatus("error");
      setErrorMsg(err instanceof Error ? err.message : "Network error");
    }
  };

  const isPending = status === "starting" || status === "running";

  return (
    <div className="flex items-center gap-2">
      <Button type="button" variant="secondary" size="sm" disabled={isPending} onClick={handleClick}>
        {isPending ? <Loader2 className="size-3.5 animate-spin" /> : <FlaskConical className="size-3.5" />}
        {isPending ? "Researching…" : label}
      </Button>
      {errorMsg && <span className="text-xs text-destructive">{errorMsg}</span>}
    </div>
  );
}
