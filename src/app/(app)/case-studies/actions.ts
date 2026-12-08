"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

function splitLines(value: string | null): string[] {
  if (!value) return [];
  return value
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function addCaseStudy(formData: FormData): Promise<void> {
  const ctx = await getSessionContext();
  const supabase = await createClient();

  const { error } = await supabase.from("case_studies").insert({
    org_id: ctx.orgId,
    project_name: (formData.get("project_name") as string)?.trim() || "Untitled",
    client_industry: (formData.get("client_industry") as string)?.trim() || null,
    client_description: (formData.get("client_description") as string)?.trim() || null,
    business_problem: (formData.get("business_problem") as string)?.trim() || null,
    solution_delivered: (formData.get("solution_delivered") as string)?.trim() || null,
    technologies_used: splitLines(formData.get("technologies_used") as string),
    project_outcomes: (formData.get("project_outcomes") as string)?.trim() || null,
    measurable_results: (formData.get("measurable_results") as string)?.trim() || null,
    relevant_services: splitLines(formData.get("relevant_services") as string),
    case_study_url: (formData.get("case_study_url") as string)?.trim() || null,
    category: (formData.get("category") as string)?.trim() || null,
    created_by: ctx.userId,
  });

  if (error) {
    redirect(`/case-studies?error=${encodeURIComponent(error.message)}`);
  }
  revalidatePath("/case-studies");
  redirect("/case-studies?saved=1");
}

export async function updateCaseStudy(formData: FormData): Promise<void> {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const id = formData.get("id") as string;
  if (!id) redirect("/case-studies?error=Missing+ID");

  const { error } = await supabase
    .from("case_studies")
    .update({
      project_name: (formData.get("project_name") as string)?.trim() || "Untitled",
      client_industry: (formData.get("client_industry") as string)?.trim() || null,
      client_description: (formData.get("client_description") as string)?.trim() || null,
      business_problem: (formData.get("business_problem") as string)?.trim() || null,
      solution_delivered: (formData.get("solution_delivered") as string)?.trim() || null,
      technologies_used: splitLines(formData.get("technologies_used") as string),
      project_outcomes: (formData.get("project_outcomes") as string)?.trim() || null,
      measurable_results: (formData.get("measurable_results") as string)?.trim() || null,
      relevant_services: splitLines(formData.get("relevant_services") as string),
      case_study_url: (formData.get("case_study_url") as string)?.trim() || null,
      category: (formData.get("category") as string)?.trim() || null,
    })
    .eq("id", id)
    .eq("org_id", ctx.orgId);

  if (error) {
    redirect(`/case-studies?error=${encodeURIComponent(error.message)}`);
  }
  revalidatePath("/case-studies");
  redirect("/case-studies?saved=1");
}

export async function deleteCaseStudy(formData: FormData): Promise<void> {
  const ctx = await getSessionContext();
  const supabase = await createClient();
  const id = formData.get("id") as string;
  if (!id) return;

  await supabase.from("case_studies").delete().eq("id", id).eq("org_id", ctx.orgId);
  revalidatePath("/case-studies");
  redirect("/case-studies?saved=1");
}
