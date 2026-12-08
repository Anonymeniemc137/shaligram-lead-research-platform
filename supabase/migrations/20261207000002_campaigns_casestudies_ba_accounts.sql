-- Migration: Campaign assignment on leads, case study categories,
-- per-BA Apollo email accounts, campaign_id on leads.

-- =============================================================
-- 1. Add campaign_id to leads for direct campaign assignment
-- =============================================================
alter table public.leads
  add column if not exists campaign_id uuid references public.campaigns (id) on delete set null;

create index if not exists leads_campaign_idx on public.leads (campaign_id) where campaign_id is not null;

-- Also add campaign_id to lead_imports for upload-to-campaign
alter table public.lead_imports
  add column if not exists campaign_id uuid references public.campaigns (id) on delete set null;

-- =============================================================
-- 2. Add category to campaigns and case_studies for matching
-- =============================================================
alter table public.campaigns
  add column if not exists category text;

alter table public.case_studies
  add column if not exists category text;

-- =============================================================
-- 3. Per-BA Apollo email account IDs (stored on memberships)
-- =============================================================
alter table public.memberships
  add column if not exists apollo_email_account_id text;

-- =============================================================
-- 4. Rename case_studies columns that code expects
--    (already done in a prior migration, but add if not exists for safety)
-- =============================================================
do $$
begin
  -- These may already exist from prior column renames
  if exists (select 1 from information_schema.columns where table_name = 'case_studies' and column_name = 'solution' and table_schema = 'public') then
    if not exists (select 1 from information_schema.columns where table_name = 'case_studies' and column_name = 'solution_delivered' and table_schema = 'public') then
      alter table public.case_studies rename column solution to solution_delivered;
    end if;
  end if;
  if exists (select 1 from information_schema.columns where table_name = 'case_studies' and column_name = 'technologies' and table_schema = 'public') then
    if not exists (select 1 from information_schema.columns where table_name = 'case_studies' and column_name = 'technologies_used' and table_schema = 'public') then
      alter table public.case_studies rename column technologies to technologies_used;
    end if;
  end if;
  if exists (select 1 from information_schema.columns where table_name = 'case_studies' and column_name = 'outcomes' and table_schema = 'public') then
    if not exists (select 1 from information_schema.columns where table_name = 'case_studies' and column_name = 'project_outcomes' and table_schema = 'public') then
      alter table public.case_studies rename column outcomes to project_outcomes;
    end if;
  end if;
  if exists (select 1 from information_schema.columns where table_name = 'case_studies' and column_name = 'services' and table_schema = 'public') then
    if not exists (select 1 from information_schema.columns where table_name = 'case_studies' and column_name = 'relevant_services' and table_schema = 'public') then
      alter table public.case_studies rename column services to relevant_services;
    end if;
  end if;
  if exists (select 1 from information_schema.columns where table_name = 'case_studies' and column_name = 'url' and table_schema = 'public') then
    if not exists (select 1 from information_schema.columns where table_name = 'case_studies' and column_name = 'case_study_url' and table_schema = 'public') then
      alter table public.case_studies rename column url to case_study_url;
    end if;
  end if;
end $$;

-- =============================================================
-- 5. Ensure service_role has access to all tables
-- =============================================================
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
