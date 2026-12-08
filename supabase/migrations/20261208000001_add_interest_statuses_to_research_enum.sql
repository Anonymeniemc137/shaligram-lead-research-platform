-- Add quick-action statuses to the research_status enum so recordConversion can set them.
-- These were previously only in lead_status enum but research_status is what
-- the leads table actually uses.
do $$ begin
  alter type public.research_status add value if not exists 'interested' after 'replied';
exception when others then null; end $$;

do $$ begin
  alter type public.research_status add value if not exists 'not_interested' after 'interested';
exception when others then null; end $$;

do $$ begin
  alter type public.research_status add value if not exists 'do_not_contact' after 'not_interested';
exception when others then null; end $$;

do $$ begin
  alter type public.research_status add value if not exists 'meeting_booked' after 'do_not_contact';
exception when others then null; end $$;

do $$ begin
  alter type public.research_status add value if not exists 'converted' after 'meeting_booked';
exception when others then null; end $$;
