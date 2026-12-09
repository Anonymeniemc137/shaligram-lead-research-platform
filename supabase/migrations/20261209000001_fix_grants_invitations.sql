-- Ensure service_role has full access to all tables (belt-and-suspenders)
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- Fix: allow authenticated users to DELETE invitations (for revoking)
grant delete on public.invitations to authenticated;

-- Ensure engagement_events has proper grants
grant select, insert, update, delete on public.engagement_events to authenticated;
grant all on public.engagement_events to service_role;

-- Ensure ba_apollo_accounts and campaign_email_prompts have proper grants
grant all on public.ba_apollo_accounts to service_role;
grant all on public.campaign_email_prompts to service_role;
