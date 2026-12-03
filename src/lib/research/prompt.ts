import "server-only";

/**
 * Builds the research prompt sent to Claude. The prompt asks Claude to:
 * 1. Research the prospect using web search
 * 2. Find buying signals with sources
 * 3. Return structured JSON
 *
 * The instructions are strict about source validation and no fabrication.
 */
export function buildResearchPrompt(lead: {
  first_name: string | null;
  last_name: string | null;
  email: string;
  title: string | null;
  company_name: string;
  company_website: string | null;
  company_linkedin_url: string | null;
  person_linkedin_url: string | null;
  industry: string | null;
  employee_count: number | null;
  country: string | null;
}, org: {
  name: string;
  description: string | null;
  services: string[];
  target_industries: string[];
  differentiators: string | null;
}) {
  const personName = [lead.first_name, lead.last_name].filter(Boolean).join(" ") || "Unknown";
  const companyInfo = [
    lead.company_name,
    lead.industry ? `Industry: ${lead.industry}` : null,
    lead.employee_count ? `~${lead.employee_count} employees` : null,
    lead.country ? `HQ: ${lead.country}` : null,
    lead.company_website ? `Website: ${lead.company_website}` : null,
    lead.company_linkedin_url ? `LinkedIn: ${lead.company_linkedin_url}` : null,
  ].filter(Boolean).join("\n");

  const sellerInfo = [
    `Company: ${org.name}`,
    org.description ? `About: ${org.description}` : null,
    org.services.length ? `Services: ${org.services.join(", ")}` : null,
    org.target_industries.length ? `Target industries: ${org.target_industries.join(", ")}` : null,
    org.differentiators ? `Differentiators: ${org.differentiators}` : null,
  ].filter(Boolean).join("\n");

  return `You are a B2B sales research analyst. Your job is to find buying signals for a prospect company that indicate they might need our services.

## Prospect
Name: ${personName}
Title: ${lead.title ?? "Unknown"}
Email: ${lead.email}
${lead.person_linkedin_url ? `LinkedIn: ${lead.person_linkedin_url}` : ""}

## Prospect Company
${companyInfo}

## Our Company (the seller)
${sellerInfo}

## Instructions

1. **Search thoroughly**: Use web search to research the prospect company. Search for:
   - Recent news, press releases, funding announcements
   - Job postings and hiring patterns (indicates growth areas and technology needs)
   - Technology stack and recent technology changes
   - Leadership changes or new executives
   - Product launches, partnerships, expansions
   - Financial performance or funding rounds
   - Any content from or about the prospect on LinkedIn (via web search, not direct scraping)

2. **Extract buying signals**: For each piece of evidence you find, create a signal with:
   - A specific category (hiring, financial, technology, product, expansion, partnership, leadership, funding, or other)
   - A clear title summarising the signal
   - An explanation of what this means for a potential sales opportunity
   - Direct evidence (quote or paraphrase from the source)
   - The exact source URL where you found this
   - The publication date if available (ISO format YYYY-MM-DD), or null if not found
   - Confidence level: high (confirmed fact with strong source), medium (likely true, decent source), low (possible, weak source)
   - Whether this is a verified fact or a potential opportunity / inference
   - Why this is relevant to our services

3. **Write a summary** answering:
   - Why should we contact this prospect?
   - What is happening at their company?
   - Why does it create a need for our services?
   - Which of our services fits best?
   - Why is now a good time?
   - What's the best angle for outreach?

## Critical rules
- **Never fabricate sources.** Every source_url must be a URL you actually visited during your research. If you cannot find information, say so — do not make up URLs or evidence.
- **Never claim something without evidence.** If you infer something, mark is_verified_fact as false and explain it's an inference.
- **No technology or ERP claims without evidence.** Don't assume a company uses certain technology just because of their industry.
- **Be specific.** "Company is growing" is not useful. "Company posted 12 engineering roles in the last month, up from 3 the prior month" is.
- **Date every signal.** If the source has a publication date, include it. If not, set source_published_at to null.

## Output format

Return ONLY valid JSON matching this structure (no markdown, no code fences, no explanation outside the JSON):

{
  "summary": {
    "why_contact": "...",
    "what_is_happening": "...",
    "why_it_creates_need": "...",
    "which_service_fits": "...",
    "why_now": "...",
    "best_angle": "..."
  },
  "signals": [
    {
      "category": "hiring|financial|technology|product|expansion|partnership|leadership|funding|other",
      "title": "...",
      "explanation": "...",
      "evidence": "...",
      "source_url": "...",
      "source_published_at": "YYYY-MM-DD" or null,
      "confidence": "high|medium|low",
      "is_verified_fact": true|false,
      "relevance": "..."
    }
  ]
}`;
}
