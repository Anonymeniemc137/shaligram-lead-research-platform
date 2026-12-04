import { cn } from "@/lib/utils";

/**
 * Visual display of daily email send limit usage.
 * Shows: "X of Y emails sent in the last 24 hours" with a progress bar.
 */
export function SendLimitBar({
  sent,
  limit,
  className,
}: {
  sent: number;
  limit: number;
  className?: string;
}) {
  const pct = limit > 0 ? Math.min(100, Math.round((sent / limit) * 100)) : 0;
  const remaining = Math.max(0, limit - sent);
  const isWarning = pct >= 80;
  const isOver = pct >= 100;

  return (
    <div className={cn("rounded-md border border-border bg-card px-4 py-3", className)}>
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-muted-foreground">
          <span className="tabular font-medium text-foreground">{sent.toLocaleString()}</span> of{" "}
          <span className="tabular">{limit.toLocaleString()}</span> emails sent (24h)
        </span>
        <span
          className={cn(
            "tabular text-xs",
            isOver ? "font-semibold text-destructive" : isWarning ? "text-warning" : "text-muted-foreground",
          )}
        >
          {remaining.toLocaleString()} remaining
        </span>
      </div>
      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            "h-2 rounded-full transition-all duration-300",
            isOver ? "bg-destructive" : isWarning ? "bg-warning" : "bg-primary",
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
      {isOver && (
        <p className="mt-1.5 text-xs text-destructive">
          Daily limit reached. Scheduled emails will wait for the next available slot.
        </p>
      )}
      {isWarning && !isOver && (
        <p className="mt-1.5 text-xs text-warning">
          Approaching daily limit. {remaining} email{remaining !== 1 ? "s" : ""} left before sends are deferred.
        </p>
      )}
    </div>
  );
}
