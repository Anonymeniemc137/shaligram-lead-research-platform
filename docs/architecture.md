# Architecture and implementation plan

Written for developers who were not in the discovery conversations. Decisions marked **D#** were confirmed with the product owner (Ravi) on 2 Dec 2026.

## 1. What the product does

BAs import prospect lists (usually Apollo exports). For each prospect, Claude researches buying signals with sources, the app scores the opportunity, matches 2–3 case studies from the organisation's library, and drafts a five-email sequence. The first email comes in two versions. The BA edits and approves each email, then the app sends it from the BA's own mailbox and stops the sequence on a reply, bounce or unsubscribe.

## 2. Stack

| Layer | Choice | Why |
|---|---|---|
| Web app | Next.js 16 (App Router, TypeScript), Tailwind 4 | Server components and server actions keep secrets off the client |
| Hosting | Vercel (Hobby for testing, Pro before real use, D21) | Hobby is for non-commercial use only |
| Database and auth | Supabase Postgres + Supabase Auth | Row-level security enforces org/BA isolation inside the database |
| Background jobs | Inngest (Phase 2) | Research and sending must survive closed browsers and Vercel time limits |
| AI | Anthropic Claude API with the web search tool, using the organisation's key | Research with citations; writing |
| Hiring signals | Apollo Organization Job Postings API (1 credit per page) | D6 |
| Sending | Microsoft Graph (main route) and Gmail API (testing), from the BA's own mailbox | D13, D29, D30 |

## 3. Access model

| Role | Sees | Can change |
|---|---|---|
| BA | Own leads, imports, research, sequences, notifications | Own rows; approves own emails (D11) |
| Org admin | Everything in the organisation | Everything in the organisation, including BAs' emails (the BA is notified, D26) |
| Super admin | Every organisation | Everything |

Enforced by `can_access_owned(org_id, owner_id)` in row-level security policies. Secrets (`org_secrets`, `mailbox_tokens`) have RLS enabled and **no** policies, so only the server's service role can read them. Users can't raise their own role or super-admin flag (column privileges plus a trigger).

## 4. Data model (all phases)

```
organizations ─┬─ memberships ── profiles (1:1 auth.users)
               ├─ invitations
               ├─ org_secrets            (server only)
               ├─ lead_imports ── leads ─┬─ research_runs ─┬─ signals
               │                         │                 └─ lead_scores
               │                         ├─ case_study_matches ── case_studies
               │                         ├─ campaign_leads ── campaigns ── campaign_members
               │                         └─ sequences ── sequence_emails ── email_versions
               ├─ mailboxes ── mailbox_tokens (server only), send_events
               ├─ suppression_list (SHA-256 of email)
               ├─ notifications, audit_log, usage_log
```

Key rules built into the schema:

- **Per-BA duplicates** (D22): unique `(org_id, owner_id, email_normalized)`.
- **Original row preserved**: `leads.raw` stores the uploaded row unchanged. Research output lives in separate tables.
- **Status per campaign** (A4): `campaign_leads.status`, so one lead can sit in several campaigns (D5, D23).
- **No duplicate research**: a partial unique index allows only one queued or running run per lead.
- **No send without approval**: a check constraint blocks `scheduled`, `sending` or `sent` unless `approved_at` is set.
- **Only step 1 has a version B**: check constraint.
- **Version history**: a trigger writes `email_versions` on every subject or body change, and notifies the BA when someone else edits.
- **Rolling 24-hour send counter**: `mailbox_sent_last_24h()`, the same window the providers use (D33).
- **Erasure** (D16): `erase_prospect()` deletes the person from every BA's list and suppresses the hashed address. Admin only, and audited.

## 5. Phases

| Phase | Scope | Status |
|---|---|---|
| MVP 1 · Foundation | Auth, roles, organisation settings, encrypted keys, lead import, leads, import history, dashboard, activity log, full schema | **Built** |
| MVP 2 · Research | Inngest jobs, Claude research with web search, Apollo job postings, signals with evidence and freshness, formula score, rejecting signals and re-scoring, cost caps, usage log | Next |
| MVP 3 · Case studies and emails | Case study library, matching, 2 + 4 email generation, editor, regenerate or revise from feedback, per-email approval, CSV export of approved sequences | |
| Partial production · Sending | Mailbox connection (Graph, Gmail), scheduler, threaded follow-ups, reply and bounce detection, stop rules, unsubscribe, suppression, daily limit counter, Google 3/2/1-day reminders, campaigns | |
| Full build | Analytics, BA performance, super-admin organisation onboarding, other providers, Google verification (only if sold externally) | |

## 6. Research pipeline (Phase 2 design)

1. BA selects leads → **Start research** inserts `research_runs` (status `queued`) and sends one Inngest event per run.
2. An Inngest function runs per lead, limited by `organizations.research_concurrency` (D7). Steps:
   1. Load the lead and organisation profile. Decrypt the Anthropic and Apollo keys on the server.
   2. Fetch Apollo job postings (if the Apollo key is set). Log credits.
   3. Call Claude with the web search and web fetch tools. The prompt asks for signals as structured JSON, each with category, title, explanation, evidence, `source_url`, `source_published_at` (or null), confidence and `is_verified_fact`. The prompt states the rules: no fabrication, assumptions labelled, no ERP or technology claim without evidence.
   4. **Validate**: drop any signal whose `source_url` wasn't actually returned by a search or fetch in that run. This is the main protection against made-up sources.
   5. **Score with a fixed formula** (A2) using `organizations.scoring_weights`: signal strength, relevance, recency (freshness bands), evidence quality, growth, project value and signal count. Store the per-factor breakdown so the score can be explained.
   6. Estimated value = `min_project_size_usd` × company-size multiplier (D28, D35).
   7. Write `signals`, `lead_scores` and the "why contact" summary, then update the cached fields on `leads`. Log tokens, searches and cost to `usage_log`, and stop when `research_cost_cap_usd` is reached.
3. Undated signals show "Fact verified · date unverified — may be old news" (D9).
4. Rejecting a signal sets `rejected_at` and re-runs the formula. No new Claude call is needed.

## 7. Sending design (partial production)

- **Mailbox = the sign-in email** (D30). Microsoft 365: delegated `Mail.Send` and `Mail.Read` through an Entra app registered for the Shaligram directory only. Refresh tokens last 90 days and renew on use. Google: External app in Testing mode under a personal Gmail project, so access expires every 7 days (D31), with in-app reminders at 3, 2 and 1 days (D32).
- Tokens are encrypted in `mailbox_tokens`. If access expires, that BA's scheduled emails change to **paused**, not failed, and resume after reconnecting.
- **Scheduler**: an Inngest cron picks due `sequence_emails` (status `scheduled`). It checks the suppression list, the stop state and the mailbox's rolling 24-hour count against `daily_limit` (or a lower per-BA cap). At the limit, the email **waits for the next slot** (D33) and a `deferred_limit` event is logged.
- **Follow-ups** go as replies in the same thread (`provider_thread_id`).
- **Stop rules**: a reply, bounce or unsubscribe stops the rest of the sequence. Auto-replies (out-of-office) don't (D14).
- Default dates are weekdays in the BA's time zone (Day 1, 4, 8, 13, 20), and the BA can change any of them with a date-and-time picker. No holiday calendar (D36).

## 8. Decision log (summary)

| # | Decision |
|---|---|
| D1–D2 | One organisation at launch; every row is tied to an organisation; Shaligram owns the code |
| D3 | CSV/XLSX up to 5 MB, Apollo export format |
| D5, D23 | A lead can be in several campaigns and several active sequences |
| D6 | Research sources: web search, company website, LinkedIn content found through search results, Apollo job postings |
| D7 | Concurrency is a setting |
| D8 | Formula score over Claude-extracted signals; BA can reject signals |
| D9 | Undated signal label |
| D10, D25 | 2 versions of the first email + 4 follow-ups; length configurable (5 default, up to 10) |
| D11 | BA approves each email; edits after approval keep the approval |
| D12 | BA sees own data; Org admin sees the organisation; Super admin sees everything |
| D13, D29–D31 | Send from the sign-up mailbox: Microsoft 365 is the main route, Gmail for testing |
| D14 | Replies not shown in the app; auto-replies don't stop a sequence |
| D16 | Data kept with no end date; erasure on request |
| D17 | No country send rules; GDPR treated as out of scope (logged as a risk) |
| D22 | Duplicates checked per BA |
| D26, D37 | Notifications in the app only; BA notified of admin edits |
| D28, D35 | Value estimate = minimum project size × size multiplier |
| D33 | Daily limit counter; emails wait for the next slot at the limit |
| D34 | Secondary email never used |

## 9. Known risks

- **LinkedIn**: only content that appears in search results is used. Direct scraping breaks LinkedIn's terms.
- **Google**: weekly re-consent while in Testing mode. Selling the app externally needs Google verification and an annual security assessment.
- **Vercel Hobby** is for non-commercial use only. Move to Pro before real outreach.
- **Compliance**: sending everywhere with GDPR out of scope is the client's decision. The unsubscribe link, suppression list and erasure stay in scope.
