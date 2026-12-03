"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { CLAUDE_MODELS } from "@/lib/models";

const list = (v: FormDataEntryValue | null) =>
  String(v ?? "")
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);

const optionalText = z
  .string()
  .trim()
  .max(4000)
  .transform((v) => v || null);

const schema = z.object({
  name: z.string().trim().min(1, "Organisation name is required").max(200),
  website: optionalText,
  description: optionalText,
  differentiators: optionalText,
  outreach_tone: optionalText,
  claude_model: z.enum(CLAUDE_MODELS.map((m) => m.id) as [string, ...string[]]),
  research_concurrency: z.coerce.number().int().min(1).max(50),
  research_cost_cap_usd: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : Number(v)))
    .refine((v) => v === null || (Number.isFinite(v) && v > 0), "Cost cap must be a positive number"),
  min_project_size_usd: z.coerce.number().min(0),
  value_reference_url: optionalText,
  recent: z.coerce.number().int().min(1),
  relevant: z.coerce.number().int().min(1),
  older: z.coerce.number().int().min(1),
});

export async function saveOrganisation(formData: FormData) {
  const ctx = await requireAdmin();
  const raw = Object.fromEntries(formData.entries());
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    redirect(`/settings?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Check the form.")}`);
  }
  const d = parsed.data;
  if (!(d.recent < d.relevant && d.relevant < d.older)) {
    redirect(`/settings?error=${encodeURIComponent("Freshness bands must increase: recent < relevant < older.")}`);
  }

  const bands = [0, 1, 2, 3].map((i) => ({
    min_employees: Number(formData.get(`band_min_${i}`)) || (i === 0 ? 1 : 0),
    max_employees: formData.get(`band_max_${i}`) ? Number(formData.get(`band_max_${i}`)) : null,
    multiplier: Math.max(0, Number(formData.get(`band_mult_${i}`)) || 1),
  }));

  const supabase = await createClient();
  const { error } = await supabase
    .from("organizations")
    .update({
      name: d.name,
      website: d.website,
      description: d.description,
      services: list(formData.get("services")),
      target_industries: list(formData.get("target_industries")),
      target_markets: list(formData.get("target_markets")),
      differentiators: d.differentiators,
      outreach_tone: d.outreach_tone,
      claude_model: d.claude_model,
      research_concurrency: d.research_concurrency,
      research_cost_cap_usd: d.research_cost_cap_usd,
      min_project_size_usd: d.min_project_size_usd,
      value_reference_url: d.value_reference_url,
      value_multipliers: bands,
      freshness_bands: { recent: d.recent, relevant: d.relevant, older: d.older },
    })
    .eq("id", ctx.orgId);

  if (error) redirect(`/settings?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/settings");
  redirect("/settings?saved=1");
}
