import { IGNORED_HEADER_ALIASES, LEAD_FIELDS, REQUIRED_FIELDS, type LeadFieldKey } from "./fields";

export type RawRow = Record<string, string>;
export type ColumnMapping = Record<string, LeadFieldKey | null>;

export type RowIssue = {
  row: number; // 1-based spreadsheet row, counting the header as row 1
  field?: string;
  message: string;
  status: "error" | "duplicate" | "suppressed";
};

export type NormalizedLead = {
  email: string;
  company_name: string;
  first_name: string | null;
  last_name: string | null;
  title: string | null;
  seniority: string | null;
  company_website: string | null;
  company_domain: string | null;
  company_linkedin_url: string | null;
  person_linkedin_url: string | null;
  industry: string | null;
  employee_count: number | null;
  city: string | null;
  state: string | null;
  country: string | null;
  corporate_phone: string | null;
  company_phone: string | null;
  annual_revenue: number | null;
  total_funding: number | null;
  service_opportunity: string | null;
  notes: string | null;
};

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9#]/g, "");

/** Suggests a field for each header. Blank and deliberately-ignored headers map to null. */
export function autoMapColumns(headers: string[]): ColumnMapping {
  const mapping: ColumnMapping = {};
  const used = new Set<LeadFieldKey>();
  const ignored = new Set(IGNORED_HEADER_ALIASES.map(squash));

  for (const header of headers) {
    const key = squash(header);
    if (!key || ignored.has(key)) {
      mapping[header] = null;
      continue;
    }
    const field = LEAD_FIELDS.find((f) => !used.has(f.key) && f.aliases.some((a) => squash(a) === key));
    mapping[header] = field ? field.key : null;
    if (field) used.add(field.key);
  }
  return mapping;
}

export function missingRequiredFields(mapping: ColumnMapping): LeadFieldKey[] {
  const mapped = new Set(Object.values(mapping).filter(Boolean));
  return REQUIRED_FIELDS.filter((k) => !mapped.has(k));
}

/** Headers mapped to the same field more than once. */
export function duplicateMappings(mapping: ColumnMapping): LeadFieldKey[] {
  const counts = new Map<LeadFieldKey, number>();
  for (const v of Object.values(mapping)) if (v) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].filter(([, n]) => n > 1).map(([k]) => k);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// Free mail providers never identify the prospect's company.
const FREE_MAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "outlook.com", "hotmail.com", "live.com",
  "icloud.com", "me.com", "aol.com", "proton.me", "protonmail.com", "gmx.com", "zoho.com",
]);

function clean(value: string | undefined): string | null {
  if (value === undefined || value === null) return null;
  // Excel exports often prefix numbers with ' to keep them as text.
  const v = String(value).replace(/^﻿/, "").trim().replace(/^'+/, "").trim();
  return v === "" ? null : v;
}

function parseNumber(value: string): number | null {
  const v = value.replace(/[$,£€₹\s]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(v)) return null;
  return Number(v);
}

export function normalizeUrl(value: string): string | null {
  const withScheme = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  try {
    const url = new URL(withScheme);
    if (!url.hostname.includes(".")) return null;
    url.protocol = "https:";
    return url.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

export function domainFromUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

export function normalizeEmail(value: string) {
  return value.trim().toLowerCase();
}

/**
 * Applies the column mapping to one row and validates it.
 * Returns the cleaned lead, or the list of problems that stop it importing.
 */
export function normalizeRow(
  raw: RawRow,
  mapping: ColumnMapping,
  rowNumber: number,
): { lead: NormalizedLead | null; issues: RowIssue[] } {
  const issues: RowIssue[] = [];
  const values: Partial<Record<LeadFieldKey, string | null>> = {};

  for (const [header, field] of Object.entries(mapping)) {
    if (field) values[field] = clean(raw[header]);
  }

  const lead: NormalizedLead = {
    email: "",
    company_name: "",
    first_name: values.first_name ?? null,
    last_name: values.last_name ?? null,
    title: values.title ?? null,
    seniority: values.seniority ?? null,
    company_website: null,
    company_domain: null,
    company_linkedin_url: null,
    person_linkedin_url: null,
    industry: values.industry ?? null,
    employee_count: null,
    city: values.city ?? null,
    state: values.state ?? null,
    country: values.country ?? null,
    corporate_phone: values.corporate_phone ?? null,
    company_phone: values.company_phone ?? null,
    annual_revenue: null,
    total_funding: null,
    service_opportunity: values.service_opportunity ?? null,
    notes: values.notes ?? null,
  };

  // Required: email
  const email = values.email ? normalizeEmail(values.email) : null;
  if (!email) issues.push({ row: rowNumber, field: "email", message: "Email is missing", status: "error" });
  else if (!EMAIL_RE.test(email)) issues.push({ row: rowNumber, field: "email", message: `“${values.email}” is not a valid email`, status: "error" });
  else lead.email = email;

  // Required: company name
  if (!values.company_name) issues.push({ row: rowNumber, field: "company_name", message: "Company name is missing", status: "error" });
  else lead.company_name = values.company_name;

  // URLs are optional: a malformed URL is left empty (the original stays in the raw row)
  // rather than blocking the whole lead.
  for (const key of ["company_website", "company_linkedin_url", "person_linkedin_url"] as const) {
    const v = values[key];
    if (!v) continue;
    const url = normalizeUrl(v);
    if (url) lead[key] = url;
  }

  // Company domain: from the website, otherwise from a work email address.
  lead.company_domain = domainFromUrl(lead.company_website);
  if (!lead.company_domain && lead.email) {
    const emailDomain = lead.email.split("@")[1];
    if (emailDomain && !FREE_MAIL_DOMAINS.has(emailDomain)) lead.company_domain = emailDomain;
  }

  if (values.employee_count) {
    const n = parseNumber(values.employee_count);
    if (n !== null && Number.isInteger(n) && n >= 0) lead.employee_count = n;
  }
  for (const key of ["annual_revenue", "total_funding"] as const) {
    const v = values[key];
    if (v) {
      const n = parseNumber(v);
      if (n !== null && n >= 0) lead[key] = n;
    }
  }

  return { lead: issues.length ? null : lead, issues };
}

/** Marks rows whose email already appeared earlier in the same file. */
export function findInFileDuplicates(rows: { rowNumber: number; email: string }[]): Map<number, number> {
  const firstSeen = new Map<string, number>();
  const duplicates = new Map<number, number>(); // row -> first row with this email
  for (const { rowNumber, email } of rows) {
    const prior = firstSeen.get(email);
    if (prior !== undefined) duplicates.set(rowNumber, prior);
    else firstSeen.set(email, rowNumber);
  }
  return duplicates;
}
