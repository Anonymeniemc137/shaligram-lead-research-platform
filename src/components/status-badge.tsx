import { Badge } from "@/components/ui/badge";

type Tone = "neutral" | "info" | "success" | "warning" | "danger" | "primary";

const RESEARCH: Record<string, { label: string; tone: Tone }> = {
  new: { label: "New", tone: "neutral" },
  queued: { label: "Queued", tone: "info" },
  researching: { label: "Researching", tone: "info" },
  research_completed: { label: "Research completed", tone: "success" },
  drafted: { label: "Drafted", tone: "primary" },
  pending_approval: { label: "Pending approval", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  scheduled: { label: "Scheduled", tone: "info" },
  sending: { label: "Sending", tone: "info" },
  replied: { label: "Replied", tone: "success" },
  bounced: { label: "Bounced", tone: "danger" },
  unsubscribed: { label: "Unsubscribed", tone: "warning" },
  completed: { label: "Completed", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  interested: { label: "Interested", tone: "success" },
  not_interested: { label: "Not interested", tone: "warning" },
  do_not_contact: { label: "Do not contact", tone: "danger" },
  meeting_booked: { label: "Meeting booked", tone: "success" },
  converted: { label: "Converted", tone: "primary" },
};

const PRIORITY: Record<string, { label: string; tone: Tone }> = {
  high: { label: "High", tone: "success" },
  medium: { label: "Medium", tone: "warning" },
  low: { label: "Low", tone: "neutral" },
};

const IMPORT: Record<string, { label: string; tone: Tone }> = {
  processing: { label: "Processing", tone: "info" },
  completed: { label: "Completed", tone: "success" },
  failed: { label: "Stopped", tone: "danger" },
};

const EMAIL: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" },
  approved: { label: "Approved", tone: "success" },
  scheduled: { label: "Scheduled", tone: "info" },
  sending: { label: "Sending", tone: "info" },
  sent: { label: "Sent", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "warning" },
  skipped: { label: "Skipped", tone: "neutral" },
};

const SEQUENCE: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" },
  active: { label: "Active", tone: "info" },
  paused: { label: "Paused", tone: "warning" },
  stopped: { label: "Stopped", tone: "danger" },
  completed: { label: "Completed", tone: "success" },
};

const CAMPAIGN: Record<string, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "neutral" },
  active: { label: "Active", tone: "success" },
  paused: { label: "Paused", tone: "warning" },
  completed: { label: "Completed", tone: "info" },
  archived: { label: "Archived", tone: "neutral" },
};

const CAMPAIGN_LEAD: Record<string, { label: string; tone: Tone }> = {
  added: { label: "Added", tone: "neutral" },
  pending: { label: "Pending", tone: "neutral" },
  drafted: { label: "Drafted", tone: "info" },
  pending_approval: { label: "Pending approval", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  scheduled: { label: "Scheduled", tone: "info" },
  sending: { label: "Sending", tone: "info" },
  replied: { label: "Replied", tone: "success" },
  bounced: { label: "Bounced", tone: "danger" },
  unsubscribed: { label: "Unsubscribed", tone: "danger" },
  completed: { label: "Completed", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  paused: { label: "Paused", tone: "warning" },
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

export function EmailStatusBadge({ status }: { status: string }) {
  const s = EMAIL[status] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function SequenceStatusBadge({ status }: { status: string }) {
  const s = SEQUENCE[status] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function CampaignStatusBadge({ status }: { status: string }) {
  const s = CAMPAIGN[status] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function CampaignLeadStatusBadge({ status }: { status: string }) {
  const s = CAMPAIGN_LEAD[status] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export const RESEARCH_STATUS_OPTIONS = Object.entries(RESEARCH).map(([value, { label }]) => ({ value, label }));
export const EMAIL_STATUS_OPTIONS = Object.entries(EMAIL).map(([value, { label }]) => ({ value, label }));
export const SEQUENCE_STATUS_OPTIONS = Object.entries(SEQUENCE).map(([value, { label }]) => ({ value, label }));
export const CAMPAIGN_STATUS_OPTIONS = Object.entries(CAMPAIGN).map(([value, { label }]) => ({ value, label }));
