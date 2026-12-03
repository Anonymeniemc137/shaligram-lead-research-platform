import { describe, expect, it } from "vitest";
import {
  autoMapColumns,
  duplicateMappings,
  findInFileDuplicates,
  missingRequiredFields,
  normalizeRow,
} from "./normalize";

// Header row exactly as in the Apollo export Ravi shared, including the blank column.
const APOLLO_HEADERS = [
  "First Name", "Last Name", "Title", "Company Name", "Email", "Seniority", "Corporate Phone",
  "# Employees", "Industry", "Person Linkedin Url", "Website", "Company Linkedin Url", "City",
  "State", "Country", "Company Phone", "Column 17 (no header)", "Annual Revenue", "Total Funding",
  "Secondary Email",
];

const SAMPLE_ROW: Record<string, string> = {
  "First Name": "Dominique",
  "Last Name": "Bischof",
  Title: "CTO",
  "Company Name": "CompostNow",
  Email: "dominique@compostnow.org",
  Seniority: "C suite",
  "Corporate Phone": "'+1 919-526-0403",
  "# Employees": "39",
  Industry: "environmental services",
  "Person Linkedin Url": "http://www.linkedin.com/in/dpbischof",
  Website: "https://compostnow.org",
  "Company Linkedin Url": "http://www.linkedin.com/company/compostnowinc",
  City: "Raleigh",
  State: "North Carolina",
  Country: "United States",
  "Company Phone": "'+1 919-526-0403",
  "Column 17 (no header)": "",
  "Annual Revenue": "1000",
  "Total Funding": "4045000",
  "Secondary Email": "dbischof@gmail.com",
};

describe("autoMapColumns", () => {
  const mapping = autoMapColumns(APOLLO_HEADERS);

  it("maps every Apollo column to the right field", () => {
    expect(mapping).toMatchObject({
      "First Name": "first_name",
      "Last Name": "last_name",
      Title: "title",
      "Company Name": "company_name",
      Email: "email",
      Seniority: "seniority",
      "Corporate Phone": "corporate_phone",
      "# Employees": "employee_count",
      Industry: "industry",
      "Person Linkedin Url": "person_linkedin_url",
      Website: "company_website",
      "Company Linkedin Url": "company_linkedin_url",
      City: "city",
      State: "state",
      Country: "country",
      "Company Phone": "company_phone",
      "Annual Revenue": "annual_revenue",
      "Total Funding": "total_funding",
    });
  });

  it("never maps the secondary email or the blank column", () => {
    expect(mapping["Secondary Email"]).toBeNull();
    expect(mapping["Column 17 (no header)"]).toBeNull();
  });

  it("has all required fields and no field mapped twice", () => {
    expect(missingRequiredFields(mapping)).toEqual([]);
    expect(duplicateMappings(mapping)).toEqual([]);
  });

  it("reports missing required fields", () => {
    expect(missingRequiredFields(autoMapColumns(["First Name", "Title"]))).toEqual(["email", "company_name"]);
  });
});

describe("normalizeRow", () => {
  const mapping = autoMapColumns(APOLLO_HEADERS);

  it("cleans the Apollo sample row", () => {
    const { lead, issues } = normalizeRow(SAMPLE_ROW, mapping, 2);
    expect(issues).toEqual([]);
    expect(lead).toMatchObject({
      email: "dominique@compostnow.org",
      company_name: "CompostNow",
      corporate_phone: "+1 919-526-0403", // leading apostrophe removed
      employee_count: 39,
      annual_revenue: 1000,
      total_funding: 4045000,
      company_website: "https://compostnow.org",
      company_domain: "compostnow.org",
      person_linkedin_url: "https://www.linkedin.com/in/dpbischof",
    });
  });

  it("never carries the secondary email into the lead", () => {
    const { lead } = normalizeRow(SAMPLE_ROW, mapping, 2);
    expect(JSON.stringify(lead)).not.toContain("dbischof@gmail.com");
  });

  it("lower-cases and trims emails", () => {
    const { lead } = normalizeRow({ ...SAMPLE_ROW, Email: "  Dominique@CompostNow.ORG " }, mapping, 2);
    expect(lead?.email).toBe("dominique@compostnow.org");
  });

  it("rejects rows without a valid email or company", () => {
    const missing = normalizeRow({ ...SAMPLE_ROW, Email: "", "Company Name": "" }, mapping, 5);
    expect(missing.lead).toBeNull();
    expect(missing.issues.map((i) => i.field)).toEqual(["email", "company_name"]);
    expect(missing.issues[0].row).toBe(5);

    const invalid = normalizeRow({ ...SAMPLE_ROW, Email: "not-an-email" }, mapping, 6);
    expect(invalid.lead).toBeNull();
    expect(invalid.issues[0].message).toContain("not a valid email");
  });

  it("derives the company domain from a work email but not a free mail address", () => {
    const work = normalizeRow({ ...SAMPLE_ROW, Website: "", Email: "a@acme.io" }, mapping, 2);
    expect(work.lead?.company_domain).toBe("acme.io");
    const free = normalizeRow({ ...SAMPLE_ROW, Website: "", Email: "a@gmail.com" }, mapping, 2);
    expect(free.lead?.company_domain).toBeNull();
  });

  it("adds https to bare website domains and drops unusable URLs without blocking the row", () => {
    const bare = normalizeRow({ ...SAMPLE_ROW, Website: "www.acme.com/" }, mapping, 2);
    expect(bare.lead?.company_website).toBe("https://www.acme.com");
    expect(bare.lead?.company_domain).toBe("acme.com");
    const bad = normalizeRow({ ...SAMPLE_ROW, Website: "not a url" }, mapping, 2);
    expect(bad.issues).toEqual([]);
    expect(bad.lead?.company_website).toBeNull();
  });

  it("parses formatted numbers and ignores non-numbers", () => {
    const { lead } = normalizeRow(
      { ...SAMPLE_ROW, "# Employees": "1,250", "Total Funding": "$4,045,000", "Annual Revenue": "unknown" },
      mapping,
      2,
    );
    expect(lead?.employee_count).toBe(1250);
    expect(lead?.total_funding).toBe(4045000);
    expect(lead?.annual_revenue).toBeNull();
  });
});

describe("findInFileDuplicates", () => {
  it("flags later rows that repeat an earlier email", () => {
    const dups = findInFileDuplicates([
      { rowNumber: 2, email: "a@x.com" },
      { rowNumber: 3, email: "b@x.com" },
      { rowNumber: 4, email: "a@x.com" },
    ]);
    expect([...dups.entries()]).toEqual([[4, 2]]);
  });
});
