-- Migration: Fix missing grants, add new statuses, priority management,
-- campaign time limits, and conversion tracking features.

-- =============================================================
-- 1. FIX: Grant ALL on key tables to service_role
--    Supabase service_role needs explicit GRANTs on this project.
--    Without these, the research engine (which uses service_role to
--    bypass RLS) cannot insert signals, scores, or update runs.
-- =============================================================
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- Also add DELETE for authenticated role on research_runs
grant delete on public.research_runs to authenticated;

-- =============================================================
-- 2. NEW LEAD STATUSES for interest tracking
-- =============================================================
-- Add to existing lead_status enum (if not already present)
do $$
begin
  -- These may already exist from prior migrations; ignore if so
  begin alter type public.lead_status add value if not exists 'interested'; exception when others then null; end;
  begin alter type public.lead_status add value if not exists 'not_interested'; exception when others then null; end;
  begin alter type public.lead_status add value if not exists 'do_not_contact'; exception when others then null; end;
  begin alter type public.lead_status add value if not exists 'meeting_booked'; exception when others then null; end;
  begin alter type public.lead_status add value if not exists 'converted'; exception when others then null; end;
end $$;

-- =============================================================
-- 3. PRIORITY MANAGEMENT on leads
-- =============================================================
alter table public.leads
  add column if not exists manual_priority text check (manual_priority in ('low','medium','high','urgent')),
  add column if not exists priority_locked boolean not null default false,
  add column if not exists priority_reason text,
  add column if not exists email_open_count integer not null default 0;

-- =============================================================
-- 4. CAMPAIGN TIME LIMITS (start/end dates)
-- =============================================================
alter table public.campaigns
  add column if not exists starts_at timestamptz,
  add column if not exists ends_at timestamptz;

-- =============================================================
-- 5. CONVERSION TRACKING
-- =============================================================
-- Extend engagement_event_type enum with more granular types
do $$
begin
  begin alter type public.engagement_event_type add value if not exists 'call_scheduled'; exception when others then null; end;
  begin alter type public.engagement_event_type add value if not exists 'meeting_held'; exception when others then null; end;
  begin alter type public.engagement_event_type add value if not exists 'proposal_sent'; exception when others then null; end;
  begin alter type public.engagement_event_type add value if not exists 'converted'; exception when others then null; end;
end $$;

-- Conversion events table for detailed tracking
create table if not exists public.conversion_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  campaign_id uuid references public.campaigns (id) on delete set null,
  event_type text not null check (event_type in (
    'reply_received', 'meeting_booked', 'call_scheduled',
    'proposal_sent', 'client_converted', 'follow_up_later'
  )),
  notes text,
  event_date timestamptz not null default now(),
  recorded_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.conversion_events enable row level security;

create policy conversion_events_rw on public.conversion_events
  for all to authenticated
  using (org_id in (select org_id from public.memberships where user_id = auth.uid()))
  with check (org_id in (select org_id from public.memberships where user_id = auth.uid()));

grant select, insert, update, delete on public.conversion_events to authenticated;

-- Index for fast lookups
create index if not exists conversion_events_lead_idx on public.conversion_events (lead_id, event_date desc);
create index if not exists conversion_events_campaign_idx on public.conversion_events (campaign_id, event_date desc);
create index if not exists conversion_events_org_idx on public.conversion_events (org_id, event_type, event_date desc);

-- =============================================================
-- 6. Update get_org_secret_status to include apollo_email_account_id
--    Must DROP first because the return type is changing (added a column).
-- =============================================================
drop function if exists public.get_org_secret_status(uuid);
create or replace function public.get_org_secret_status(p_org uuid)
returns table (
  has_anthropic_key boolean,
  has_apollo_key boolean,
  ms_client_secret_expires_on date,
  apollo_email_account_id text
)
language sql stable security definer set search_path = public as $$
  select
    s.anthropic_api_key_enc is not null,
    s.apollo_api_key_enc is not null,
    s.ms_client_secret_expires_on,
    s.apollo_email_account_id
  from public.org_secrets s
  where s.org_id = p_org and (public.is_org_admin(p_org) or public.is_super_admin());
$$;

-- =============================================================
-- 7. SIGNAL TRACKING: flag columns for job postings and high-growth
-- =============================================================
alter table public.leads
  add column if not exists has_job_postings boolean not null default false,
  add column if not exists is_high_growth boolean not null default false,
  add column if not exists growth_signals jsonb;
