"use client";

import { useTransition } from "react";
import { FlaskConical, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { startResearch } from "@/app/(app)/research/actions";
import { triggerResearchFromClient } from "@/lib/research/trigger-client";

export function StartResearchButton({ leadId, label }: { leadId: string; label: string }) {
  const [isPending, startTransition] = useTransition();

  const handleClick = () => {
    startTransition(async () => {
      const fd = new FormData();
      fd.append("lead_id", leadId);
      const res = await startResearch(fd);
      if (res.ok && res.runIds?.length) {
        triggerResearchFromClient(res.runIds);
      }
    });
  };

  return (
    <Button type="button" variant="secondary" size="sm" disabled={isPending} onClick={handleClick}>
      {isPending ? <Loader2 className="size-3.5 animate-spin" /> : <FlaskConical className="size-3.5" />}
      {isPending ? "Starting…" : label}
    </Button>
  );
}
