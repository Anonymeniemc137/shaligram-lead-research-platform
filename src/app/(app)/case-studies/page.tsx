import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink, Library, Plus } from "lucide-react";
import { Flash } from "@/components/flash";
import { EmptyState, PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { getSessionContext } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Case studies" };

export default async function CaseStudiesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const ctx = await getSessionContext();
  const supabase = await createClient();

  const { data: studies } = await supabase
    .from("case_studies")
    .select("*")
    .eq("org_id", ctx.orgId)
    .order("created_at", { ascending: false });

  return (
    <>
      <PageHeader
        title="Case studies"
        description="Past projects Claude can match to prospects. Only these are ever cited — nothing is invented."
        actions={
          <Button asChild>
            <Link href="/case-studies/new">
              <Plus aria-hidden /> Add case study
            </Link>
          </Button>
        }
      />
      <Flash saved={sp.saved} error={sp.error} />

      {!studies?.length ? (
        <EmptyState
          icon={<Library />}
          title="No case studies yet"
          description="Add your past projects so Claude can match them to prospects during research."
          action={
            <Button asChild>
              <Link href="/case-studies/new">Add case study</Link>
            </Button>
          }
        />
      ) : (
        <Card>
          <Table>
            <THead>
              <TR>
                <TH>Project</TH>
                <TH>Industry</TH>
                <TH>Technologies</TH>
                <TH>Services</TH>
                <TH>Outcomes</TH>
                <TH />
              </TR>
            </THead>
            <TBody>
              {studies.map((cs) => (
                <TR key={cs.id}>
                  <TD>
                    <Link
                      href={`/case-studies/${cs.id}`}
                      className="font-medium text-foreground hover:text-primary hover:underline"
                    >
                      {cs.project_name}
                    </Link>
                    {cs.case_study_url && (
                      <a
                        href={cs.case_study_url}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="ml-2 inline-flex items-center gap-0.5 text-xs text-primary hover:underline"
                      >
                        Link <ExternalLink className="size-3" />
                      </a>
                    )}
                  </TD>
                  <TD className="text-muted-foreground">{cs.client_industry ?? "—"}</TD>
                  <TD>
                    <div className="flex flex-wrap gap-1">
                      {(cs.technologies_used as string[]).slice(0, 4).map((t) => (
                        <Badge key={t} tone="neutral">{t}</Badge>
                      ))}
                      {(cs.technologies_used as string[]).length > 4 && (
                        <Badge tone="neutral">+{(cs.technologies_used as string[]).length - 4}</Badge>
                      )}
                    </div>
                  </TD>
                  <TD>
                    <div className="flex flex-wrap gap-1">
                      {(cs.relevant_services as string[]).slice(0, 3).map((s) => (
                        <Badge key={s} tone="info">{s}</Badge>
                      ))}
                    </div>
                  </TD>
                  <TD className="max-w-xs truncate text-muted-foreground">
                    {cs.project_outcomes ?? "—"}
                  </TD>
                  <TD>
                    <div className="flex gap-1">
                      <Button asChild variant="ghost" size="sm">
                        <Link href={`/case-studies/${cs.id}`}>Edit</Link>
                      </Button>
                      <form action={async (fd: FormData) => { "use server"; const { deleteCaseStudy: del } = await import("./actions"); await del(fd); }}>
                        <input type="hidden" name="id" value={cs.id} />
                        <Button type="submit" variant="ghost" size="sm" className="text-destructive">
                          Delete
                        </Button>
                      </form>
                    </div>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
    </>
  );
}
