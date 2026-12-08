import { NextResponse } from "next/server";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { generateEmailSequence } from "@/lib/research/email-generation";

export const maxDuration = 120;

/**
 * POST /api/emails/generate
 * Manually trigger email sequence generation for a lead.
 * The lead must have at least one completed research run.
 */
export async function POST(request: Request) {
  try {
    const ctx = await getSessionContext();
    const { lead_id } = await request.json();
    if (!lead_id) return NextResponse.json({ error: "Missing lead_id" }, { status: 400 });

    const supabase = await createClient();

    // Verify the caller owns (or can access) this lead
    const { data: lead, error: leadErr } = await supabase
      .from("leads")
      .select("id, org_id, owner_id, research_status")
      .eq("id", lead_id)
      .single();
    if (leadErr || !lead) return NextResponse.json({ error: "Lead not found" }, { status: 404 });

    // Check if the lead already has a sequence
    const { data: existing } = await supabase
      .from("sequences")
      .select("id")
      .eq("lead_id", lead_id)
      .limit(1);
    if (existing?.length) {
      return NextResponse.json({ error: "This lead already has an email sequence." }, { status: 409 });
    }

    // Find the most recent completed research run for this lead
    const admin = createAdminClient();
    const { data: runs, error: runErr } = await admin
      .from("research_runs")
      .select("id, org_id, owner_id")
      .eq("lead_id", lead_id)
      .eq("status", "completed")
      .order("queued_at", { ascending: false })
      .limit(1);

    if (runErr) {
      console.error("[emails/generate] research_runs query error:", runErr.message);
      return NextResponse.json({ error: `DB error: ${runErr.message}` }, { status: 500 });
    }

    const run = runs?.[0];
    if (!run) {
      // Also check if there are ANY runs at all for debugging
      const { data: allRuns } = await admin
        .from("research_runs")
        .select("id, status")
        .eq("lead_id", lead_id);
      const statuses = (allRuns ?? []).map((r) => r.status).join(", ");
      return NextResponse.json(
        { error: `No completed research run found. Existing run statuses: ${statuses || "none"}` },
        { status: 400 },
      );
    }

    // Load sender profile
    const { data: profile } = await admin
      .from("profiles")
      .select("full_name, email")
      .eq("id", ctx.userId)
      .single();

    let seqId: string | null;
    try {
      seqId = await generateEmailSequence({
        runId: run.id,
        orgId: lead.org_id,
        leadId: lead_id,
        ownerId: lead.owner_id,
        senderName: profile?.full_name ?? profile?.email?.split("@")[0] ?? undefined,
      });
    } catch (genErr) {
      const msg = genErr instanceof Error ? genErr.message : "Unknown email generation error.";
      console.error("[emails/generate] generateEmailSequence threw:", msg);
      return NextResponse.json({ error: msg }, { status: 500 });
    }

    if (!seqId) {
      return NextResponse.json({ error: "Email generation returned no sequence ID." }, { status: 500 });
    }

    // Update lead status to drafted
    await admin
      .from("leads")
      .update({ research_status: "drafted" })
      .eq("id", lead_id);

    return NextResponse.json({ ok: true, sequenceId: seqId });
  } catch (err) {
    console.error("[emails/generate] Error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Email generation failed." },
      { status: 500 },
    );
  }
}
