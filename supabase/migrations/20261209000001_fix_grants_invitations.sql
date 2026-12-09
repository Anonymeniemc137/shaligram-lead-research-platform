-- Ensure service_role has full access to all tables (belt-and-suspenders)
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- Fix: allow authenticated users to DELETE invitations (for revoking)
grant delete on public.invitations to authenticated;

-- Fix: unique constraint for master prompts (campaign_id IS NULL)
-- PostgreSQL treats NULLs as distinct in regular unique constraints
create unique index if not exists campaign_email_prompts_master_unique
  on public.campaign_email_prompts (org_id, prompt_name)
  where campaign_id is null;

-- Ensure engagement_events has proper grants
grant select, insert, update, delete on public.engagement_events to authenticated;
grant all on public.engagement_events to service_role;

-- Ensure ba_apollo_accounts and campaign_email_prompts have proper grants
grant all on public.ba_apollo_accounts to service_role;
grant all on public.campaign_email_prompts to service_role;
