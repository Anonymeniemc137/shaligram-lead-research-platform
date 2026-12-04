import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/env";

/** GET /api/analytics/export — Export analytics as CSV. */
export async function GET(request: NextRequest) {
  const supabase = createServerClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    cookies: {
      getAll() { return request.cookies.getAll(); },
      setAll() { /* read-only */ },
    },
  });

  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) {
    return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const orgId = sp.get("org_id");
  if (!orgId) {
    return NextResponse.json({ error: "Missing org_id" }, { status: 400 });
  }

  // Load leads with engagement counts
  let query = supabase
    .from("leads")
    .select("id, first_name, last_name, email, company_name, country, industry, opportunity_score, research_status, priority, reply_category")
    .eq("org_id", orgId)
    .order("created_at", { ascending: false })
    .limit(5000);

  // Apply filters
  const country = sp.get("country");
  const industry = sp.get("industry");
  const status = sp.get("status");
  if (country) query = query.ilike("country", `%${country}%`);
  if (industry) query = query.ilike("industry", `%${industry}%`);
  if (status) query = query.eq("research_status", status);

  const { data: leads } = await query;
  if (!leads?.length) {
    return new NextResponse("No data to export.", { status: 200, headers: { "Content-Type": "text/plain" } });
  }

  // For each lead, count engagement events
  const rows: string[] = [];
  rows.push("Prospect,Company,Country,Industry,Score,Priority,Status,Reply Category,Emails Sent,Opens,Clicks,Replies");

  for (const lead of leads) {
    const name = [lead.first_name, lead.last_name].filter(Boolean).join(" ") || lead.email;

    // Count events
    const countEvent = async (type: string) => {
      const { count } = await supabase
        .from("engagement_events")
        .select("id", { count: "exact", head: true })
        .eq("lead_id", lead.id)
        .eq("event_type", type);
      return count ?? 0;
    };

    const [sent, opens, clicks, replies] = await Promise.all([
      countEvent("sent"),
      countEvent("opened"),
      countEvent("clicked"),
      countEvent("replied"),
    ]);

    const escape = (s: string | null) => {
      if (!s) return "";
      return s.includes(",") || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
    };

    rows.push([
      escape(name),
      escape(lead.company_name),
      escape(lead.country),
      escape(lead.industry),
      lead.opportunity_score ?? "",
      lead.priority ?? "",
      lead.research_status,
      lead.reply_category ?? "",
      sent,
      opens,
      clicks,
      replies,
    ].join(","));
  }

  const csv = rows.join("\n");
  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="analytics-export-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
