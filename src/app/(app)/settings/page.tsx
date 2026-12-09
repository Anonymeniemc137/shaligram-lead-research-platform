import type { Metadata } from "next";
import Link from "next/link";
import { FileText } from "lucide-react";
import { Flash } from "@/components/flash";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { CLAUDE_MODELS } from "@/lib/models";
import { saveOrganisation } from "./actions";

export const metadata: Metadata = { title: "Organisation settings" };

type Band = { min_employees: number; max_employees: number | null; multiplier: number };

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const ctx = await requireAdmin();
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("*").eq("id", ctx.orgId).single();
  if (!org) return null;

  const bands = (org.value_multipliers as Band[]) ?? [];
  const fresh = org.freshness_bands as { recent: number; relevant: number; older: number };

  return (
    <>
      <PageHeader
        title="Organisation settings"
        description="Claude uses this profile when it researches prospects, matches case studies and writes emails."
      />
      <div className="mb-4">
        <Button asChild variant="secondary" size="sm">
          <Link href="/settings/prompts"><FileText className="size-3.5" /> Email prompts</Link>
        </Button>
      </div>
      <Flash saved={sp.saved} error={sp.error} />

      <form action={saveOrganisation} className="space-y-5">
        <Card>
          <CardHeader>
            <CardTitle>Company profile</CardTitle>
            <CardDescription>Separate list items with commas or new lines.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <Field label="Organisation name" htmlFor="name">
              <Input id="name" name="name" defaultValue={org.name} required />
            </Field>
            <Field label="Company website" htmlFor="website">
              <Input id="website" name="website" type="url" defaultValue={org.website ?? ""} placeholder="https://" />
            </Field>
            <div className="md:col-span-2">
              <Field label="Company description" htmlFor="description">
                <Textarea id="description" name="description" defaultValue={org.description ?? ""} />
              </Field>
            </div>
            <Field label="Services offered" htmlFor="services">
              <Textarea id="services" name="services" defaultValue={(org.services ?? []).join("\n")} />
            </Field>
            <Field label="Capabilities and differentiators" htmlFor="differentiators">
              <Textarea id="differentiators" name="differentiators" defaultValue={org.differentiators ?? ""} />
            </Field>
            <Field label="Target industries" htmlFor="target_industries">
              <Textarea id="target_industries" name="target_industries" defaultValue={(org.target_industries ?? []).join("\n")} />
            </Field>
            <Field label="Target markets" htmlFor="target_markets">
              <Textarea id="target_markets" name="target_markets" defaultValue={(org.target_markets ?? []).join("\n")} />
            </Field>
            <div className="md:col-span-2">
              <Field
                label="Outreach tone and writing preferences"
                htmlFor="outreach_tone"
                hint="For example: concise, peer-to-peer, no buzzwords, one clear question per email."
              >
                <Textarea id="outreach_tone" name="outreach_tone" defaultValue={org.outreach_tone ?? ""} />
              </Field>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Research</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-3">
            <Field label="Claude model" htmlFor="claude_model">
              <Select id="claude_model" name="claude_model" defaultValue={org.claude_model}>
                {CLAUDE_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Leads researched at once" htmlFor="research_concurrency" hint="Raise only if Anthropic rate limits allow.">
              <Input id="research_concurrency" name="research_concurrency" type="number" min={1} max={50} defaultValue={org.research_concurrency} />
            </Field>
            <Field
              label="Cost cap per lead (USD)"
              htmlFor="research_cost_cap_usd"
              hint="Leave empty until the 20-lead pilot shows the average cost."
            >
              <Input
                id="research_cost_cap_usd"
                name="research_cost_cap_usd"
                type="number"
                step="0.01"
                min={0}
                defaultValue={org.research_cost_cap_usd ?? ""}
              />
            </Field>
            <Field label="“Recent” signal — up to (days)" htmlFor="recent">
              <Input id="recent" name="recent" type="number" min={1} defaultValue={fresh.recent} />
            </Field>
            <Field label="“Relevant” — up to (days)" htmlFor="relevant">
              <Input id="relevant" name="relevant" type="number" min={1} defaultValue={fresh.relevant} />
            </Field>
            <Field label="“Older” — up to (days)" htmlFor="older" hint="Anything older is “Historical”.">
              <Input id="older" name="older" type="number" min={1} defaultValue={fresh.older} />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Project value estimate</CardTitle>
            <CardDescription>
              Estimated value = minimum project size × the multiplier for the prospect’s company size. Shown as an
              estimate, and used as one factor in the score.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Minimum project size (USD)" htmlFor="min_project_size_usd">
                <Input id="min_project_size_usd" name="min_project_size_usd" type="number" min={0} step="1000" defaultValue={org.min_project_size_usd} />
              </Field>
              <Field label="Reference link" htmlFor="value_reference_url" hint="For example, your Clutch profile. Not read automatically.">
                <Input id="value_reference_url" name="value_reference_url" type="url" defaultValue={org.value_reference_url ?? ""} />
              </Field>
            </div>
            <fieldset>
              <legend className="mb-2 text-sm font-medium">Multiplier by company size (employees)</legend>
              <div className="grid gap-3 md:grid-cols-4">
                {bands.map((b, i) => (
                  <div key={i} className="space-y-2 rounded-md border border-border p-3">
                    <div className="flex items-center gap-2">
                      <Input aria-label={`Band ${i + 1} from`} name={`band_min_${i}`} type="number" min={0} defaultValue={b.min_employees} />
                      <span className="text-muted-foreground">–</span>
                      <Input aria-label={`Band ${i + 1} to`} name={`band_max_${i}`} type="number" min={0} defaultValue={b.max_employees ?? ""} placeholder="∞" />
                    </div>
                    <Input aria-label={`Band ${i + 1} multiplier`} name={`band_mult_${i}`} type="number" min={0} step="0.1" defaultValue={b.multiplier} />
                  </div>
                ))}
              </div>
            </fieldset>
          </CardContent>
        </Card>

        <div className="flex justify-end">
          <Button type="submit">Save settings</Button>
        </div>
      </form>
    </>
  );
}
