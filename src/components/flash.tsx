import { AlertTriangle, CheckCircle2 } from "lucide-react";

/** Shows ?saved= / ?error= messages set by server actions after a redirect. */
export function Flash({ saved, error }: { saved?: string; error?: string }) {
  if (error) {
    return (
      <p role="alert" className="mb-4 flex items-start gap-2 rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive">
        <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
        {error}
      </p>
    );
  }
  if (saved) {
    return (
      <p role="status" className="mb-4 flex items-start gap-2 rounded-md bg-success-soft px-3 py-2 text-sm text-success">
        <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0" />
        {saved === "1" ? "Saved." : saved}
      </p>
    );
  }
  return null;
}
