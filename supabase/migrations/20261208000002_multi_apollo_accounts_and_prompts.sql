-- Multiple Apollo email accounts per BA + per-campaign email prompts

-- 1. BA Apollo accounts — each BA can have up to 10 sending accounts
create table if not exists public.ba_apollo_accounts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  apollo_email_account_id text not null,
  sending_name text not null default '',      -- display name for the sender
  sender_email text not null default '',      -- the email address in Apollo
  emails_sent_today integer not null default 0,
  daily_limit integer not null default 50,
  is_active boolean not null default true,
  last_reset_at date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, user_id, apollo_email_account_id)
);

create trigger ba_apollo_accounts_updated_at before update on public.ba_apollo_accounts
  for each row execute function public.set_updated_at();

alter table public.ba_apollo_accounts enable row level security;
grant all on public.ba_apollo_accounts to authenticated;
grant all on public.ba_apollo_accounts to service_role;

create policy ba_apollo_accounts_rw on public.ba_apollo_accounts for all to authenticated
  using (user_id = auth.uid() or public.is_org_admin(org_id) or public.is_super_admin())
  with check (user_id = auth.uid() or public.is_org_admin(org_id) or public.is_super_admin());

-- Track which Apollo account sent the first email of a sequence
-- so follow-ups use the same account
alter table public.sequences
  add column if not exists apollo_sender_account_id text;

-- 2. Per-campaign email prompts
create table if not exists public.campaign_email_prompts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  campaign_id uuid references public.campaigns (id) on delete cascade,  -- NULL = master/default prompt
  prompt_name text not null default 'default',
  prompt_text text not null,
  created_by uuid not null references public.profiles (id),
  updated_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, campaign_id, prompt_name)
);

create trigger campaign_email_prompts_updated_at before update on public.campaign_email_prompts
  for each row execute function public.set_updated_at();

alter table public.campaign_email_prompts enable row level security;
grant all on public.campaign_email_prompts to authenticated;
grant all on public.campaign_email_prompts to service_role;

-- BAs can read all prompts in their org, but only edit their own campaign's prompts
-- Admins can read and edit all
create policy campaign_email_prompts_select on public.campaign_email_prompts for select to authenticated
  using (public.is_org_member(org_id) or public.is_super_admin());

create policy campaign_email_prompts_write on public.campaign_email_prompts for all to authenticated
  using (
    public.is_org_admin(org_id)
    or public.is_super_admin()
    or (
      campaign_id is not null
      and exists (
        select 1 from public.campaigns c
        where c.id = campaign_email_prompts.campaign_id
        and c.owner_id = auth.uid()
      )
    )
  )
  with check (
    public.is_org_admin(org_id)
    or public.is_super_admin()
    or (
      campaign_id is not null
      and exists (
        select 1 from public.campaigns c
        where c.id = campaign_email_prompts.campaign_id
        and c.owner_id = auth.uid()
      )
    )
  );
