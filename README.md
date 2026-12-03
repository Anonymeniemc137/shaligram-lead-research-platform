# Lead Research & Outreach Platform

Internal web app for BAs to import prospects, research them with Claude, score them, match case studies, draft five-email sequences, approve each email, and send from their own Microsoft 365 mailbox.

**Status:** Phase 1 (foundation) is built. See [docs/architecture.md](docs/architecture.md) for the full design, decision log and what comes next.

## What works now

| Area | Included |
|---|---|
| Sign-in | Microsoft 365 and Google via Supabase Auth. Invitation-only: a user becomes a member the first time they sign in with an invited email. |
| Roles | BA (own leads only), Org admin (whole organisation), Super admin (all organisations). Enforced by row-level security in the database. |
| Lead import | CSV/XLSX up to 5 MB, auto-mapping of Apollo export columns, preview, required-field checks, duplicates skipped per BA, suppression list checked, original row kept unchanged. |
| Leads | List with search and filters (status, country, industry, BA for admins), prospect page with tabs for later phases. |
| Import history | Counts per upload and a row-by-row list of what was skipped and why. |
| Admin | Team invitations and roles; organisation profile, research and value-estimate settings; encrypted Anthropic/Apollo keys; Entra secret expiry warning; activity log. |
| Database | Full schema for every phase, including research, signals, scoring, case studies, sequences, approvals, versions, mailboxes, send counter, notifications and audit. |

## Set up (about 30 minutes)

### 1. Supabase

1. Create a project at supabase.com (the free tier is fine for testing).
2. **SQL Editor** → run `supabase/migrations/20261202000001_init.sql`.
3. Edit the email in `supabase/seed.sql` to the first admin's Microsoft 365 address, then run it.
4. **Authentication → URL Configuration**
   - Site URL: your Vercel URL, for example `https://lead-research.vercel.app`
   - Redirect URLs: `https://lead-research.vercel.app/auth/callback` and `http://localhost:3000/auth/callback`
5. **Authentication → Sign In / Providers → Azure (Microsoft)**: enable it and paste the Entra **Application (client) ID** and **client secret value**. Set **Azure Tenant URL** to `https://login.microsoftonline.com/<Directory (tenant) ID>` so only Shaligram accounts can sign in.
6. **Google** (optional, for Gmail testing): enable it and paste the Google OAuth client ID and secret.

### 2. Microsoft Entra

In the app registration, the **Web redirect URI** for sign-in must be the Supabase callback shown on the Azure provider page:
`https://<project-ref>.supabase.co/auth/v1/callback`

The `Mail.Send` and `Mail.Read` permissions are used later, when BAs connect their mailbox for sending.

### 3. Environment variables

Copy `.env.example` to `.env.local` and fill it in. Add the same four values in Vercel → Project → Settings → Environment Variables.

```bash
openssl rand -base64 32   # value for APP_ENCRYPTION_KEY
```

### 4. Run locally

```bash
npm install
npm run dev        # http://localhost:3000
npm test           # unit tests for the import logic
```

### 5. Deploy to Vercel

Import the repository in Vercel (framework preset: Next.js), add the environment variables and deploy. Then update the Supabase Site URL and redirect URLs if the domain changed.

## Testing the access rules

`supabase/tests/access-rules.mjs` applies the migration to an in-memory Postgres (PGlite) and checks 31 access and integrity rules. Examples: a BA can't see another BA's leads, secrets can't be read from the browser, an email can't be scheduled without approval, and erasure removes a prospect from every BA.

```bash
npm run test:db
```

## Notes for the build team

- **Next.js 16**: middleware is `src/proxy.ts`; `params`, `searchParams` and `cookies()` are async. Cache Components is on, so every signed-in page renders inside the `<Suspense>` boundary in `src/app/(app)/layout.tsx`.
- **Never use the service-role client** (`src/lib/supabase/admin.ts`) for user-facing reads. It bypasses row-level security. It exists only for secrets and background jobs.
- **Secrets** are AES-256-GCM encrypted in the app (`src/lib/crypto.ts`) before they reach the database, and the tables that hold them have no client access rules.
- **Imports** are parsed in the browser and sent to the server in batches of 250 rows. The server re-validates every row. This also stays clear of the request size limit for Vercel functions.
- **Secondary email** columns are never mapped or used for sending. They stay only in the lead's original row data.
