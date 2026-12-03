-- =============================================================================
-- Lead Research & Outreach Platform — initial schema
-- Covers all phases so later phases add behaviour, not structural rework.
--
-- Access model (enforced by row-level security, not by the UI):
--   * Super Admin  : sees and manages every organisation (profiles.is_super_admin)
--   * Org Admin    : sees and edits everything inside their organisation
--   * BA           : sees and edits only rows they own (owner_id = auth.uid())
-- Secrets (API keys, mailbox tokens) live in tables with RLS enabled and NO
-- client policies, so only the server (service role) can read them.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
create type public.member_role as enum ('org_admin', 'ba');

create type public.research_status as enum (
  'new', 'queued', 'researching', 'research_completed', 'failed'
);

-- Status of a lead inside one campaign (a lead can be in several campaigns).
create type public.campaign_lead_status as enum (
  'added', 'drafted', 'pending_approval', 'approved', 'scheduled', 'sending',
  'replied', 'bounced', 'unsubscribed', 'completed', 'failed', 'paused'
);

create type public.run_status as enum ('queued', 'running', 'completed', 'failed', 'paused', 'cancelled');
create type public.confidence_level as enum ('high', 'medium', 'low');
create type public.priority_level as enum ('high', 'medium', 'low');
create type public.import_status as enum ('processing', 'completed', 'failed');
create type public.campaign_status as enum ('draft', 'active', 'paused', 'completed', 'archived');
create type public.sequence_status as enum ('draft', 'active', 'paused', 'stopped', 'completed');
create type public.email_status as enum (
  'draft', 'approved', 'scheduled', 'sending', 'sent', 'failed', 'cancelled', 'skipped'
);
create type public.email_version_source as enum ('ai_generated', 'ai_revised', 'manual_edit');
create type public.mail_provider as enum ('microsoft', 'google');
create type public.mailbox_status as enum ('connected', 'expiring', 'expired', 'revoked', 'error');
create type public.send_event_type as enum (
  'sent', 'failed', 'bounced', 'replied', 'auto_reply', 'unsubscribed', 'deferred_limit', 'paused_disconnected'
);
create type public.suppression_reason as enum ('unsubscribed', 'bounced', 'erasure_request', 'manual');
create type public.usage_provider as enum ('anthropic', 'web_search', 'apollo');

-- ---------------------------------------------------------------------------
-- Shared trigger: keep updated_at current
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Profiles (one per auth user)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  avatar_url text,
  auth_provider text,                       -- 'azure' or 'google'; decides the sending route
  is_super_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_email_key on public.profiles (lower(email));
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, avatar_url, auth_provider)
  values (
    new.id,
    lower(new.email),
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'),
    new.raw_user_meta_data ->> 'avatar_url',
    new.raw_app_meta_data ->> 'provider'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Organisations and membership
-- ---------------------------------------------------------------------------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  website text,
  description text,
  services text[] not null default '{}',
  target_industries text[] not null default '{}',
  target_markets text[] not null default '{}',
  differentiators text,
  outreach_tone text,
  claude_model text not null default 'claude-sonnet-5-5',
  -- Research
  research_concurrency integer not null default 5 check (research_concurrency between 1 and 50),
  research_cost_cap_usd numeric(10, 4),       -- per lead; null until set after the pilot
  freshness_bands jsonb not null default '{"recent": 30, "relevant": 90, "older": 180}',
  scoring_weights jsonb not null default '{
    "signal_strength": 25, "relevance": 20, "recency": 15, "evidence_quality": 15,
    "growth": 10, "project_value": 10, "signal_count": 5
  }',
  -- Project value estimate = min_project_size_usd x multiplier for the company-size band
  min_project_size_usd numeric(12, 2) not null default 25000,
  value_reference_url text,                    -- e.g. the Clutch profile, for reference only
  value_multipliers jsonb not null default '[
    {"min_employees": 1, "max_employees": 50, "multiplier": 1.0},
    {"min_employees": 51, "max_employees": 200, "multiplier": 1.0},
    {"min_employees": 201, "max_employees": 1000, "multiplier": 1.0},
    {"min_employees": 1001, "max_employees": null, "multiplier": 1.0}
  ]',
  -- Sending
  default_daily_send_cap integer check (default_daily_send_cap > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger organizations_updated_at before update on public.organizations
  for each row execute function public.set_updated_at();

-- Server-only secrets. Values are AES-256-GCM ciphertext produced by the app.
create table public.org_secrets (
  org_id uuid primary key references public.organizations (id) on delete cascade,
  anthropic_api_key_enc text,
  apollo_api_key_enc text,
  ms_client_secret_expires_on date,            -- for the admin expiry reminder
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);

create table public.memberships (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.member_role not null default 'ba',
  timezone text not null default 'Asia/Kolkata',
  daily_send_cap integer check (daily_send_cap > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, user_id)
);
create index memberships_user_idx on public.memberships (user_id);
create trigger memberships_updated_at before update on public.memberships
  for each row execute function public.set_updated_at();

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  email text not null,
  role public.member_role not null default 'ba',
  invited_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  revoked_at timestamptz
);
create unique index invitations_pending_key on public.invitations (org_id, lower(email))
  where accepted_at is null and revoked_at is null;

-- ---------------------------------------------------------------------------
-- Access helpers (security definer so policies don't recurse into memberships)
-- ---------------------------------------------------------------------------
create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_super_admin from public.profiles where id = auth.uid()), false);
$$;

create or replace function public.is_org_member(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships where org_id = p_org and user_id = auth.uid());
$$;

create or replace function public.is_org_admin(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.memberships where org_id = p_org and user_id = auth.uid() and role = 'org_admin'
  );
$$;

-- BA owns the row, or the caller is that organisation's admin, or a super admin.
create or replace function public.can_access_owned(p_org uuid, p_owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_super_admin()
      or public.is_org_admin(p_org)
      or (p_owner = auth.uid() and public.is_org_member(p_org));
$$;

-- Turns pending invitations for the signed-in user's email into memberships.
-- Called from the auth callback after every sign-in. Returns memberships created.
create or replace function public.accept_pending_invitations()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  v_count integer := 0;
  inv record;
begin
  select lower(email) into v_email from public.profiles where id = auth.uid();
  if v_email is null then
    return 0;
  end if;

  for inv in
    select * from public.invitations
    where lower(email) = v_email and accepted_at is null and revoked_at is null
  loop
    insert into public.memberships (org_id, user_id, role)
    values (inv.org_id, auth.uid(), inv.role)
    on conflict (org_id, user_id) do nothing;
    update public.invitations set accepted_at = now() where id = inv.id;
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- Admin view of which secrets are set, without exposing them.
create or replace function public.get_org_secret_status(p_org uuid)
returns table (has_anthropic_key boolean, has_apollo_key boolean, ms_client_secret_expires_on date)
language sql stable security definer set search_path = public as $$
  select s.anthropic_api_key_enc is not null, s.apollo_api_key_enc is not null, s.ms_client_secret_expires_on
  from public.org_secrets s
  where s.org_id = p_org and (public.is_org_admin(p_org) or public.is_super_admin());
$$;

-- ---------------------------------------------------------------------------
-- Lead imports and leads
-- ---------------------------------------------------------------------------
create table public.lead_imports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  owner_id uuid not null references public.profiles (id),
  file_name text not null,
  file_size_bytes integer not null check (file_size_bytes <= 5 * 1024 * 1024),
  total_rows integer not null default 0,
  imported_count integer not null default 0,
  duplicate_count integer not null default 0,
  suppressed_count integer not null default 0,
  error_count integer not null default 0,
  column_mapping jsonb not null default '{}',
  -- [{ "row": 12, "field": "email", "message": "Invalid email", "status": "error"|"duplicate"|"suppressed" }]
  row_issues jsonb not null default '[]',
  status public.import_status not null default 'processing',
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index lead_imports_owner_idx on public.lead_imports (org_id, owner_id, created_at desc);

create table public.leads (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  owner_id uuid not null references public.profiles (id),
  import_id uuid references public.lead_imports (id) on delete set null,
  -- Mapped fields
  email text not null,
  email_normalized text generated always as (lower(btrim(email))) stored,
  first_name text,
  last_name text,
  title text,
  seniority text,
  company_name text not null,
  company_website text,
  company_domain text,
  company_linkedin_url text,
  person_linkedin_url text,
  industry text,
  employee_count integer,
  city text,
  state text,
  country text,
  corporate_phone text,
  company_phone text,
  annual_revenue numeric,
  total_funding numeric,
  service_opportunity text,
  notes text,
  -- Original row exactly as uploaded (never modified)
  raw jsonb not null default '{}',
  -- Research outputs (cached from research_runs / lead_scores)
  research_status public.research_status not null default 'new',
  opportunity_score integer check (opportunity_score between 0 and 100),
  priority public.priority_level,
  estimated_value_usd numeric(12, 2),
  last_researched_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Duplicates are checked per BA: two BAs may each hold the same prospect.
create unique index leads_owner_email_key on public.leads (org_id, owner_id, email_normalized);
create index leads_org_owner_idx on public.leads (org_id, owner_id, created_at desc);
create index leads_status_idx on public.leads (org_id, research_status);
create trigger leads_updated_at before update on public.leads
  for each row execute function public.set_updated_at();

-- Emails that must never be imported or contacted again (stored as SHA-256 hashes).
create table public.suppression_list (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  email_hash text not null,
  reason public.suppression_reason not null,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (org_id, email_hash)
);

create or replace function public.email_hash(p_email text)
returns text language sql immutable as $$
  select encode(sha256(convert_to(lower(btrim(p_email)), 'UTF8')), 'hex');
$$;

-- Prospect erasure request: removes the person from every BA's list in the
-- organisation and suppresses the address. Org Admin (or super admin) only.
create or replace function public.erase_prospect(p_org uuid, p_email text)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_deleted integer;
begin
  if not (public.is_org_admin(p_org) or public.is_super_admin()) then
    raise exception 'Only an organisation admin can erase prospect data';
  end if;

  delete from public.leads where org_id = p_org and email_normalized = lower(btrim(p_email));
  get diagnostics v_deleted = row_count;

  insert into public.suppression_list (org_id, email_hash, reason, created_by)
  values (p_org, public.email_hash(p_email), 'erasure_request', auth.uid())
  on conflict (org_id, email_hash) do update set reason = 'erasure_request';

  return v_deleted;
end;
$$;

-- ---------------------------------------------------------------------------
-- Campaigns
-- ---------------------------------------------------------------------------
create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  owner_id uuid not null references public.profiles (id),
  name text not null,
  description text,
  target_geography text,
  target_industry text,
  status public.campaign_status not null default 'draft',
  sequence_length integer not null default 5 check (sequence_length between 1 and 10),
  -- Business-day gap before each step after the first (default Day 1, 4, 8, 13, 20).
  step_gaps_business_days integer[] not null default '{3,4,5,7}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger campaigns_updated_at before update on public.campaigns
  for each row execute function public.set_updated_at();

create table public.campaign_members (
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (campaign_id, user_id)
);

create table public.campaign_leads (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  owner_id uuid not null references public.profiles (id),
  status public.campaign_lead_status not null default 'added',
  added_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campaign_id, lead_id)
);
create index campaign_leads_lead_idx on public.campaign_leads (lead_id);
create trigger campaign_leads_updated_at before update on public.campaign_leads
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Research
-- ---------------------------------------------------------------------------
create table public.research_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  owner_id uuid not null references public.profiles (id),
  status public.run_status not null default 'queued',
  attempt integer not null default 1,
  model text,
  -- "Why should we contact this prospect?" — what is happening, why it creates a need,
  -- which service fits, why now, best angle, supporting case study.
  summary jsonb,
  error text,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  web_searches integer not null default 0,
  apollo_credits integer not null default 0,
  cost_usd numeric(10, 4) not null default 0,
  queued_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
-- Prevents duplicate processing: at most one queued/running run per lead.
create unique index research_runs_one_active on public.research_runs (lead_id)
  where status in ('queued', 'running');
create index research_runs_org_idx on public.research_runs (org_id, status, queued_at desc);

create table public.signals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  owner_id uuid not null references public.profiles (id),
  research_run_id uuid not null references public.research_runs (id) on delete cascade,
  category text not null,                      -- hiring, financial, technology, product, expansion, or a new category
  title text not null,
  explanation text not null,
  evidence text not null,
  source_url text not null,
  source_published_at date,                    -- null => "date unverified — may be old news"
  discovered_at timestamptz not null default now(),
  confidence public.confidence_level not null,
  is_verified_fact boolean not null,           -- false => potential opportunity, not a confirmed fact
  relevance text,
  rejected_at timestamptz,
  rejected_by uuid references public.profiles (id),
  rejection_reason text
);
create index signals_lead_idx on public.signals (lead_id, discovered_at desc);

create table public.lead_scores (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  owner_id uuid not null references public.profiles (id),
  research_run_id uuid references public.research_runs (id) on delete set null,
  score integer not null check (score between 0 and 100),
  priority public.priority_level not null,
  breakdown jsonb not null,                    -- per-factor points, so the score is explainable
  reasons text[] not null default '{}',
  recommended_service text,
  estimated_value_usd numeric(12, 2),
  computed_at timestamptz not null default now()
);
create index lead_scores_lead_idx on public.lead_scores (lead_id, computed_at desc);

-- ---------------------------------------------------------------------------
-- Case studies
-- ---------------------------------------------------------------------------
create table public.case_studies (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  project_name text not null,
  client_industry text,
  client_description text,
  business_problem text not null,
  solution text not null,
  technologies text[] not null default '{}',
  outcomes text,
  measurable_results text,
  services text[] not null default '{}',
  url text,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger case_studies_updated_at before update on public.case_studies
  for each row execute function public.set_updated_at();

create table public.case_study_matches (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  owner_id uuid not null references public.profiles (id),
  case_study_id uuid not null references public.case_studies (id) on delete cascade,
  research_run_id uuid references public.research_runs (id) on delete set null,
  rank integer not null check (rank between 1 and 3),
  rationale text not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Email sequences
-- ---------------------------------------------------------------------------
create table public.sequences (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  owner_id uuid not null references public.profiles (id),
  campaign_lead_id uuid references public.campaign_leads (id) on delete set null,
  status public.sequence_status not null default 'draft',
  chosen_initial_variant text check (chosen_initial_variant in ('A', 'B')),
  stop_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger sequences_updated_at before update on public.sequences
  for each row execute function public.set_updated_at();

create table public.sequence_emails (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  sequence_id uuid not null references public.sequences (id) on delete cascade,
  owner_id uuid not null references public.profiles (id),
  step integer not null check (step between 1 and 10),
  variant text not null default 'A' check (variant in ('A', 'B')),
  purpose text not null,
  subject text not null,
  body text not null,
  status public.email_status not null default 'draft',
  scheduled_at timestamptz,
  sent_at timestamptz,
  approved_at timestamptz,
  approved_by uuid references public.profiles (id),
  last_edited_by uuid references public.profiles (id),
  last_edited_at timestamptz,
  provider_message_id text,
  provider_thread_id text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (sequence_id, step, variant),
  -- Only step 1 has two versions.
  constraint only_first_step_has_b check (variant = 'A' or step = 1),
  -- Nothing can be scheduled or sent without explicit approval.
  constraint approval_before_send check (
    status not in ('scheduled', 'sending', 'sent') or approved_at is not null
  )
);
create index sequence_emails_due_idx on public.sequence_emails (status, scheduled_at)
  where status = 'scheduled';
create trigger sequence_emails_updated_at before update on public.sequence_emails
  for each row execute function public.set_updated_at();

-- Every saved subject/body is kept as a version.
create table public.email_versions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  sequence_email_id uuid not null references public.sequence_emails (id) on delete cascade,
  owner_id uuid not null references public.profiles (id),
  version integer not null,
  subject text not null,
  body text not null,
  source public.email_version_source not null,
  feedback text,                               -- the instruction given to Claude for a revision
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (sequence_email_id, version)
);

-- ---------------------------------------------------------------------------
-- Mailboxes and sending
-- ---------------------------------------------------------------------------
create table public.mailboxes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider public.mail_provider not null,
  email text not null,                         -- must equal the BA's sign-in email
  status public.mailbox_status not null default 'connected',
  daily_limit integer not null,                -- provider limit (rolling 24h): M365 10,000; Workspace 2,000; Gmail 500
  consent_expires_at timestamptz,              -- Google "Testing" apps: 7 days after consent
  connected_at timestamptz not null default now(),
  last_error text,
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);
create trigger mailboxes_updated_at before update on public.mailboxes
  for each row execute function public.set_updated_at();

-- Server-only.
create table public.mailbox_tokens (
  mailbox_id uuid primary key references public.mailboxes (id) on delete cascade,
  refresh_token_enc text not null,
  access_token_enc text,
  access_token_expires_at timestamptz,
  updated_at timestamptz not null default now()
);

create table public.send_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  owner_id uuid not null references public.profiles (id),
  sequence_email_id uuid references public.sequence_emails (id) on delete set null,
  mailbox_id uuid references public.mailboxes (id) on delete set null,
  event public.send_event_type not null,
  detail jsonb not null default '{}',
  occurred_at timestamptz not null default now()
);
create index send_events_mailbox_idx on public.send_events (mailbox_id, event, occurred_at desc);

-- Emails sent from a mailbox in the last 24 hours (rolling window, as providers count).
create or replace function public.mailbox_sent_last_24h(p_mailbox uuid)
returns integer language sql stable as $$
  select count(*)::int from public.send_events
  where mailbox_id = p_mailbox and event = 'sent' and occurred_at > now() - interval '24 hours';
$$;

-- ---------------------------------------------------------------------------
-- Notifications, audit and usage
-- ---------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, read_at, created_at desc);

create table public.audit_log (
  id bigint generated always as identity primary key,
  org_id uuid,
  actor_id uuid,
  table_name text not null,
  row_id uuid,
  action text not null,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_org_idx on public.audit_log (org_id, created_at desc);

create table public.usage_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid references public.profiles (id),
  lead_id uuid references public.leads (id) on delete set null,
  research_run_id uuid references public.research_runs (id) on delete set null,
  provider public.usage_provider not null,
  operation text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  units numeric not null default 0,
  cost_usd numeric(10, 4) not null default 0,
  created_at timestamptz not null default now()
);
create index usage_log_org_idx on public.usage_log (org_id, created_at desc);

-- Generic audit trigger.
create or replace function public.audit_row()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  insert into public.audit_log (org_id, actor_id, table_name, row_id, action, old_data, new_data)
  values (
    nullif(v_row ->> 'org_id', '')::uuid,
    auth.uid(),
    tg_table_name,
    nullif(v_row ->> 'id', '')::uuid,
    lower(tg_op),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return null;
end;
$$;

create trigger audit_campaigns after insert or update or delete on public.campaigns
  for each row execute function public.audit_row();
create trigger audit_case_studies after insert or update or delete on public.case_studies
  for each row execute function public.audit_row();
create trigger audit_sequence_emails after insert or update or delete on public.sequence_emails
  for each row execute function public.audit_row();
create trigger audit_memberships after insert or update or delete on public.memberships
  for each row execute function public.audit_row();
create trigger audit_invitations after insert or update or delete on public.invitations
  for each row execute function public.audit_row();
create trigger audit_organizations after update on public.organizations
  for each row execute function public.audit_row();
create trigger audit_signals after update on public.signals
  for each row execute function public.audit_row();
-- Lead deletes are audited (erasure); lead inserts are covered by lead_imports.
create trigger audit_leads_delete after delete on public.leads
  for each row execute function public.audit_row();

-- Keep a version for every subject/body change, and notify the BA when an admin edits.
create or replace function public.on_sequence_email_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_next integer;
  v_source public.email_version_source;
begin
  if tg_op = 'INSERT' or new.subject is distinct from old.subject or new.body is distinct from old.body then
    select coalesce(max(version), 0) + 1 into v_next
    from public.email_versions where sequence_email_id = new.id;

    v_source := coalesce(
      nullif(current_setting('app.email_version_source', true), '')::public.email_version_source,
      case when tg_op = 'INSERT' then 'ai_generated'::public.email_version_source
           else 'manual_edit'::public.email_version_source end
    );

    insert into public.email_versions
      (org_id, sequence_email_id, owner_id, version, subject, body, source, feedback, created_by)
    values
      (new.org_id, new.id, new.owner_id, v_next, new.subject, new.body, v_source,
       nullif(current_setting('app.email_version_feedback', true), ''), auth.uid());

    if tg_op = 'UPDATE' and auth.uid() is not null and auth.uid() <> new.owner_id then
      insert into public.notifications (org_id, user_id, type, title, body, link)
      values (
        new.org_id, new.owner_id, 'email_edited_by_admin',
        'An admin edited one of your emails',
        'Step ' || new.step || ' (' || new.variant || '): ' || left(new.subject, 120),
        '/emails?sequence=' || new.sequence_id
      );
    end if;
  end if;
  return new;
end;
$$;

create trigger sequence_email_versions after insert or update on public.sequence_emails
  for each row execute function public.on_sequence_email_change();

-- =============================================================================
-- Row-level security
-- =============================================================================
alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.org_secrets enable row level security;
alter table public.memberships enable row level security;
alter table public.invitations enable row level security;
alter table public.lead_imports enable row level security;
alter table public.leads enable row level security;
alter table public.suppression_list enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_members enable row level security;
alter table public.campaign_leads enable row level security;
alter table public.research_runs enable row level security;
alter table public.signals enable row level security;
alter table public.lead_scores enable row level security;
alter table public.case_studies enable row level security;
alter table public.case_study_matches enable row level security;
alter table public.sequences enable row level security;
alter table public.sequence_emails enable row level security;
alter table public.email_versions enable row level security;
alter table public.mailboxes enable row level security;
alter table public.mailbox_tokens enable row level security;
alter table public.send_events enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_log enable row level security;
alter table public.usage_log enable row level security;

-- The anonymous role never reads application data.
revoke all on all tables in schema public from anon;

-- Profiles: yourself, people in your organisations, or everyone for super admins.
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid()
  or public.is_super_admin()
  or exists (
    select 1 from public.memberships me
    join public.memberships them on them.org_id = me.org_id
    where me.user_id = auth.uid() and them.user_id = profiles.id
  )
);
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
-- Users can only change their own display fields, never is_super_admin.
grant select on public.profiles to authenticated;
revoke update on public.profiles from authenticated;
grant update (full_name, avatar_url) on public.profiles to authenticated;

-- Organisations
grant select, insert, update on public.organizations to authenticated;

create policy organizations_select on public.organizations for select to authenticated
  using (public.is_org_member(id) or public.is_super_admin());
create policy organizations_update on public.organizations for update to authenticated
  using (public.is_org_admin(id) or public.is_super_admin())
  with check (public.is_org_admin(id) or public.is_super_admin());
create policy organizations_insert on public.organizations for insert to authenticated
  with check (public.is_super_admin());

-- org_secrets: no policies on purpose (server only).

-- Memberships
create policy memberships_select on public.memberships for select to authenticated
  using (public.is_org_member(org_id) or public.is_super_admin());
create policy memberships_admin_write on public.memberships for all to authenticated
  using (public.is_org_admin(org_id) or public.is_super_admin())
  with check (public.is_org_admin(org_id) or public.is_super_admin());
-- A BA may update their own timezone (column grant below limits what changes).
create policy memberships_self_update on public.memberships for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, delete on public.memberships to authenticated;
revoke update on public.memberships from authenticated;
grant update (timezone, daily_send_cap, role) on public.memberships to authenticated;
-- Role and send cap changes by non-admins are blocked by this trigger.
create or replace function public.guard_membership_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.role is distinct from old.role or new.daily_send_cap is distinct from old.daily_send_cap)
     and not (public.is_org_admin(old.org_id) or public.is_super_admin()) then
    raise exception 'Only an organisation admin can change roles or send caps';
  end if;
  return new;
end;
$$;
create trigger memberships_guard before update on public.memberships
  for each row execute function public.guard_membership_update();

-- Invitations
grant select, insert, delete on public.invitations to authenticated;
create policy invitations_admin on public.invitations for all to authenticated
  using (public.is_org_admin(org_id) or public.is_super_admin())
  with check (public.is_org_admin(org_id) or public.is_super_admin());

-- Owner-scoped tables: BA sees own rows, Org Admin sees the organisation, super admin sees all.
grant select, insert, update on public.lead_imports to authenticated;
grant select, insert, update, delete on public.leads to authenticated;
grant select, insert, update on public.research_runs to authenticated;
grant select, insert, update, delete on public.signals to authenticated;
grant select, insert, update on public.lead_scores to authenticated;
grant select, insert, delete on public.case_study_matches to authenticated;
grant select, insert, update on public.sequences to authenticated;
grant select, insert, update on public.sequence_emails to authenticated;
grant select on public.email_versions to authenticated;
grant select, insert on public.send_events to authenticated;
grant select, insert, update on public.campaigns to authenticated;
grant select, insert, delete on public.campaign_members to authenticated;
grant select, insert, update on public.campaign_leads to authenticated;
grant select, insert, update, delete on public.case_studies to authenticated;
grant select, insert, delete on public.suppression_list to authenticated;
grant select on public.mailboxes to authenticated;
grant select, update on public.notifications to authenticated;
grant select on public.audit_log to authenticated;
grant select, insert on public.usage_log to authenticated;
create policy lead_imports_rw on public.lead_imports for all to authenticated
  using (public.can_access_owned(org_id, owner_id))
  with check (public.can_access_owned(org_id, owner_id));

create policy leads_rw on public.leads for all to authenticated
  using (public.can_access_owned(org_id, owner_id))
  with check (public.can_access_owned(org_id, owner_id));

create policy research_runs_rw on public.research_runs for all to authenticated
  using (public.can_access_owned(org_id, owner_id))
  with check (public.can_access_owned(org_id, owner_id));

create policy signals_rw on public.signals for all to authenticated
  using (public.can_access_owned(org_id, owner_id))
  with check (public.can_access_owned(org_id, owner_id));

create policy lead_scores_select on public.lead_scores for select to authenticated
  using (public.can_access_owned(org_id, owner_id));

create policy case_study_matches_select on public.case_study_matches for select to authenticated
  using (public.can_access_owned(org_id, owner_id));

create policy sequences_rw on public.sequences for all to authenticated
  using (public.can_access_owned(org_id, owner_id))
  with check (public.can_access_owned(org_id, owner_id));

create policy sequence_emails_rw on public.sequence_emails for all to authenticated
  using (public.can_access_owned(org_id, owner_id))
  with check (public.can_access_owned(org_id, owner_id));

create policy email_versions_select on public.email_versions for select to authenticated
  using (public.can_access_owned(org_id, owner_id));

create policy send_events_select on public.send_events for select to authenticated
  using (public.can_access_owned(org_id, owner_id));

-- Campaigns: owner, assigned BAs, org admins, super admins.
create policy campaigns_select on public.campaigns for select to authenticated using (
  public.can_access_owned(org_id, owner_id)
  or exists (select 1 from public.campaign_members cm where cm.campaign_id = campaigns.id and cm.user_id = auth.uid())
);
create policy campaigns_write on public.campaigns for all to authenticated
  using (public.can_access_owned(org_id, owner_id))
  with check (public.can_access_owned(org_id, owner_id));

create policy campaign_members_select on public.campaign_members for select to authenticated using (
  user_id = auth.uid()
  or exists (select 1 from public.campaigns c where c.id = campaign_id and public.can_access_owned(c.org_id, c.owner_id))
);
create policy campaign_members_write on public.campaign_members for all to authenticated using (
  exists (select 1 from public.campaigns c where c.id = campaign_id and public.can_access_owned(c.org_id, c.owner_id))
) with check (
  exists (select 1 from public.campaigns c where c.id = campaign_id and public.can_access_owned(c.org_id, c.owner_id))
);

create policy campaign_leads_rw on public.campaign_leads for all to authenticated
  using (public.can_access_owned(org_id, owner_id))
  with check (public.can_access_owned(org_id, owner_id));

-- Case studies: everyone in the organisation reads; admins write.
create policy case_studies_select on public.case_studies for select to authenticated
  using (public.is_org_member(org_id) or public.is_super_admin());
create policy case_studies_admin_write on public.case_studies for all to authenticated
  using (public.is_org_admin(org_id) or public.is_super_admin())
  with check (public.is_org_admin(org_id) or public.is_super_admin());

-- Suppression list: members read and add (unsubscribe/bounce); admins remove.
create policy suppression_select on public.suppression_list for select to authenticated
  using (public.is_org_member(org_id) or public.is_super_admin());
create policy suppression_insert on public.suppression_list for insert to authenticated
  with check (public.is_org_member(org_id) or public.is_super_admin());
create policy suppression_delete on public.suppression_list for delete to authenticated
  using (public.is_org_admin(org_id) or public.is_super_admin());

-- Mailboxes: owner and admins can see status; only the server writes.
create policy mailboxes_select on public.mailboxes for select to authenticated
  using (user_id = auth.uid() or public.is_org_admin(org_id) or public.is_super_admin());
-- mailbox_tokens: no policies on purpose (server only).

-- Notifications: own only.
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Audit log: org admins and super admins.
create policy audit_log_select on public.audit_log for select to authenticated
  using (public.is_super_admin() or (org_id is not null and public.is_org_admin(org_id)));

-- Usage: own rows, or the organisation for admins.
create policy usage_log_select on public.usage_log for select to authenticated
  using (user_id = auth.uid() or public.is_org_admin(org_id) or public.is_super_admin());
