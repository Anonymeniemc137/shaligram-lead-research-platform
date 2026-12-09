import "server-only";
import { syncOrgEngagement } from "@/lib/apollo/sync-engagement";

/**
 * Fire-and-forget Apollo engagement sync.
 * Call from server pages (dashboard, analytics) to keep event data fresh.
 */
export function syncApolloInBackground(orgId: string) {
  syncOrgEngagement(orgId).catch((err) => {
    console.error("[auto-sync] Apollo engagement sync error:", err instanceof Error ? err.message : err);
  });
}
