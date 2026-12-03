import type { Metadata } from "next";
import { PageHeader, PhasePlaceholder } from "@/components/page-header";
import { getSessionContext } from "@/lib/auth";

export const metadata: Metadata = { title: "Case studies" };

export default async function CaseStudiesPage() {
  await getSessionContext();
  return (
    <>
      <PageHeader title="Case studies" description="Past projects Claude can match to prospects. Only these are ever cited." />
      <PhasePlaceholder
        phase="Phase 3 · Case studies"
        title="Coming next"
        items={[
          "Admins add project, industry, problem, solution, technologies, outcomes and results",
          "Claude picks the 2–3 best matches per prospect and explains why",
          "No client names, projects or results are ever invented",
        ]}
      />
    </>
  );
}
