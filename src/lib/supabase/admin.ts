import "server-only";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_URL, assertPublicEnv } from "@/lib/env";

/**
 * Service-role client. Bypasses row-level security, so use it ONLY for
 * server-side work that must touch secrets (API keys, mailbox tokens) or run
 * in background jobs. Always check the caller's permissions first.
 */
export function createAdminClient() {
  assertPublicEnv();
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret) throw new Error("Missing SUPABASE_SECRET_KEY.");
  return createClient(SUPABASE_URL, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
