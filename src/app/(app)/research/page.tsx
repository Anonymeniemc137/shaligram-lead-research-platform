import type { Metadata } from "next";
import { PageHeader, PhasePlaceholder } from "@/components/page-header";
import { getSessionContext } from "@/lib/auth";

export const metadata: Metadata = { title: "Research queue" };

export default async function ResearchQueuePage() {
  await getSessionContext();
  return (
    <>
      <PageHeader title="Research queue" description="Background research jobs and their progress." />
      <PhasePlaceholder
        phase="Phase 2 · AI research"
        title="Coming next"
        items={[
          "Select leads and click Start research; jobs keep running after you close the browser",
          "Live progress, with pause, resume and retry for failed jobs",
          "One active research job per lead, so nothing is processed twice",
          "Token, web-search and Apollo credit usage per lead, with the cost cap enforced",
        ]}
      />
    </>
  );
}
