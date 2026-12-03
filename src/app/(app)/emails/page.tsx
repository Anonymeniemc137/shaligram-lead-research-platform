import type { Metadata } from "next";
import { PageHeader, PhasePlaceholder } from "@/components/page-header";
import { getSessionContext } from "@/lib/auth";

export const metadata: Metadata = { title: "Email review" };

export default async function EmailReviewPage() {
  await getSessionContext();
  return (
    <>
      <PageHeader title="Email review" description="Review research, edit drafts and approve each email." />
      <PhasePlaceholder
        phase="Phase 3 · Emails"
        title="Coming after research"
        items={[
          "Two versions of the first email side by side; the BA picks one",
          "Four follow-ups, each with a different reason to reply",
          "Edit, regenerate, or ask Claude to revise from your feedback",
          "Approve each email; nothing can be scheduled without approval",
          "Full version history; you’re notified when an admin edits your email",
        ]}
      />
    </>
  );
}
