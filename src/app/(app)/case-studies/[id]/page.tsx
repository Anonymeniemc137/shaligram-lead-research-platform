import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { CaseStudyForm } from "../case-study-form";
import { updateCaseStudy } from "../actions";

export const metadata: Metadata = { title: "Edit case study" };

export default async function EditCaseStudyPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();

  const ctx = await getSessionContext();
  const supabase = await createClient();
  const { data: study } = await supabase
    .from("case_studies")
    .select("*")
    .eq("id", id)
    .eq("org_id", ctx.orgId)
    .single();

  if (!study) notFound();

  return (
    <>
      <Link href="/case-studies" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft aria-hidden className="size-4" /> Case studies
      </Link>
      <PageHeader title={`Edit: ${study.project_name}`} />
      <CaseStudyForm
        study={{
          id: study.id,
          project_name: study.project_name,
          client_industry: study.client_industry,
          client_description: study.client_description,
          business_problem: study.business_problem,
          solution_delivered: study.solution_delivered,
          technologies_used: study.technologies_used as string[],
          project_outcomes: study.project_outcomes,
          measurable_results: study.measurable_results,
          relevant_services: study.relevant_services as string[],
          case_study_url: study.case_study_url,
          category: study.category ?? null,
        }}
        action={updateCaseStudy}
        submitLabel="Update case study"
      />
    </>
  );
}
