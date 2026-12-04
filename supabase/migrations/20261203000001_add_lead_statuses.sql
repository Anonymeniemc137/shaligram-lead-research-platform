-- Add the remaining lead statuses needed for email workflow and sending.
alter type public.research_status add value if not exists 'drafted' after 'research_completed';
alter type public.research_status add value if not exists 'pending_approval' after 'drafted';
alter type public.research_status add value if not exists 'approved' after 'pending_approval';
alter type public.research_status add value if not exists 'scheduled' after 'approved';
alter type public.research_status add value if not exists 'sending' after 'scheduled';
alter type public.research_status add value if not exists 'replied' after 'sending';
alter type public.research_status add value if not exists 'bounced' after 'replied';
alter type public.research_status add value if not exists 'unsubscribed' after 'bounced';
alter type public.research_status add value if not exists 'completed' after 'unsubscribed';
