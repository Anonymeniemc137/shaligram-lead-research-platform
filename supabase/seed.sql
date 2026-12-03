-- =============================================================================
-- First-time setup: create the organisation and invite the first admin.
-- Run once in Supabase → SQL Editor, after the migration.
-- Replace the email with the exact Microsoft 365 address the admin signs in with.
-- =============================================================================

with org as (
  insert into public.organizations (name, website, min_project_size_usd, value_reference_url)
  -- Website and the rest of the profile can be filled in later under Organisation settings.
  values ('SHALIGRAM', null, 25000, 'https://clutch.co/profile/shaligram')
  returning id
)
insert into public.invitations (org_id, email, role)
select id, lower('REPLACE-WITH-ADMIN@your-domain.com'), 'org_admin' from org;

-- Optional: make someone a platform super admin (sees every organisation).
-- They must have signed in once first, so their profile exists.
-- update public.profiles set is_super_admin = true where email = lower('REPLACE-WITH-EMAIL');
