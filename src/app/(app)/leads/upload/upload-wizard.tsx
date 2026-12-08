"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Loader2, Plus, UploadCloud, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select } from "@/components/ui/form-controls";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { LEAD_FIELDS, type LeadFieldKey } from "@/lib/leads/fields";
import {
  autoMapColumns,
  duplicateMappings,
  findInFileDuplicates,
  missingRequiredFields,
  normalizeRow,
  type ColumnMapping,
} from "@/lib/leads/normalize";
import { ACCEPTED_EXTENSIONS, MAX_FILE_BYTES, parseLeadFile, type ParsedSheet } from "@/lib/leads/parse-file";
import { IMPORT_BATCH_SIZE } from "@/lib/leads/constants";
import { createCampaignInline, finishImport, importBatch, startImport, type BatchResult } from "./actions";

type Stage = "choose" | "map" | "importing" | "done";

function formatBytes(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function UploadWizard({ campaigns: initialCampaigns }: { campaigns: { id: string; name: string }[] }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<Stage>("choose");
  const [file, setFile] = useState<File | null>(null);
  const [sheet, setSheet] = useState<ParsedSheet | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [totals, setTotals] = useState<BatchResult>({ imported: 0, duplicates: 0, suppressed: 0, errors: 0 });
  const [importId, setImportId] = useState<string | null>(null);
  const [campaignId, setCampaignId] = useState<string>("");
  const [campaigns, setCampaigns] = useState(initialCampaigns);
  const [showNewCampaign, setShowNewCampaign] = useState(false);
  const [newCampaignName, setNewCampaignName] = useState("");
  const [creatingCampaign, setCreatingCampaign] = useState(false);

  async function handleCreateCampaign() {
    if (!newCampaignName.trim()) return;
    setCreatingCampaign(true);
    try {
      const res = await createCampaignInline(newCampaignName);
      if (res.ok) {
        setCampaigns((prev) => [...prev, res.data]);
        setCampaignId(res.data.id);
        setNewCampaignName("");
        setShowNewCampaign(false);
      } else {
        setError(res.error);
      }
    } finally {
      setCreatingCampaign(false);
    }
  }

  async function handleFile(f: File) {
    setError(null);
    const lower = f.name.toLowerCase();
    if (!ACCEPTED_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      setError("Upload a .csv or .xlsx file.");
      return;
    }
    if (f.size > MAX_FILE_BYTES) {
      setError(`This file is ${formatBytes(f.size)}. The limit is 5 MB — split it into smaller files.`);
      return;
    }
    setReading(true);
    try {
      const parsed = await parseLeadFile(f);
      if (!parsed.rows.length) throw new Error("The file has a header row but no data rows.");
      setFile(f);
      setSheet(parsed);
      setMapping(autoMapColumns(parsed.headers));
      setStage("map");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read the file.");
    } finally {
      setReading(false);
    }
  }

  // Validate every row in the browser so the BA sees problems before importing.
  // The server repeats all of these checks.
  const preview = useMemo(() => {
    if (!sheet) return null;
    let valid = 0;
    let invalid = 0;
    const emails: { rowNumber: number; email: string }[] = [];
    sheet.rows.forEach((raw, i) => {
      const { lead } = normalizeRow(raw, mapping, i + 2);
      if (lead) {
        valid++;
        emails.push({ rowNumber: i + 2, email: lead.email });
      } else invalid++;
    });
    const inFileDuplicates = findInFileDuplicates(emails).size;
    return { valid: valid - inFileDuplicates, invalid, inFileDuplicates };
  }, [sheet, mapping]);

  const missing = missingRequiredFields(mapping);
  const doubled = duplicateMappings(mapping);
  const canImport = Boolean(sheet && preview && preview.valid > 0 && !missing.length && !doubled.length);

  async function runImport() {
    if (!sheet || !file) return;
    setError(null);
    setStage("importing");
    setTotals({ imported: 0, duplicates: 0, suppressed: 0, errors: 0 });

    const started = await startImport({ fileName: file.name, fileSize: file.size, totalRows: sheet.rows.length, mapping, campaignId: campaignId || null });
    if (!started.ok) {
      setError(started.error);
      setStage("map");
      return;
    }
    const id = started.data.importId;
    setImportId(id);

    const rows = sheet.rows.map((raw, i) => ({ rowNumber: i + 2, raw }));
    setProgress({ done: 0, total: rows.length });
    const running: BatchResult = { imported: 0, duplicates: 0, suppressed: 0, errors: 0 };

    for (let i = 0; i < rows.length; i += IMPORT_BATCH_SIZE) {
      const batch = rows.slice(i, i + IMPORT_BATCH_SIZE);
      const res = await importBatch({ importId: id, rows: batch });
      if (!res.ok) {
        await finishImport(id, true);
        setError(`Import stopped at row ${batch[0].rowNumber}: ${res.error} Rows before this point were saved.`);
        setStage("done");
        return;
      }
      running.imported += res.data.imported;
      running.duplicates += res.data.duplicates;
      running.suppressed += res.data.suppressed;
      running.errors += res.data.errors;
      setTotals({ ...running });
      setProgress({ done: Math.min(i + IMPORT_BATCH_SIZE, rows.length), total: rows.length });
    }

    await finishImport(id);
    setStage("done");
  }

  function reset() {
    setStage("choose");
    setFile(null);
    setSheet(null);
    setMapping({});
    setError(null);
    setImportId(null);
    if (inputRef.current) inputRef.current.value = "";
  }

  if (stage === "choose") {
    return (
      <Card>
        <CardContent className="p-6">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) void handleFile(f);
            }}
            className={`flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed px-6 py-14 text-center transition-colors duration-150 ${
              dragOver ? "border-primary bg-secondary" : "border-border"
            }`}
          >
            {reading ? (
              <Loader2 aria-hidden className="size-8 animate-spin text-primary" />
            ) : (
              <UploadCloud aria-hidden className="size-8 text-muted-foreground" />
            )}
            <div>
              <p className="text-sm font-semibold text-foreground">
                {reading ? "Reading the file…" : "Drop a .csv or .xlsx file here"}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Up to 5 MB. The first sheet is used. Apollo exports are mapped automatically.
              </p>
            </div>
            <input
              ref={inputRef}
              id="lead-file"
              type="file"
              accept=".csv,.xlsx"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
              }}
            />
            <Button variant="secondary" disabled={reading} onClick={() => inputRef.current?.click()}>
              Choose file
            </Button>
          </div>
          {error ? (
            <p role="alert" className="mt-4 flex items-start gap-2 rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive">
              <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
              {error}
            </p>
          ) : null}
        </CardContent>
      </Card>
    );
  }

  if (!sheet || !file || !preview) return null;

  if (stage === "importing" || stage === "done") {
    const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
    return (
      <Card>
        <CardHeader>
          <CardTitle>{stage === "importing" ? "Importing leads…" : error ? "Import stopped" : "Import complete"}</CardTitle>
          <CardDescription>{file.name}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          <div>
            <div className="mb-1.5 flex justify-between text-xs text-muted-foreground">
              <span>
                {progress.done.toLocaleString()} of {progress.total.toLocaleString()} rows checked
              </span>
              <span className="tabular">{pct}%</span>
            </div>
            <div
              className="h-2 overflow-hidden rounded-full bg-muted"
              role="progressbar"
              aria-valuenow={pct}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Import progress"
            >
              <div className="h-full bg-primary transition-[width] duration-300" style={{ width: `${pct}%` }} />
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "Imported", value: totals.imported, tone: "text-success" },
              { label: "Duplicates skipped", value: totals.duplicates, tone: "text-foreground" },
              { label: "Suppressed", value: totals.suppressed, tone: "text-foreground" },
              { label: "Rows with errors", value: totals.errors, tone: totals.errors ? "text-destructive" : "text-foreground" },
            ].map((s) => (
              <div key={s.label} className="rounded-md border border-border px-3 py-2.5">
                <dt className="text-xs text-muted-foreground">{s.label}</dt>
                <dd className={`tabular mt-0.5 text-lg font-semibold ${s.tone}`}>{s.value.toLocaleString()}</dd>
              </div>
            ))}
          </dl>
          {error ? (
            <p role="alert" className="flex items-start gap-2 rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive">
              <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
              {error}
            </p>
          ) : null}
          {stage === "done" ? (
            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link href="/leads">View leads</Link>
              </Button>
              {importId ? (
                <Button asChild variant="secondary">
                  <Link href={`/leads/imports/${importId}`}>See skipped rows</Link>
                </Button>
              ) : null}
              <Button variant="ghost" onClick={reset}>
                Upload another file
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    );
  }

  const fieldOptions = LEAD_FIELDS.map((f) => ({ value: f.key, label: `${f.label}${f.required ? " *" : ""}` }));
  const previewRows = sheet.rows.slice(0, 5);
  // Raw value of a field from a row, for rows that fail validation.
  const rawField = (raw: Record<string, string>, key: LeadFieldKey) => {
    const header = Object.keys(mapping).find((h) => mapping[h] === key);
    return header ? raw[header]?.trim() || null : null;
  };
  const firstRowForEmail = new Map<string, number>();

  return (
    <div className="space-y-5">
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4 py-3">
          <div className="flex items-center gap-3">
            <FileSpreadsheet aria-hidden className="size-5 text-primary" />
            <div>
              <p className="text-sm font-medium text-foreground">{file.name}</p>
              <p className="text-xs text-muted-foreground">
                {formatBytes(file.size)} · {sheet.rows.length.toLocaleString()} rows · {sheet.headers.length} columns
              </p>
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={reset}>
            <X aria-hidden /> Choose a different file
          </Button>
        </CardContent>
      </Card>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_280px]">
        <Card>
          <CardHeader>
            <CardTitle>Map columns</CardTitle>
            <CardDescription>
              Matching columns were mapped automatically. Fields marked * are required. Unmapped columns are still kept
              in the lead’s original data.
            </CardDescription>
          </CardHeader>
          <Table>
            <THead>
              <TR>
                <TH>Column in your file</TH>
                <TH>Example value</TH>
                <TH className="w-64">Maps to</TH>
              </TR>
            </THead>
            <TBody>
              {sheet.headers.map((header) => {
                const example = sheet.rows.find((r) => r[header]?.trim())?.[header] ?? "";
                const value = mapping[header] ?? "";
                const isDoubled = value !== "" && doubled.includes(value as LeadFieldKey);
                return (
                  <TR key={header}>
                    <TD className="font-medium">{header}</TD>
                    <TD className="max-w-56 truncate text-muted-foreground" title={example}>
                      {example || <span className="italic">empty</span>}
                    </TD>
                    <TD>
                      <Select
                        aria-label={`Field for column ${header}`}
                        aria-invalid={isDoubled || undefined}
                        value={value}
                        onChange={(e) =>
                          setMapping((m) => ({ ...m, [header]: (e.target.value || null) as LeadFieldKey | null }))
                        }
                      >
                        <option value="">Don’t import</option>
                        {fieldOptions.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </Select>
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </Card>

        <div className="space-y-5">
          {/* Campaign selector */}
          <Card>
            <CardHeader>
              <CardTitle>Assign to campaign</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Select
                aria-label="Campaign"
                value={campaignId}
                onChange={(e) => setCampaignId(e.target.value)}
              >
                <option value="">No campaign (import only)</option>
                {campaigns.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </Select>
              {showNewCampaign ? (
                <div className="space-y-2">
                  <input
                    type="text"
                    placeholder="Campaign name"
                    value={newCampaignName}
                    onChange={(e) => setNewCampaignName(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") void handleCreateCampaign(); }}
                    className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                    autoFocus
                  />
                  <div className="flex gap-2">
                    <Button size="sm" disabled={!newCampaignName.trim() || creatingCampaign} onClick={() => void handleCreateCampaign()}>
                      {creatingCampaign ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
                      Create
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => { setShowNewCampaign(false); setNewCampaignName(""); }}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowNewCampaign(true)}
                  className="flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                >
                  <Plus className="size-3.5" /> Create new campaign
                </button>
              )}
              <p className="text-xs text-muted-foreground">
                All imported leads will be assigned to the selected campaign.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Before you import</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Ready to import</span>
                <span className="tabular font-semibold text-success">{preview.valid.toLocaleString()}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Missing email or company</span>
                <span className="tabular font-semibold">{preview.invalid.toLocaleString()}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Repeated in this file</span>
                <span className="tabular font-semibold">{preview.inFileDuplicates.toLocaleString()}</span>
              </div>
              <p className="border-t border-border pt-3 text-xs text-muted-foreground">
                Emails already in your leads, or on the suppression list, are skipped during the import and listed in
                import history.
              </p>
              {missing.length ? (
                <p role="alert" className="rounded-md bg-destructive-soft px-3 py-2 text-xs text-destructive">
                  Map the required field{missing.length > 1 ? "s" : ""}:{" "}
                  {missing.map((k) => LEAD_FIELDS.find((f) => f.key === k)?.label).join(", ")}.
                </p>
              ) : null}
              {doubled.length ? (
                <p role="alert" className="rounded-md bg-destructive-soft px-3 py-2 text-xs text-destructive">
                  Each field can come from one column only:{" "}
                  {doubled.map((k) => LEAD_FIELDS.find((f) => f.key === k)?.label).join(", ")}.
                </p>
              ) : null}
              {error ? (
                <p role="alert" className="rounded-md bg-destructive-soft px-3 py-2 text-xs text-destructive">
                  {error}
                </p>
              ) : null}
              <Button className="w-full" disabled={!canImport} onClick={runImport}>
                <CheckCircle2 aria-hidden /> Import {preview.valid.toLocaleString()} leads
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Preview</CardTitle>
          <CardDescription>First {previewRows.length} rows as they will be imported.</CardDescription>
        </CardHeader>
        <Table>
          <THead>
            <TR>
              <TH>Row</TH>
              <TH>Email</TH>
              <TH>Name</TH>
              <TH>Company</TH>
              <TH>Title</TH>
              <TH>Country</TH>
              <TH>Status</TH>
            </TR>
          </THead>
          <TBody>
            {previewRows.map((raw, i) => {
              const rowNumber = i + 2;
              const { lead, issues } = normalizeRow(raw, mapping, rowNumber);
              const repeatOf = lead ? firstRowForEmail.get(lead.email) : undefined;
              if (lead && repeatOf === undefined) firstRowForEmail.set(lead.email, rowNumber);
              const name = [rawField(raw, "first_name"), rawField(raw, "last_name")].filter(Boolean).join(" ");
              return (
                <TR key={i}>
                  <TD className="tabular text-muted-foreground">{rowNumber}</TD>
                  <TD>{lead?.email ?? rawField(raw, "email") ?? "—"}</TD>
                  <TD>{name || "—"}</TD>
                  <TD>{lead?.company_name ?? rawField(raw, "company_name") ?? "—"}</TD>
                  <TD className="text-muted-foreground">{rawField(raw, "title") ?? "—"}</TD>
                  <TD className="text-muted-foreground">{rawField(raw, "country") ?? "—"}</TD>
                  <TD>
                    {lead && repeatOf !== undefined ? (
                      <Badge tone="neutral">Repeats row {repeatOf} — skipped</Badge>
                    ) : lead ? (
                      <Badge tone="success">Ready</Badge>
                    ) : (
                      <Badge tone="danger" title={issues.map((x) => x.message).join("; ")}>
                        {issues[0]?.message}
                      </Badge>
                    )}
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}
