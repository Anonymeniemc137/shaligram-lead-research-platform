import type { Metadata } from "next";
import { PageHeader, PhasePlaceholder } from "@/components/page-header";
import { getSessionContext } from "@/lib/auth";

export const metadata: Metadata = { title: "Analytics" };

export default async function AnalyticsPage() {
  await getSessionContext();
  return (
    <>
      <PageHeader title="Analytics" description="Pipeline, research activity and campaign performance." />
      <PhasePlaceholder
        phase="Full build"
        title="Coming last"
        items={[
          "Lead pipeline, research activity, BA performance and campaign results",
          "Emails sent, replies, bounce rate, unsubscribes and average score",
          "Filters by BA, campaign, country, industry, score, status and signal",
        ]}
      />
    </>
  );
}
