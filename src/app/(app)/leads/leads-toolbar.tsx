"use client";

import { useState, useTransition } from "react";
import { FlaskConical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { startResearch } from "@/app/(app)/research/actions";
import { triggerResearchFromClient } from "@/lib/research/trigger-client";

/**
 * Toolbar that appears above the leads table when checkboxes are checked.
 * Calls the startResearch server action (creates runs), then triggers
 * the research API route from the browser.
 */
export function LeadsToolbar({
  selectedIds,
  onClear,
}: {
  selectedIds: string[];
  onClear: () => void;
}) {
  const [isPending, startTransition] = useTransition();
  const [result, setResult] = useState<{ ok?: boolean; started?: number; skipped?: number; error?: string } | null>(null);

  if (selectedIds.length === 0) return null;

  const handleResearch = () => {
    startTransition(async () => {
      const fd = new FormData();
      for (const id of selectedIds) {
        fd.append("lead_id", id);
      }
      const res = await startResearch(fd);
      setResult(res);

      // Trigger research processing from the browser.
      // The server action only creates the runs — this fetch actually
      // starts the research in a separate serverless invocation.
      if (res.ok && res.runIds?.length) {
        triggerResearchFromClient(res.runIds);
      }

      if (res.ok) {
        setTimeout(() => {
          setResult(null);
          onClear();
        }, 3000);
      }
    });
  };

  return (
    <div className="mb-3 flex items-center gap-3 rounded-md border border-border bg-card px-3 py-2">
      <span className="text-sm text-muted-foreground">
        {selectedIds.length} lead{selectedIds.length > 1 ? "s" : ""} selected
      </span>
      <Button
        type="button"
        size="sm"
        disabled={isPending}
        onClick={handleResearch}
      >
        <FlaskConical className="size-3.5" />
        {isPending ? "Starting…" : "Start research"}
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onClear}>
        Clear
      </Button>
      {result?.ok && (
        <span className="text-sm text-success">
          Started {result.started} job{result.started !== 1 ? "s" : ""}
          {result.skipped ? `, ${result.skipped} skipped (already running)` : ""}
        </span>
      )}
      {result?.error && (
        <span className="text-sm text-destructive">{result.error}</span>
      )}
    </div>
  );
}

/**
 * Checkbox for a single lead row.
 */
export function LeadCheckbox({
  leadId,
  checked,
  onChange,
}: {
  leadId: string;
  checked: boolean;
  onChange: (id: string, checked: boolean) => void;
}) {
  return (
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(leadId, e.target.checked)}
      className="size-4 rounded border-border text-primary accent-primary"
      aria-label="Select lead"
    />
  );
}
