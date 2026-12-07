"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FlaskConical, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { triggerResearchForLeads } from "@/lib/research/trigger-client";

/**
 * Toolbar that appears above the leads table when checkboxes are checked.
 * Calls the research API directly from the browser — no server actions.
 * Each lead gets its own API call → its own serverless invocation.
 */
export function LeadsToolbar({
  selectedIds,
  onClear,
}: {
  selectedIds: string[];
  onClear: () => void;
}) {
  const [isPending, setIsPending] = useState(false);
  const [result, setResult] = useState<{ started: number; errors: string[] } | null>(null);
  const router = useRouter();

  if (selectedIds.length === 0) return null;

  const handleResearch = async () => {
    setIsPending(true);
    setResult(null);

    // Call the API route directly for each lead.
    // The API creates the run AND processes research in one invocation.
    // We process sequentially to show progress and avoid rate limits.
    const { started, errors } = await triggerResearchForLeads(selectedIds);

    setResult({ started: started.length, errors });
    setIsPending(false);
    router.refresh();

    if (started.length > 0) {
      setTimeout(() => {
        setResult(null);
        onClear();
      }, 3000);
    }
  };

  return (
    <div className="mb-3 flex flex-wrap items-center gap-3 rounded-md border border-border bg-card px-3 py-2">
      <span className="text-sm text-muted-foreground">
        {selectedIds.length} lead{selectedIds.length > 1 ? "s" : ""} selected
      </span>
      <Button
        type="button"
        size="sm"
        disabled={isPending}
        onClick={handleResearch}
      >
        {isPending ? <Loader2 className="size-3.5 animate-spin" /> : <FlaskConical className="size-3.5" />}
        {isPending ? "Researching…" : "Start research"}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onClear} disabled={isPending}>
        Clear
      </Button>
      {result && result.started > 0 && (
        <span className="text-sm text-success">
          Completed {result.started} job{result.started !== 1 ? "s" : ""}
        </span>
      )}
      {result?.errors.length ? (
        <span className="text-sm text-destructive">{result.errors[0]}</span>
      ) : null}
    </div>
  );
}
