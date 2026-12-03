import type { Metadata } from "next";
import { PageHeader, PhasePlaceholder } from "@/components/page-header";
import { getSessionContext } from "@/lib/auth";

export const metadata: Metadata = { title: "Campaigns" };

export default async function CampaignsPage() {
  await getSessionContext();
  return (
    <>
      <PageHeader title="Campaigns" description="Group leads by market or offer, with their own sequence settings." />
      <PhasePlaceholder
        phase="Partial production"
        title="Coming with sending"
        items={[
          "Name, description, target geography and industry",
          "Sequence length (5 by default, up to 10) and business-day gaps",
          "Assigned BAs and performance metrics",
          "A lead can be in several campaigns, with its own status in each",
        ]}
      />
    </>
  );
}
