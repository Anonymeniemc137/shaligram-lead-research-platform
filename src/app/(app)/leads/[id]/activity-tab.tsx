import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/server";
import { formatDateTime } from "@/lib/utils";

const EVENT_LABELS: Record<string, { label: string; color: string }> = {
  sent: { label: "Email sent", color: "bg-info" },
  delivered: { label: "Email delivered", color: "bg-success" },
  opened: { label: "Email opened", color: "bg-primary" },
  clicked: { label: "Link clicked", color: "bg-primary" },
  replied: { label: "Reply received", color: "bg-success" },
  positive_reply: { label: "Positive reply", color: "bg-success" },
  meeting_booked: { label: "Meeting booked", color: "bg-success" },
  bounced: { label: "Email bounced", color: "bg-destructive" },
  unsubscribed: { label: "Unsubscribed", color: "bg-warning" },
  ooo_reply: { label: "Out of office", color: "bg-muted-foreground" },
  not_interested: { label: "Not interested", color: "bg-destructive" },
  failed: { label: "Failed", color: "bg-destructive" },
};

export async function ActivityTab({ leadId, orgId, timezone }: { leadId: string; orgId: string; timezone: string }) {
  const supabase = await createClient();

  const { data: runs } = await supabase
    .from("research_runs")
    .select("id, status, attempt, cost_usd, queued_at, finished_at, error")
    .eq("lead_id", leadId)
    .order("queued_at", { ascending: false })
    .limit(50);

  const { data: engagementEvents } = await supabase
    .from("engagement_events")
    .select("id, event_type, is_bot, event_at, metadata")
    .eq("lead_id", leadId)
    .order("event_at", { ascending: false })
    .limit(100);

  const { data: auditEntries } = await supabase
    .from("audit_log")
    .select("id, action, table_name, created_at, actor:profiles!audit_log_actor_id_fkey(full_name, email)")
    .eq("org_id", orgId)
    .eq("row_id", leadId)
    .order("created_at", { ascending: false })
    .limit(50);

  type Item = { type: string; timestamp: string; label: string; detail: string | null; badge?: string; badgeTone?: "neutral" | "info" | "success" | "warning" | "danger" };
  const timeline: Item[] = [];

  for (const r of runs ?? []) {
    timeline.push({
      type: "research",
      timestamp: r.queued_at,
      label: `Research ${r.status}${r.attempt > 1 ? ` (attempt ${r.attempt})` : ""}`,
      detail: r.error || (r.cost_usd ? `$${Number(r.cost_usd).toFixed(4)}` : null),
    });
  }

  for (const e of engagementEvents ?? []) {
    const info = EVENT_LABELS[e.event_type] ?? { label: e.event_type, color: "bg-muted-foreground" };
    timeline.push({
      type: "engagement",
      timestamp: e.event_at,
      label: `${info.label}${e.is_bot ? " (bot)" : ""}`,
      detail: null,
      badge: e.event_type,
      badgeTone: e.is_bot ? "neutral" : e.event_type === "replied" || e.event_type === "positive_reply" ? "success" : e.event_type === "bounced" ? "danger" : "info",
    });
  }

  for (const a of auditEntries ?? []) {
    const actor = a.actor as unknown as { full_name: string | null; email: string } | null;
    timeline.push({
      type: "audit",
      timestamp: a.created_at,
      label: `${actor?.full_name ?? actor?.email ?? "System"}: ${a.action} ${a.table_name}`,
      detail: null,
    });
  }

  timeline.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

  if (timeline.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-border bg-card px-6 py-14 text-center">
        <p className="text-sm font-semibold text-foreground">No activity yet</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Research runs, email sends, opens, clicks, replies and other events will appear here.
        </p>
      </div>
    );
  }

  return (
    <Card>
      <CardContent className="py-4">
        <div className="space-y-3">
          {timeline.map((item, i) => (
            <div key={i} className="flex items-start gap-3 text-sm">
              <div className={`mt-1.5 size-2 shrink-0 rounded-full ${
                item.type === "engagement" ? (EVENT_LABELS[item.badge ?? ""]?.color ?? "bg-muted-foreground") :
                item.type === "research" ? "bg-info" : "bg-muted-foreground"
              }`} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-foreground">{item.label}</span>
                  {item.badge && item.badgeTone && (
                    <Badge tone={item.badgeTone}>{item.badge}</Badge>
                  )}
                </div>
                {item.detail && <p className="text-xs text-muted-foreground">{item.detail}</p>}
              </div>
              <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">
                {formatDateTime(item.timestamp, timezone)}
              </span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
