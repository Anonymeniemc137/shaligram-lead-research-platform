/**
 * Lightweight CSS-only chart components. No external dependencies.
 * Uses CSS custom properties for theming.
 */

const BAR_COLORS = [
  "var(--color-primary)",
  "var(--color-info, #3b82f6)",
  "var(--color-success, #22c55e)",
  "var(--color-warning, #f59e0b)",
  "var(--color-destructive, #ef4444)",
  "#8b5cf6",
  "#ec4899",
  "#14b8a6",
];

type BarItem = { label: string; value: number; color?: string };

/** Horizontal bar chart — good for pipeline breakdowns, top lists. */
export function HorizontalBarChart({ items, maxValue }: { items: BarItem[]; maxValue?: number }) {
  const max = maxValue ?? Math.max(...items.map((i) => i.value), 1);
  return (
    <div className="space-y-2.5">
      {items.map((item, idx) => (
        <div key={item.label} className="space-y-1">
          <div className="flex items-baseline justify-between text-xs">
            <span className="text-muted-foreground">{item.label}</span>
            <span className="tabular font-medium text-foreground">{item.value.toLocaleString()}</span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-muted">
            <div
              className="h-2.5 rounded-full transition-all duration-500"
              style={{
                width: `${Math.max(2, (item.value / max) * 100)}%`,
                backgroundColor: item.color ?? BAR_COLORS[idx % BAR_COLORS.length],
              }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

type DonutSegment = { label: string; value: number; color?: string };

/** Donut chart — good for pipeline stage distribution. */
export function DonutChart({ segments, label }: { segments: DonutSegment[]; label?: string }) {
  const total = segments.reduce((s, seg) => s + seg.value, 0);
  if (total === 0) {
    return (
      <div className="flex size-44 items-center justify-center rounded-full border-4 border-muted text-sm text-muted-foreground">
        No data
      </div>
    );
  }

  // Build conic-gradient
  let acc = 0;
  const stops: string[] = [];
  segments.forEach((seg, i) => {
    const pct = (seg.value / total) * 100;
    const color = seg.color ?? BAR_COLORS[i % BAR_COLORS.length];
    stops.push(`${color} ${acc}% ${acc + pct}%`);
    acc += pct;
  });

  return (
    <div className="flex items-center gap-6">
      <div
        className="relative flex size-44 shrink-0 items-center justify-center rounded-full"
        style={{ background: `conic-gradient(${stops.join(", ")})` }}
      >
        <div className="flex size-28 flex-col items-center justify-center rounded-full bg-card">
          <span className="tabular text-2xl font-bold text-foreground">{total.toLocaleString()}</span>
          {label && <span className="text-xs text-muted-foreground">{label}</span>}
        </div>
      </div>
      <div className="space-y-1.5">
        {segments.map((seg, i) => (
          <div key={seg.label} className="flex items-center gap-2 text-xs">
            <span
              className="inline-block size-2.5 rounded-full"
              style={{ backgroundColor: seg.color ?? BAR_COLORS[i % BAR_COLORS.length] }}
            />
            <span className="text-muted-foreground">{seg.label}</span>
            <span className="tabular font-medium text-foreground">{seg.value}</span>
            <span className="text-muted-foreground">({total > 0 ? Math.round((seg.value / total) * 100) : 0}%)</span>
          </div>
        ))}
      </div>
    </div>
  );
}

type FunnelStep = { label: string; value: number; pct?: string };

/** Funnel chart — good for outreach conversion visualization. */
export function FunnelChart({ steps }: { steps: FunnelStep[] }) {
  const max = Math.max(...steps.map((s) => s.value), 1);
  return (
    <div className="space-y-1">
      {steps.map((step, idx) => {
        const widthPct = Math.max(15, (step.value / max) * 100);
        return (
          <div key={step.label} className="flex items-center gap-3">
            <div className="w-28 text-right text-xs text-muted-foreground">{step.label}</div>
            <div className="relative min-w-0 flex-1">
              <div
                className="flex h-8 items-center rounded px-3 text-xs font-medium text-white transition-all duration-500"
                style={{
                  width: `${widthPct}%`,
                  backgroundColor: BAR_COLORS[idx % BAR_COLORS.length],
                  opacity: 1 - idx * 0.08,
                }}
              >
                {step.value.toLocaleString()}
                {step.pct && <span className="ml-1.5 opacity-80">({step.pct})</span>}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Metric card with optional trend indicator */
export function MetricCard({
  label,
  value,
  hint,
  trend,
}: {
  label: string;
  value: number | string;
  hint?: string;
  trend?: "up" | "down" | "flat";
}) {
  return (
    <div className="rounded-xl border border-border bg-card px-5 py-4 shadow-sm">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="mt-1 flex items-baseline gap-2">
        <p className="tabular text-2xl font-bold text-foreground">{typeof value === "number" ? value.toLocaleString() : value}</p>
        {trend === "up" && <span className="text-xs text-success">↑</span>}
        {trend === "down" && <span className="text-xs text-destructive">↓</span>}
      </div>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
