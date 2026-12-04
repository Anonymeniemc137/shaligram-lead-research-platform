-- Apollo.io integration: contacts, engagement events, sync log, reply classification
-- Run this AFTER 20261203000001_add_lead_statuses.sql

-- ---------------------------------------------------------------------------
-- Apollo contact mapping
-- ---------------------------------------------------------------------------
create table if not exists public.apollo_contacts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  apollo_contact_id text not null,            -- Apollo's internal contact ID
  apollo_account_id text,                     -- Apollo's account (company) ID
  synced_at timestamptz not null default now(),
  unique (org_id, lead_id),
  unique (org_id, apollo_contact_id)
);
alter table public.apollo_contacts enable row level security;
grant select, insert, update on public.apollo_contacts to authenticated;
create policy apollo_contacts_rw on public.apollo_contacts for all to authenticated
  using (public.can_access_owned(org_id, (select owner_id from public.leads where id = lead_id)))
  with check (public.can_access_owned(org_id, (select owner_id from public.leads where id = lead_id)));

-- ---------------------------------------------------------------------------
-- Apollo sequence mapping (one sequence per prospect)
-- ---------------------------------------------------------------------------
create table if not exists public.apollo_sequences (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  sequence_id uuid not null references public.sequences (id) on delete cascade,
  apollo_sequence_id text not null,           -- Apollo's emailer_campaign ID
  apollo_email_account_id text,               -- Apollo sending account used
  status text not null default 'created',     -- created, active, paused, finished, failed
  pushed_at timestamptz not null default now(),
  last_synced_at timestamptz,
  unique (org_id, sequence_id)
);
alter table public.apollo_sequences enable row level security;
grant select, insert, update on public.apollo_sequences to authenticated;
create policy apollo_sequences_rw on public.apollo_sequences for all to authenticated
  using (public.can_access_owned(org_id, (select owner_id from public.leads where id = lead_id)))
  with check (public.can_access_owned(org_id, (select owner_id from public.leads where id = lead_id)));

-- ---------------------------------------------------------------------------
-- Apollo email message mapping (links our sequence_emails to Apollo message IDs)
-- ---------------------------------------------------------------------------
create table if not exists public.apollo_messages (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  sequence_email_id uuid not null references public.sequence_emails (id) on delete cascade,
  apollo_message_id text not null,            -- Apollo's emailer_message ID
  apollo_step_id text,                        -- Apollo's emailer_step ID
  synced_at timestamptz not null default now(),
  unique (org_id, sequence_email_id)
);
alter table public.apollo_messages enable row level security;
grant select, insert on public.apollo_messages to authenticated;
create policy apollo_messages_rw on public.apollo_messages for select to authenticated
  using (public.is_org_member(org_id) or public.is_super_admin());

-- ---------------------------------------------------------------------------
-- Engagement events (opens, clicks, replies, bounces, unsubscribes)
-- ---------------------------------------------------------------------------
create type public.engagement_event_type as enum (
  'sent', 'delivered', 'opened', 'clicked', 'replied',
  'bounced', 'unsubscribed', 'positive_reply', 'meeting_booked',
  'ooo_reply', 'not_interested', 'failed'
);

create table if not exists public.engagement_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  sequence_email_id uuid references public.sequence_emails (id) on delete set null,
  campaign_id uuid references public.campaigns (id) on delete set null,
  event_type public.engagement_event_type not null,
  apollo_event_id text,                       -- for deduplication
  is_bot boolean not null default false,      -- Apollo bot detection flag
  metadata jsonb not null default '{}',       -- raw event data from Apollo
  event_at timestamptz not null,              -- when the event happened
  created_at timestamptz not null default now(),
  -- Deduplicate: same event from Apollo should not be inserted twice
  unique (org_id, apollo_event_id)
);
create index engagement_events_lead_idx on public.engagement_events (lead_id, event_at desc);
create index engagement_events_org_idx on public.engagement_events (org_id, event_type, event_at desc);
create index engagement_events_campaign_idx on public.engagement_events (campaign_id, event_type) where campaign_id is not null;

alter table public.engagement_events enable row level security;
grant select, insert on public.engagement_events to authenticated;
create policy engagement_events_select on public.engagement_events for select to authenticated
  using (public.is_org_member(org_id) or public.is_super_admin());
create policy engagement_events_insert on public.engagement_events for insert to authenticated
  with check (public.is_org_member(org_id) or public.is_super_admin());

-- ---------------------------------------------------------------------------
-- Reply classification (Claude-categorised)
-- ---------------------------------------------------------------------------
create type public.reply_category as enum (
  'interested', 'not_interested', 'more_info', 'meeting_requested',
  'follow_up_later', 'out_of_office', 'referral', 'unclear'
);

alter table public.leads add column if not exists reply_category public.reply_category;
alter table public.leads add column if not exists reply_category_manual boolean not null default false;
alter table public.leads add column if not exists reply_content text;
alter table public.leads add column if not exists reply_at timestamptz;
alter table public.leads add column if not exists apollo_contact_id text;

-- ---------------------------------------------------------------------------
-- Apollo sync log
-- ---------------------------------------------------------------------------
create table if not exists public.apollo_sync_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  sync_type text not null,                    -- push_sequence, poll_engagement, poll_replies
  status text not null default 'running',     -- running, completed, failed
  records_processed integer not null default 0,
  records_failed integer not null default 0,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index apollo_sync_log_org_idx on public.apollo_sync_log (org_id, started_at desc);

alter table public.apollo_sync_log enable row level security;
grant select, insert, update on public.apollo_sync_log to authenticated;
create policy apollo_sync_log_select on public.apollo_sync_log for select to authenticated
  using (public.is_org_admin(org_id) or public.is_super_admin());

-- ---------------------------------------------------------------------------
-- Add Apollo email account ID to org_secrets
-- ---------------------------------------------------------------------------
alter table public.org_secrets add column if not exists apollo_email_account_id text;

-- ---------------------------------------------------------------------------
-- Organisation setting: Apollo schedule ID
-- ---------------------------------------------------------------------------
alter table public.organizations add column if not exists apollo_schedule_id text;
