"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FlaskConical, FolderPlus, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/form-controls";
import { triggerResearchForLeads } from "@/lib/research/trigger-client";

/**
 * Toolbar that appears above the leads table when checkboxes are checked.
 * Supports: start research, bulk assign to campaign.
 */
export function LeadsToolbar({
  selectedIds,
  onClear,
  campaigns,
}: {
  selectedIds: string[];
  onClear: () => void;
  campaigns?: { id: string; name: string }[];
}) {
  const [isPending, setIsPending] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [assignCampaign, setAssignCampaign] = useState("");
  const [result, setResult] = useState<{ started: number; errors: string[] } | null>(null);
  const [assignResult, setAssignResult] = useState<string | null>(null);
  const router = useRouter();

  if (selectedIds.length === 0) return null;

  const handleResearch = async () => {
    setIsPending(true);
    setResult(null);
    const { started, errors } = await triggerResearchForLeads(selectedIds);
    setResult({ started: started.length, errors });
    setIsPending(false);
    router.refresh();
    if (started.length > 0) {
      setTimeout(() => { setResult(null); onClear(); }, 3000);
    }
  };

  const handleAssignCampaign = async () => {
    if (!assignCampaign) return;
    setAssigning(true);
    setAssignResult(null);
    try {
      const res = await fetch("/api/leads/bulk-assign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lead_ids: selectedIds, campaign_id: assignCampaign }),
      });
      const data = await res.json();
      if (res.ok) {
        setAssignResult(`Assigned ${data.count ?? selectedIds.length} leads to campaign`);
        router.refresh();
        setTimeout(() => { setAssignResult(null); onClear(); }, 3000);
      } else {
        setAssignResult(data.error || "Failed to assign");
      }
    } catch (err) {
      setAssignResult("Network error");
    } finally {
      setAssigning(false);
    }
  };

  return (
    <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-3 py-2.5">
      <span className="text-sm font-medium text-muted-foreground">
        {selectedIds.length} lead{selectedIds.length > 1 ? "s" : ""} selected
      </span>

      <div className="flex items-center gap-2">
        <Button type="button" size="sm" disabled={isPending} onClick={handleResearch}>
          {isPending ? <Loader2 className="size-3.5 animate-spin" /> : <FlaskConical className="size-3.5" />}
          {isPending ? "Researching…" : "Start research"}
        </Button>

        {campaigns && campaigns.length > 0 && (
          <div className="flex items-center gap-1.5">
            <Select
              value={assignCampaign}
              onChange={(e) => setAssignCampaign(e.target.value)}
              className="h-8 w-40 text-xs"
              aria-label="Assign to campaign"
            >
              <option value="">Assign to campaign…</option>
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </Select>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={!assignCampaign || assigning}
              onClick={handleAssignCampaign}
            >
              {assigning ? <Loader2 className="size-3.5 animate-spin" /> : <FolderPlus className="size-3.5" />}
              Assign
            </Button>
          </div>
        )}
      </div>

      <Button type="button" variant="ghost" size="sm" onClick={onClear} disabled={isPending || assigning}>
        Clear
      </Button>

      {result && result.started > 0 && (
        <span className="text-sm text-success">Completed {result.started} job{result.started !== 1 ? "s" : ""}</span>
      )}
      {result?.errors.length ? (
        <span className="text-sm text-destructive">{result.errors[0]}</span>
      ) : null}
      {assignResult && (
        <span className={`text-sm ${assignResult.includes("Failed") || assignResult.includes("error") ? "text-destructive" : "text-success"}`}>
          {assignResult}
        </span>
      )}
    </div>
  );
}
