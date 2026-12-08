import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { UploadWizard } from "./upload-wizard";

export const metadata: Metadata = { title: "Upload leads" };

export default async function UploadLeadsPage() {
  const ctx = await getSessionContext();
  const supabase = await createClient();

  const { data: campaigns } = await supabase
    .from("campaigns")
    .select("id, name")
    .eq("org_id", ctx.orgId)
    .in("status", ["draft", "active"])
    .order("name");

  return (
    <>
      <PageHeader
        title="Upload leads"
        description="Import prospects from a CSV or Excel file. Each lead keeps its original row, and research results are stored separately."
      />
      <UploadWizard campaigns={(campaigns ?? []).map((c) => ({ id: c.id, name: c.name }))} />
    </>
  );
}
