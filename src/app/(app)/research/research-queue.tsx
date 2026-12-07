"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Clock, Loader2, RotateCcw, Trash2, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { retryResearch, cancelResearchRun, clearQueue, cancelStuckRuns } from "./actions";

type Lead = { first_name: string | null; last_name: string | null; email: string; company_name: string };
type Run = {
  id: string;
  lead_id: string;
  status: string;
  attempt: number;
  error: string | null;
  model: string | null;
  input_tokens: number;
  output_tokens: number;
  web_searches: number;
  cost_usd: number;
  queued_at: string;
  started_at: string | null;
  finished_at: string | null;
  lead: Lead | null;
};

function StatusIcon({ status }: { status: string }) {
  switch (status) {
    case "queued":
      return <Clock className="size-4 text-muted-foreground" />;
    case "running":
      return <Loader2 className="size-4 animate-spin text-info" />;
    case "completed":
      return <CheckCircle2 className="size-4 text-success" />;
    case "failed":
      return <AlertCircle className="size-4 text-destructive" />;
    default:
      return null;
  }
}

function StatusBadge({ status }: { status: string }) {
  const tones: Record<string, "neutral" | "info" | "success" | "danger"> = {
    queued: "neutral",
    running: "info",
    completed: "success",
    failed: "danger",
  };
  const labels: Record<string, string> = {
    queued: "Queued",
    running: "Researching…",
    completed: "Completed",
    failed: "Failed",
  };
  return (
    <Badge tone={tones[status] ?? "neutral"}>
      <StatusIcon status={status} />
      {labels[status] ?? status}
    </Badge>
  );
}

function formatTime(value: string | null, tz: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: tz,
  }).format(new Date(value));
}

function duration(start: string | null, end: string | null) {
  if (!start) return "—";
  const ms = (end ? new Date(end).getTime() : Date.now()) - new Date(start).getTime();
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

export function ResearchQueue({
  initialRuns,
  orgId,
  timezone,
}: {
  initialRuns: Run[];
  orgId: string;
  timezone: string;
}) {
  const [runs, setRuns] = useState<Run[]>(initialRuns);
  const hasActive = runs.some((r) => r.status === "queued" || r.status === "running");

  // Poll for updates when there are active runs
  const poll = useCallback(async () => {
    try {
      const res = await fetch(`/api/research/status?org_id=${orgId}`);
      if (res.ok) {
        const data = await res.json();
        setRuns(data.runs);
      }
    } catch { /* network error, skip */ }
  }, [orgId]);

  useEffect(() => {
    if (!hasActive) return;
    const id = setInterval(poll, 3000);
    return () => clearInterval(id);
  }, [hasActive, poll]);

  const stats = {
    queued: runs.filter((r) => r.status === "queued").length,
    running: runs.filter((r) => r.status === "running").length,
    completed: runs.filter((r) => r.status === "completed").length,
    failed: runs.filter((r) => r.status === "failed").length,
  };

  const totalCost = runs.reduce((s, r) => s + (r.cost_usd ?? 0), 0);

  return (
    <div className="space-y-4">
      {/* Stats bar */}
      <div className="flex flex-wrap gap-4 text-sm">
        {stats.running > 0 && (
          <span className="flex items-center gap-1.5">
            <Loader2 className="size-3.5 animate-spin text-info" />
            {stats.running} running
          </span>
        )}
        {stats.queued > 0 && (
          <span className="text-muted-foreground">{stats.queued} queued</span>
        )}
        <span className="text-muted-foreground">{stats.completed} completed</span>
        {stats.failed > 0 && (
          <span className="text-destructive">{stats.failed} failed</span>
        )}
        {totalCost > 0 && (
          <span className="tabular text-muted-foreground">
            Total cost: ${totalCost.toFixed(4)}
          </span>
        )}
        <div className="ml-auto flex gap-2">
          {stats.running > 0 && (
            <form action={async () => { const r = await cancelStuckRuns(); if (r.cleared) window.location.reload(); }}>
              <Button type="submit" variant="ghost" size="sm" className="text-warning">
                <AlertCircle className="size-3.5" /> Cancel stuck
              </Button>
            </form>
          )}
          {stats.queued > 0 && (
            <form action={async () => { const r = await clearQueue(); if (r.ok) window.location.reload(); }}>
              <Button type="submit" variant="ghost" size="sm" className="text-destructive">
                <Trash2 className="size-3.5" /> Clear {stats.queued} queued
              </Button>
            </form>
          )}
        </div>
      </div>

      {runs.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card px-6 py-14 text-center">
          <p className="text-sm font-semibold text-foreground">No research jobs yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Go to <Link href="/leads" className="text-primary hover:underline">Leads</Link>, select
            prospects and click Start research.
          </p>
        </div>
      ) : (
        <Card>
          <Table>
            <THead>
              <TR>
                <TH>Prospect</TH>
                <TH>Company</TH>
                <TH>Status</TH>
                <TH>Attempt</TH>
                <TH className="text-right">Tokens</TH>
                <TH className="text-right">Searches</TH>
                <TH className="text-right">Cost</TH>
                <TH>Duration</TH>
                <TH>Queued</TH>
                <TH />
              </TR>
            </THead>
            <TBody>
              {runs.map((run) => {
                const lead = run.lead;
                const name = lead
                  ? [lead.first_name, lead.last_name].filter(Boolean).join(" ") || lead.email
                  : "Unknown";
                return (
                  <TR key={run.id}>
                    <TD>
                      <Link
                        href={`/leads/${run.lead_id}?tab=research`}
                        className="font-medium text-foreground hover:text-primary hover:underline"
                      >
                        {name}
                      </Link>
                    </TD>
                    <TD className="text-muted-foreground">{lead?.company_name ?? "—"}</TD>
                    <TD>
                      <StatusBadge status={run.status} />
                      {run.error && (
                        <p className="mt-1 max-w-xs truncate text-xs text-destructive" title={run.error}>
                          {run.error}
                        </p>
                      )}
                    </TD>
                    <TD className="tabular text-muted-foreground">{run.attempt}</TD>
                    <TD className="tabular text-right text-muted-foreground">
                      {run.input_tokens + run.output_tokens > 0
                        ? (run.input_tokens + run.output_tokens).toLocaleString()
                        : "—"}
                    </TD>
                    <TD className="tabular text-right text-muted-foreground">
                      {run.web_searches || "—"}
                    </TD>
                    <TD className="tabular text-right text-muted-foreground">
                      {run.cost_usd > 0 ? `$${run.cost_usd.toFixed(4)}` : "—"}
                    </TD>
                    <TD className="tabular text-muted-foreground">
                      {duration(run.started_at, run.finished_at)}
                    </TD>
                    <TD className="whitespace-nowrap text-muted-foreground">
                      {formatTime(run.queued_at, timezone)}
                    </TD>
                    <TD>
                      <div className="flex gap-1">
                        {run.status === "failed" && (
                          <form action={async (fd: FormData) => {
                            const r = await retryResearch(fd);
                            if (r.ok && r.leadId) {
                              // Call the API route directly from the browser
                              fetch("/api/research/process", {
                                method: "POST",
                                headers: { "Content-Type": "application/json" },
                                body: JSON.stringify({ lead_id: r.leadId }),
                              }).catch((err) => console.error("Retry fetch failed:", err));
                            } else if (r.error) {
                              alert(r.error);
                            }
                          }}>
                            <input type="hidden" name="run_id" value={run.id} />
                            <Button type="submit" variant="ghost" size="sm">
                              <RotateCcw className="size-3.5" /> Retry
                            </Button>
                          </form>
                        )}
                        {(run.status === "queued" || run.status === "failed") && (
                          <form action={async (fd: FormData) => { const r = await cancelResearchRun(fd); if (r.ok) window.location.reload(); else if (r.error) alert(r.error); }}>
                            <input type="hidden" name="run_id" value={run.id} />
                            <Button type="submit" variant="ghost" size="sm" className="text-destructive">
                              <XCircle className="size-3.5" /> Cancel
                            </Button>
                          </form>
                        )}
                      </div>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </Card>
      )}
    </div>
  );
}
