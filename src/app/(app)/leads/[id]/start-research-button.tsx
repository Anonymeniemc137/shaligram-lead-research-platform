"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FlaskConical, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/**
 * Calls POST /api/research/process directly from the browser.
 * The API route creates the run, cleans up stuck runs, and processes
 * the full research pipeline. The fetch awaits the full response
 * (up to 5 minutes on Vercel Pro).
 */
export function StartResearchButton({ leadId, label }: { leadId: string; label: string }) {
  const [status, setStatus] = useState<"idle" | "pending" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const router = useRouter();

  const handleClick = async () => {
    setStatus("pending");
    setErrorMsg(null);
    console.log("[StartResearch] Calling /api/research/process for lead:", leadId);

    try {
      const res = await fetch("/api/research/process", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lead_id: leadId }),
      });

      console.log("[StartResearch] Response status:", res.status);
      const data = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
      console.log("[StartResearch] Response body:", data);

      if (!res.ok) {
        setStatus("error");
        setErrorMsg(data.error || `Request failed (${res.status})`);
        return;
      }

      // Research completed
      setStatus("idle");
      router.refresh();
    } catch (err) {
      console.error("[StartResearch] Fetch failed:", err);
      setStatus("error");
      setErrorMsg(err instanceof Error ? err.message : "Network error — check the console");
    }
  };

  return (
    <div className="flex items-center gap-2">
      <Button type="button" variant="secondary" size="sm" disabled={status === "pending"} onClick={handleClick}>
        {status === "pending" ? <Loader2 className="size-3.5 animate-spin" /> : <FlaskConical className="size-3.5" />}
        {status === "pending" ? "Researching…" : label}
      </Button>
      {errorMsg && (
        <span className="max-w-sm truncate text-xs text-destructive" title={errorMsg}>{errorMsg}</span>
      )}
    </div>
  );
}
