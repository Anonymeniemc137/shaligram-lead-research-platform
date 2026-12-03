import { Badge } from "@/components/ui/badge";

const RESEARCH: Record<string, { label: string; tone: "neutral" | "info" | "success" | "warning" | "danger" | "primary" }> = {
  new: { label: "New", tone: "neutral" },
  queued: { label: "Queued", tone: "info" },
  researching: { label: "Researching", tone: "info" },
  research_completed: { label: "Research completed", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
};

const PRIORITY: Record<string, { label: string; tone: "neutral" | "success" | "warning" | "danger" }> = {
  high: { label: "High", tone: "success" },
  medium: { label: "Medium", tone: "warning" },
  low: { label: "Low", tone: "neutral" },
};

const IMPORT: Record<string, { label: string; tone: "info" | "success" | "danger" }> = {
  processing: { label: "Processing", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  failed: { label: "Stopped", tone: "danger" },
};

export function ResearchStatusBadge({ status }: { status: string }) {
  const s = RESEARCH[status] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function PriorityBadge({ priority }: { priority: string | null }) {
  if (!priority) return <span className="text-muted-foreground">—</span>;
  const p = PRIORITY[priority] ?? { label: priority, tone: "neutral" as const };
  return <Badge tone={p.tone}>{p.label}</Badge>;
}

export function ImportStatusBadge({ status }: { status: string }) {
  const s = IMPORT[status] ?? { label: status, tone: "info" as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export const RESEARCH_STATUS_OPTIONS = Object.entries(RESEARCH).map(([value, { label }]) => ({ value, label }));
