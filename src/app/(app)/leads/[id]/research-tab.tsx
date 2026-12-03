"use client";

import { ExternalLink, ShieldAlert, ShieldCheck, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { rejectSignal, unrejectSignal } from "@/app/(app)/research/actions";

type Signal = {
  id: string;
  category: string;
  title: string;
  explanation: string;
  evidence: string;
  source_url: string;
  source_published_at: string | null;
  confidence: string;
  is_verified_fact: boolean;
  relevance: string | null;
  rejected_at: string | null;
  rejection_reason: string | null;
  freshness: string;
};

type Score = {
  score: number;
  priority: string;
  breakdown: Record<string, { points: number; max: number; detail: string }>;
  reasons: string[];
  recommended_service: string | null;
  estimated_value_usd: number | null;
  computed_at: string;
};

type Run = {
  id: string;
  status: string;
  summary: {
    why_contact?: string;
    what_is_happening?: string;
    why_it_creates_need?: string;
    which_service_fits?: string;
    why_now?: string;
    best_angle?: string;
  } | null;
  model: string | null;
  input_tokens: number;
  output_tokens: number;
  web_searches: number;
  cost_usd: number;
  finished_at: string | null;
};

function ConfidenceBadge({ level }: { level: string }) {
  const tones: Record<string, "success" | "warning" | "danger"> = {
    high: "success",
    medium: "warning",
    low: "danger",
  };
  return <Badge tone={tones[level] ?? "neutral"}>{level}</Badge>;
}

function FreshnessBadge({ band }: { band: string }) {
  const tones: Record<string, "success" | "info" | "warning" | "neutral"> = {
    recent: "success",
    relevant: "info",
    older: "warning",
    historical: "neutral",
    unverified: "neutral",
  };
  const label = band === "unverified" ? "Date unverified" : band;
  return <Badge tone={tones[band] ?? "neutral"}>{label}</Badge>;
}

function ScoreBar({ points, max }: { points: number; max: number }) {
  const pct = max > 0 ? Math.min(100, (points / max) * 100) : 0;
  return (
    <div className="h-1.5 w-full rounded-full bg-muted">
      <div
        className="h-1.5 rounded-full bg-primary transition-all duration-300"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function ResearchTab({
  leadId,
  signals,
  latestScore,
  latestRun,
}: {
  leadId: string;
  signals: Signal[];
  latestScore: Score | null;
  latestRun: Run | null;
}) {
  const activeSignals = signals.filter((s) => !s.rejected_at);
  const rejectedSignals = signals.filter((s) => s.rejected_at);

  return (
    <div className="space-y-5">
      {/* Summary */}
      {latestRun?.summary && (
        <Card>
          <CardHeader>
            <CardTitle>Why contact this prospect?</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {latestRun.summary.why_contact && (
              <p className="font-medium text-foreground">{latestRun.summary.why_contact}</p>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              {latestRun.summary.what_is_happening && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{"What's happening"}</p>
                  <p className="mt-1 text-foreground">{latestRun.summary.what_is_happening}</p>
                </div>
              )}
              {latestRun.summary.why_it_creates_need && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Why it creates a need</p>
                  <p className="mt-1 text-foreground">{latestRun.summary.why_it_creates_need}</p>
                </div>
              )}
              {latestRun.summary.which_service_fits && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Which service fits</p>
                  <p className="mt-1 text-foreground">{latestRun.summary.which_service_fits}</p>
                </div>
              )}
              {latestRun.summary.why_now && (
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Why now</p>
                  <p className="mt-1 text-foreground">{latestRun.summary.why_now}</p>
                </div>
              )}
              {latestRun.summary.best_angle && (
                <div className="md:col-span-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Best angle</p>
                  <p className="mt-1 text-foreground">{latestRun.summary.best_angle}</p>
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-4 border-t border-border pt-3 text-xs text-muted-foreground">
              {latestRun.model && <span>Model: {latestRun.model}</span>}
              <span className="tabular">{(latestRun.input_tokens + latestRun.output_tokens).toLocaleString()} tokens</span>
              <span className="tabular">{latestRun.web_searches} web searches</span>
              <span className="tabular">Cost: ${latestRun.cost_usd.toFixed(4)}</span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Score breakdown */}
      {latestScore && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Opportunity score</CardTitle>
              <div className="flex items-center gap-2">
                <span className="tabular text-2xl font-bold text-foreground">{latestScore.score}</span>
                <span className="text-sm text-muted-foreground">/ 100</span>
                <Badge tone={latestScore.priority === "high" ? "success" : latestScore.priority === "medium" ? "warning" : "neutral"}>
                  {latestScore.priority}
                </Badge>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {Object.entries(latestScore.breakdown).map(([key, val]) => {
              if (key === "total" || typeof val !== "object") return null;
              const v = val as { points: number; max: number; detail: string };
              return (
                <div key={key} className="space-y-1">
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="capitalize text-muted-foreground">{key.replace(/_/g, " ")}</span>
                    <span className="tabular text-muted-foreground">{v.points}/{v.max} — {v.detail}</span>
                  </div>
                  <ScoreBar points={v.points} max={v.max} />
                </div>
              );
            })}
            {latestScore.reasons.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {latestScore.reasons.map((r) => (
                  <Badge key={r} tone="info">{r}</Badge>
                ))}
              </div>
            )}
            {latestScore.estimated_value_usd && (
              <p className="text-sm text-muted-foreground">
                Estimated project value: <span className="tabular font-medium text-foreground">${latestScore.estimated_value_usd.toLocaleString()}</span>
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Active signals */}
      {activeSignals.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-foreground">
            Buying signals ({activeSignals.length})
          </h2>
          {activeSignals.map((signal) => (
            <Card key={signal.id}>
              <CardContent className="py-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="primary">{signal.category}</Badge>
                      <ConfidenceBadge level={signal.confidence} />
                      <FreshnessBadge band={signal.freshness} />
                      {signal.is_verified_fact ? (
                        <span className="flex items-center gap-1 text-xs text-success">
                          <ShieldCheck className="size-3" /> Verified fact
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-xs text-warning">
                          <ShieldAlert className="size-3" /> Potential opportunity
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-foreground">{signal.title}</p>
                    <p className="text-sm text-foreground">{signal.explanation}</p>
                    <blockquote className="border-l-2 border-border pl-3 text-sm italic text-muted-foreground">
                      {signal.evidence}
                    </blockquote>
                    <div className="flex items-center gap-3 text-xs text-muted-foreground">
                      <a
                        href={signal.source_url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="inline-flex items-center gap-1 text-primary hover:underline"
                      >
                        Source <ExternalLink className="size-3" />
                      </a>
                      {signal.source_published_at ? (
                        <span>Published: {signal.source_published_at}</span>
                      ) : (
                        <span className="text-warning">Date unverified — may be old news</span>
                      )}
                    </div>
                  </div>
                  <form action={async (fd: FormData) => { await rejectSignal(fd); }}>
                    <input type="hidden" name="signal_id" value={signal.id} />
                    <input type="hidden" name="lead_id" value={leadId} />
                    <input type="hidden" name="reason" value="Manually rejected" />
                    <Button type="submit" variant="ghost" size="sm" className="shrink-0 text-muted-foreground hover:text-destructive">
                      <XCircle className="size-3.5" /> Reject
                    </Button>
                  </form>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Rejected signals */}
      {rejectedSignals.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer text-sm font-semibold text-muted-foreground hover:text-foreground">
            Rejected signals ({rejectedSignals.length})
          </summary>
          <div className="mt-3 space-y-3">
            {rejectedSignals.map((signal) => (
              <Card key={signal.id} className="opacity-60">
                <CardContent className="py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <Badge tone="neutral">{signal.category}</Badge>
                        <span className="text-xs text-destructive">Rejected: {signal.rejection_reason}</span>
                      </div>
                      <p className="mt-1 text-sm font-medium text-muted-foreground">{signal.title}</p>
                    </div>
                    <form action={async (fd: FormData) => { await unrejectSignal(fd); }}>
                      <input type="hidden" name="signal_id" value={signal.id} />
                      <input type="hidden" name="lead_id" value={leadId} />
                      <Button type="submit" variant="ghost" size="sm">
                        Restore
                      </Button>
                    </form>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </details>
      )}

      {signals.length === 0 && !latestRun && (
        <div className="rounded-lg border border-dashed border-border bg-card px-6 py-14 text-center">
          <p className="text-sm font-semibold text-foreground">No research yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Start research from the Leads page or the Research queue.
          </p>
        </div>
      )}
    </div>
  );
}
