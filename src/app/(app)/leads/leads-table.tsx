"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { PriorityBadge, ResearchStatusBadge } from "@/components/status-badge";
import { LeadsToolbar } from "./leads-toolbar";

type Lead = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string;
  title: string | null;
  company_name: string;
  company_domain: string | null;
  industry: string | null;
  country: string | null;
  employee_count: number | null;
  research_status: string;
  opportunity_score: number | null;
  priority: string | null;
  created_at: string;
  owner: { full_name: string | null; email: string } | null;
};

function formatDate(value: string, tz: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", timeZone: tz,
  }).format(new Date(value));
}

export function LeadsTable({
  leads,
  showAdmin,
  timezone,
  page,
  pages,
  total,
  filters,
}: {
  leads: Lead[];
  showAdmin: boolean;
  timezone: string;
  page: number;
  pages: number;
  total: number;
  filters: { q: string; status: string; country: string; industry: string; owner: string };
}) {
  const pageHrefFn = (p: number) => {
    const sp = new URLSearchParams();
    if (filters.q) sp.set("q", filters.q);
    if (filters.status) sp.set("status", filters.status);
    if (filters.country) sp.set("country", filters.country);
    if (filters.industry) sp.set("industry", filters.industry);
    if (filters.owner) sp.set("owner", filters.owner);
    sp.set("page", String(p));
    return `/leads?${sp.toString()}`;
  };
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const PAGE_SIZE = 50;

  const toggle = useCallback((id: string, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const toggleAll = useCallback(
    (checked: boolean) => {
      if (checked) {
        setSelected(new Set(leads.map((l) => l.id)));
      } else {
        setSelected(new Set());
      }
    },
    [leads],
  );

  const allChecked = leads.length > 0 && selected.size === leads.length;
  const someChecked = selected.size > 0 && selected.size < leads.length;

  return (
    <>
      <LeadsToolbar
        selectedIds={[...selected]}
        onClear={() => setSelected(new Set())}
      />
      <Card>
        <Table>
          <THead>
            <TR>
              <TH className="w-10">
                <input
                  type="checkbox"
                  checked={allChecked}
                  ref={(el) => { if (el) el.indeterminate = someChecked; }}
                  onChange={(e) => toggleAll(e.target.checked)}
                  className="size-4 rounded border-border text-primary accent-primary"
                  aria-label="Select all"
                />
              </TH>
              <TH>Contact</TH>
              <TH>Company</TH>
              <TH>Industry</TH>
              <TH>Country</TH>
              <TH className="text-right">Employees</TH>
              <TH>Research</TH>
              <TH className="text-right">Score</TH>
              <TH>Priority</TH>
              {showAdmin ? <TH>BA</TH> : null}
              <TH>Added</TH>
            </TR>
          </THead>
          <TBody>
            {leads.map((lead) => {
              const ownerProfile = lead.owner;
              const name = [lead.first_name, lead.last_name].filter(Boolean).join(" ");
              return (
                <TR key={lead.id} className={selected.has(lead.id) ? "bg-primary/5" : undefined}>
                  <TD>
                    <input
                      type="checkbox"
                      checked={selected.has(lead.id)}
                      onChange={(e) => toggle(lead.id, e.target.checked)}
                      className="size-4 rounded border-border text-primary accent-primary"
                      aria-label={`Select ${name || lead.email}`}
                    />
                  </TD>
                  <TD>
                    <Link
                      href={`/leads/${lead.id}`}
                      className="font-medium text-foreground hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {name || lead.email}
                    </Link>
                    <p className="text-xs text-muted-foreground">{lead.title ?? lead.email}</p>
                  </TD>
                  <TD>
                    {lead.company_name}
                    {lead.company_domain ? <p className="text-xs text-muted-foreground">{lead.company_domain}</p> : null}
                  </TD>
                  <TD className="text-muted-foreground">{lead.industry ?? "—"}</TD>
                  <TD className="text-muted-foreground">{lead.country ?? "—"}</TD>
                  <TD className="tabular text-right text-muted-foreground">{lead.employee_count?.toLocaleString() ?? "—"}</TD>
                  <TD>
                    <ResearchStatusBadge status={lead.research_status} />
                  </TD>
                  <TD className="tabular text-right font-medium">{lead.opportunity_score ?? "—"}</TD>
                  <TD>
                    <PriorityBadge priority={lead.priority} />
                  </TD>
                  {showAdmin ? <TD className="text-muted-foreground">{ownerProfile?.full_name ?? ownerProfile?.email ?? "—"}</TD> : null}
                  <TD className="whitespace-nowrap text-muted-foreground">{formatDate(lead.created_at, timezone)}</TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
        <div className="flex items-center justify-between border-t border-border px-4 py-3 text-sm text-muted-foreground">
          <span className="tabular">
            {((page - 1) * PAGE_SIZE + 1).toLocaleString()}–{Math.min(page * PAGE_SIZE, total).toLocaleString()} of{" "}
            {total.toLocaleString()}
          </span>
          <div className="flex gap-2">
            {page > 1 ? (
              <Button asChild variant="secondary" size="sm">
                <Link href={pageHrefFn(page - 1)}>Previous</Link>
              </Button>
            ) : null}
            {page < pages ? (
              <Button asChild variant="secondary" size="sm">
                <Link href={pageHrefFn(page + 1)}>Next</Link>
              </Button>
            ) : null}
          </div>
        </div>
      </Card>
    </>
  );
}
