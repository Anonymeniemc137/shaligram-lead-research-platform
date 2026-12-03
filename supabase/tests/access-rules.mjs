// Applies the migration to an in-memory Postgres with a Supabase-like auth stub,
// then checks the access rules with three users: org admin, BA one, BA two.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const migrationPath = process.argv[2] ?? new URL("../migrations/20261202000001_init.sql", import.meta.url);
const migration = readFileSync(migrationPath, "utf8");
const db = new PGlite();

const stub = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}');
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => {
  if (cond) { pass++; console.log("PASS", name); } else { fail++; console.log("FAIL", name, extra); }
};
const as = async (uid, fn) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return await fn(); } finally { await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false);`); }
};
const expectError = async (name, fn) => {
  try { await fn(); ok(name, false, "expected an error"); } catch { ok(name, true); }
};

await db.exec(stub);
await db.exec(migration);
ok("migration applies", true);

const ADMIN = "00000000-0000-0000-0000-000000000001";
const BA1 = "00000000-0000-0000-0000-000000000002";
const BA2 = "00000000-0000-0000-0000-000000000003";
const OUTSIDER = "00000000-0000-0000-0000-000000000004";

await db.exec(`
insert into auth.users (id, email, raw_user_meta_data, raw_app_meta_data) values
 ('${ADMIN}', 'Admin@Shaligram.com', '{"full_name":"Admin"}', '{"provider":"azure"}'),
 ('${BA1}', 'ba1@shaligram.com', '{"name":"BA One"}', '{"provider":"azure"}'),
 ('${BA2}', 'ba2@shaligram.com', '{}', '{"provider":"google"}'),
 ('${OUTSIDER}', 'x@other.com', '{}', '{}');
insert into public.organizations (id, name) values ('10000000-0000-0000-0000-000000000001', 'Shaligram');
insert into public.invitations (org_id, email, role) values
 ('10000000-0000-0000-0000-000000000001', 'admin@shaligram.com', 'org_admin'),
 ('10000000-0000-0000-0000-000000000001', 'BA1@shaligram.com', 'ba'),
 ('10000000-0000-0000-0000-000000000001', 'ba2@shaligram.com', 'ba');
`);
const ORG = "10000000-0000-0000-0000-000000000001";

const prof = await db.query(`select email, full_name, auth_provider from public.profiles where id = '${ADMIN}'`);
ok("profile created from auth user (lower-cased email)", prof.rows[0].email === "admin@shaligram.com" && prof.rows[0].full_name === "Admin");

for (const uid of [ADMIN, BA1, BA2, OUTSIDER]) {
  await as(uid, () => db.query(`select public.accept_pending_invitations()`));
}
const mem = await db.query(`select count(*)::int n from public.memberships`);
ok("invitations accepted (3 members, outsider none)", mem.rows[0].n === 3);

// Leads
await as(BA1, () => db.exec(`insert into public.leads (org_id, owner_id, email, company_name) values ('${ORG}', '${BA1}', 'Dominique@CompostNow.org', 'CompostNow')`));
await as(BA2, () => db.exec(`insert into public.leads (org_id, owner_id, email, company_name) values ('${ORG}', '${BA2}', 'dominique@compostnow.org', 'CompostNow')`));
ok("two BAs can hold the same prospect", true);
await expectError("same BA cannot import a duplicate email", () =>
  as(BA1, () => db.exec(`insert into public.leads (org_id, owner_id, email, company_name) values ('${ORG}', '${BA1}', ' dominique@compostnow.org ', 'CompostNow')`)));
await expectError("BA cannot create a lead owned by someone else", () =>
  as(BA1, () => db.exec(`insert into public.leads (org_id, owner_id, email, company_name) values ('${ORG}', '${BA2}', 'a@b.com', 'B')`)));
await expectError("outsider cannot create leads in the org", () =>
  as(OUTSIDER, () => db.exec(`insert into public.leads (org_id, owner_id, email, company_name) values ('${ORG}', '${OUTSIDER}', 'a@b.com', 'B')`)));

const ba1Leads = await as(BA1, () => db.query(`select count(*)::int n from public.leads`));
ok("BA sees only own leads", ba1Leads.rows[0].n === 1);
const adminLeads = await as(ADMIN, () => db.query(`select count(*)::int n from public.leads`));
ok("org admin sees all org leads", adminLeads.rows[0].n === 2);
const outsiderLeads = await as(OUTSIDER, () => db.query(`select count(*)::int n from public.leads`));
ok("outsider sees nothing", outsiderLeads.rows[0].n === 0);

// Secrets
await db.exec(`insert into public.org_secrets (org_id, anthropic_api_key_enc) values ('${ORG}', 'cipher')`);
const sec = await as(ADMIN, () => db.query(`select count(*)::int n from public.org_secrets`));
ok("secrets table unreadable even by org admin", sec.rows[0].n === 0);
const status = await as(ADMIN, () => db.query(`select * from public.get_org_secret_status('${ORG}')`));
ok("admin can see which secrets are set", status.rows[0]?.has_anthropic_key === true && status.rows[0]?.has_apollo_key === false);
const statusBa = await as(BA1, () => db.query(`select * from public.get_org_secret_status('${ORG}')`));
ok("BA cannot see secret status", statusBa.rows.length === 0);

// Privilege escalation
await expectError("user cannot make themselves super admin", () =>
  as(BA1, () => db.exec(`update public.profiles set is_super_admin = true where id = '${BA1}'`)));
await expectError("BA cannot promote themselves to org admin", () =>
  as(BA1, () => db.exec(`update public.memberships set role = 'org_admin' where user_id = '${BA1}'`)));
await as(BA1, () => db.exec(`update public.memberships set timezone = 'Europe/London' where user_id = '${BA1}'`));
const tz = await db.query(`select timezone from public.memberships where user_id = '${BA1}'`);
ok("BA can change own timezone", tz.rows[0].timezone === "Europe/London");

// Sequences, approval constraint, versions, admin-edit notification
const lead = await db.query(`select id from public.leads where owner_id = '${BA1}'`);
const LEAD = lead.rows[0].id;
const seq = await as(BA1, () => db.query(`insert into public.sequences (org_id, lead_id, owner_id) values ('${ORG}', '${LEAD}', '${BA1}') returning id`));
const SEQ = seq.rows[0].id;
const em = await as(BA1, () => db.query(`insert into public.sequence_emails (org_id, sequence_id, owner_id, step, variant, purpose, subject, body) values ('${ORG}', '${SEQ}', '${BA1}', 1, 'A', 'Observation', 'Hello', 'Body') returning id`));
const EMAIL = em.rows[0].id;
await expectError("step 2 cannot have a B version", () =>
  as(BA1, () => db.exec(`insert into public.sequence_emails (org_id, sequence_id, owner_id, step, variant, purpose, subject, body) values ('${ORG}', '${SEQ}', '${BA1}', 2, 'B', 'x', 'x', 'x')`)));
await expectError("cannot schedule an unapproved email", () =>
  as(BA1, () => db.exec(`update public.sequence_emails set status = 'scheduled', scheduled_at = now() where id = '${EMAIL}'`)));
await as(BA1, () => db.exec(`update public.sequence_emails set status = 'approved', approved_at = now(), approved_by = '${BA1}' where id = '${EMAIL}'`));
await as(BA1, () => db.exec(`update public.sequence_emails set status = 'scheduled', scheduled_at = now() + interval '1 day' where id = '${EMAIL}'`));
ok("approved email can be scheduled", true);
await as(ADMIN, () => db.exec(`update public.sequence_emails set subject = 'Hello (edited)', last_edited_by = '${ADMIN}' where id = '${EMAIL}'`));
const versions = await db.query(`select version, source from public.email_versions where sequence_email_id = '${EMAIL}' order by version`);
ok("every subject/body change is versioned", versions.rows.length === 2 && versions.rows[1].source === "manual_edit");
const notes = await as(BA1, () => db.query(`select type from public.notifications`));
ok("BA notified when admin edits their email", notes.rows.length === 1 && notes.rows[0].type === "email_edited_by_admin");
const adminNotes = await as(ADMIN, () => db.query(`select count(*)::int n from public.notifications`));
ok("notifications are private to their owner", adminNotes.rows[0].n === 0);
await as(BA1, () => db.exec(`update public.sequence_emails set body = 'Body 2' where id = '${EMAIL}'`));
const notes2 = await as(BA1, () => db.query(`select count(*)::int n from public.notifications`));
ok("no notification when BA edits own email", notes2.rows[0].n === 1);

// Research duplicate protection
await as(BA1, () => db.exec(`insert into public.research_runs (org_id, lead_id, owner_id) values ('${ORG}', '${LEAD}', '${BA1}')`));
await expectError("a lead cannot have two active research runs", () =>
  as(BA1, () => db.exec(`insert into public.research_runs (org_id, lead_id, owner_id) values ('${ORG}', '${LEAD}', '${BA1}')`)));

// Erasure
await expectError("BA cannot erase prospect data", () =>
  as(BA1, () => db.query(`select public.erase_prospect('${ORG}', 'dominique@compostnow.org')`)));
const erased = await as(ADMIN, () => db.query(`select public.erase_prospect('${ORG}', 'DOMINIQUE@compostnow.org') n`));
ok("admin erasure removes the prospect from every BA", erased.rows[0].n === 2);
const supp = await db.query(`select email_hash, reason from public.suppression_list`);
ok("erased email is suppressed by hash", supp.rows.length === 1 && supp.rows[0].reason === "erasure_request" && supp.rows[0].email_hash.length === 64);
const audit = await as(ADMIN, () => db.query(`select count(*)::int n from public.audit_log where table_name = 'leads' and action = 'delete'`));
ok("erasure is in the audit log", audit.rows[0].n === 2);
const auditBa = await as(BA1, () => db.query(`select count(*)::int n from public.audit_log`));
ok("BA cannot read the audit log", auditBa.rows[0].n === 0);

// Mailbox send counter
await db.exec(`insert into public.mailboxes (id, org_id, user_id, provider, email, daily_limit) values ('20000000-0000-0000-0000-000000000001', '${ORG}', '${BA2}', 'microsoft', 'ba2@shaligram.com', 10000)`);
await db.exec(`insert into public.send_events (org_id, owner_id, mailbox_id, event, occurred_at) values
 ('${ORG}', '${BA2}', '20000000-0000-0000-0000-000000000001', 'sent', now() - interval '1 hour'),
 ('${ORG}', '${BA2}', '20000000-0000-0000-0000-000000000001', 'sent', now() - interval '25 hours'),
 ('${ORG}', '${BA2}', '20000000-0000-0000-0000-000000000001', 'failed', now())`);
const sent = await db.query(`select public.mailbox_sent_last_24h('20000000-0000-0000-0000-000000000001') n`);
ok("send counter uses a rolling 24-hour window", sent.rows[0].n === 1);
const mbBa1 = await as(BA1, () => db.query(`select count(*)::int n from public.mailboxes`));
ok("BA cannot see another BA's mailbox", mbBa1.rows[0].n === 0);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
