import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { getSessionContext } from "@/lib/auth";
import { CaseStudyForm } from "../case-study-form";
import { addCaseStudy } from "../actions";

export const metadata: Metadata = { title: "New case study" };

export default async function NewCaseStudyPage() {
  await getSessionContext();
  return (
    <>
      <Link href="/case-studies" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft aria-hidden className="size-4" /> Case studies
      </Link>
      <PageHeader title="Add case study" description="Add a past project to your library. Claude will match it to prospects during research." />
      <CaseStudyForm action={addCaseStudy} submitLabel="Save case study" />
    </>
  );
}
