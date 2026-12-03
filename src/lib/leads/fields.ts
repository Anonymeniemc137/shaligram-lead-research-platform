/**
 * Application lead fields and the spreadsheet headers that map to them
 * automatically. Aliases cover the Apollo people export and the field names
 * in the original brief. Matching ignores case, spaces and punctuation.
 */
export type FieldType = "text" | "email" | "url" | "integer" | "number" | "phone";

export type LeadFieldKey =
  | "first_name"
  | "last_name"
  | "email"
  | "title"
  | "seniority"
  | "company_name"
  | "company_website"
  | "company_linkedin_url"
  | "person_linkedin_url"
  | "industry"
  | "employee_count"
  | "city"
  | "state"
  | "country"
  | "corporate_phone"
  | "company_phone"
  | "annual_revenue"
  | "total_funding"
  | "service_opportunity"
  | "notes";

export type LeadFieldDef = {
  key: LeadFieldKey;
  label: string;
  type: FieldType;
  required?: boolean;
  aliases: string[];
};

export const LEAD_FIELDS: LeadFieldDef[] = [
  { key: "email", label: "Contact email", type: "email", required: true, aliases: ["Email", "Contact Email", "Work Email", "Email Address"] },
  { key: "company_name", label: "Company name", type: "text", required: true, aliases: ["Company Name", "Company", "Organization", "Organisation", "Account Name"] },
  { key: "first_name", label: "First name", type: "text", aliases: ["First Name", "Contact First Name", "Firstname"] },
  { key: "last_name", label: "Last name", type: "text", aliases: ["Last Name", "Contact Last Name", "Lastname", "Surname"] },
  { key: "title", label: "Job title", type: "text", aliases: ["Title", "Job Title", "Position", "Designation"] },
  { key: "seniority", label: "Seniority", type: "text", aliases: ["Seniority"] },
  { key: "company_website", label: "Company website", type: "url", aliases: ["Website", "Company Website", "Domain", "Company Domain", "URL"] },
  { key: "company_linkedin_url", label: "Company LinkedIn URL", type: "url", aliases: ["Company Linkedin Url", "Company LinkedIn"] },
  { key: "person_linkedin_url", label: "Person LinkedIn URL", type: "url", aliases: ["Person Linkedin Url", "LinkedIn URL", "Linkedin", "Contact LinkedIn"] },
  { key: "industry", label: "Industry", type: "text", aliases: ["Industry"] },
  { key: "employee_count", label: "Company size (employees)", type: "integer", aliases: ["# Employees", "Employees", "Company Size", "Number of Employees", "Headcount"] },
  { key: "city", label: "City", type: "text", aliases: ["City"] },
  { key: "state", label: "State / region", type: "text", aliases: ["State", "Region", "Province"] },
  { key: "country", label: "Country", type: "text", aliases: ["Country"] },
  { key: "corporate_phone", label: "Corporate phone", type: "phone", aliases: ["Corporate Phone", "Phone", "Work Phone"] },
  { key: "company_phone", label: "Company phone", type: "phone", aliases: ["Company Phone"] },
  { key: "annual_revenue", label: "Annual revenue", type: "number", aliases: ["Annual Revenue", "Revenue"] },
  { key: "total_funding", label: "Total funding", type: "number", aliases: ["Total Funding", "Funding"] },
  { key: "service_opportunity", label: "Service opportunity", type: "text", aliases: ["Service Opportunity", "Opportunity"] },
  { key: "notes", label: "Additional notes", type: "text", aliases: ["Additional Notes", "Notes", "Comments"] },
];

/**
 * Headers that are deliberately never mapped. Secondary emails are kept only in
 * the original row data and are never used for sending (decision D34).
 */
export const IGNORED_HEADER_ALIASES = ["Secondary Email", "Personal Email", "Other Email"];

export const REQUIRED_FIELDS = LEAD_FIELDS.filter((f) => f.required).map((f) => f.key);

export function fieldByKey(key: LeadFieldKey): LeadFieldDef {
  const found = LEAD_FIELDS.find((f) => f.key === key);
  if (!found) throw new Error(`Unknown field ${key}`);
  return found;
}
