import type { Metadata } from "next";
import { PageHeader, PhasePlaceholder } from "@/components/page-header";
import { getSessionContext } from "@/lib/auth";

export const metadata: Metadata = { title: "Sequences" };

export default async function SequencesPage() {
  await getSessionContext();
  return (
    <>
      <PageHeader title="Sequences" description="Scheduled and sent emails, sent from your own mailbox." />
      <PhasePlaceholder
        phase="Partial production · Sending"
        title="Coming with sending"
        items={[
          "Suggested send dates on weekdays in your time zone, adjustable with a date and time picker",
          "Follow-ups sent as replies in the same thread",
          "Sequence stops on reply, bounce or unsubscribe; out-of-office replies don’t stop it",
          "Daily limit counter; emails over the limit wait for the next available slot",
        ]}
      />
    </>
  );
}
