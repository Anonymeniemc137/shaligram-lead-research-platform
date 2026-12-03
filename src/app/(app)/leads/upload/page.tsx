import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { getSessionContext } from "@/lib/auth";
import { UploadWizard } from "./upload-wizard";

export const metadata: Metadata = { title: "Upload leads" };

export default async function UploadLeadsPage() {
  // Confirms the user is signed in and belongs to an organisation before showing the form.
  await getSessionContext();
  return (
    <>
      <PageHeader
        title="Upload leads"
        description="Import prospects from a CSV or Excel file. Each lead keeps its original row, and research results are stored separately."
      />
      <UploadWizard />
    </>
  );
}
