-- The queue of emails, the clock, who may look at it, and leaving the mailing
-- list. Everything is rolled back at the end. Fictional names only; nothing is sent.
\set ON_ERROR_STOP 1
\o /dev/null
begin;

select schola_test.seed_settings();
select schola_test.make_person('Ann', 'Alpha', 'home@example.org', '555-0100') as pa \gset
select schola_test.make_person('Ben', 'Alpha', 'Home@example.org', '555-0101') as pb \gset
select schola_test.make_person('Cleo', 'Gamma', 'cleo@example.org', '555-0102') as pc \gset
select schola_test.make_user('admin@example.org', '["admin"]') as admin \gset
select schola_test.make_user('registrar@example.org', '["registrar"]') as registrar \gset
select schola_test.make_user('publicity@example.org', '["publicity"]') as publicity \gset
select schola_test.make_user('treasurer@example.org', '["treasurer"]') as treasurer \gset

create function pg_temp.mailing(key text, kind text, news boolean, expires timestamptz, recipients jsonb) returns boolean language sql as $$
  select public.schola_mail_add(jsonb_build_object('key', key, 'kind', kind, 'purpose', 'other', 'priority', case when news then 5 else 0 end, 'news', news,
    'content', jsonb_build_object('subject', 'About ' || key, 'text', 'T', 'html', '<p>T</p>'), 'expiresAt', expires, 'termId', null, 'offeringIds', '[]'::jsonb, 'userId', null, 'to', recipients))
$$;
create function pg_temp.entry(mailing_key text) returns public.messages language sql as $$
  select m from public.messages m join public.schola_mailings x on x.id = m.id where x.key = mailing_key
$$;

-- ── Nobody reaches the tables, or the functions of the server ───────────────
select schola_test.login(:'admin');
select schola_test.fails('select * from public.schola_mail_state', '42501', 'not even an administrator reads the state directly (it holds the key of the clock)');
select schola_test.fails('select * from public.schola_mail_links', '42501', 'nor the links with which people leave the list');
select schola_test.fails('select * from public.schola_deliveries', '42501', 'nor the queue');
select schola_test.fails('select public.schola_mail_get_state()', '42501', 'the functions of the server are closed to staff');
select schola_test.fails($sql$select public.schola_mail_add('{}')$sql$, '42501', 'so nobody puts an email in the queue without the server');
select schola_test.fails($sql$select public.schola_mail_switch_on('x', 'x', 'x')$sql$, '42501', 'nor switches sending on without it');
select schola_test.anon();
select schola_test.fails('select public.mail_status()', '42501', 'the public does not see the state');
select schola_test.fails('select public.schola_mail_claim(5, true)', '42501', 'nor the emails');

-- ── The switch and the clock ────────────────────────────────────────────────
select schola_test.login(:'treasurer');
select schola_test.ok((public.mail_status() ->> 'on')::boolean = false and (public.mail_status() ->> 'clock')::boolean = false, 'sending is off in a new project');
select schola_test.fails('select public.mail_off()', '42501', 'only settings.manage switches it');
select schola_test.owner();
select public.schola_mail_switch_on('https://school.example.org/', 'https://server.example.org/functions/v1/school-mail', 'mail@example.org');
select schola_test.ok((select command = 'select public.schola_mail_tick()' and schedule = '* * * * *' from cron.job where jobname = 'schola-mail'), 'switching on sets the clock to every minute');
select public.schola_mail_switch_on('https://school.example.org/', 'https://server.example.org/functions/v1/school-mail', 'mail@example.org');
select schola_test.ok((select count(*) = 1 from cron.job where jobname = 'schola-mail'), 'once, also when it is switched on twice');
select schola_test.login(:'registrar');
select schola_test.ok((public.mail_status() ->> 'on')::boolean and (public.mail_status() ->> 'clock')::boolean and public.mail_status() ->> 'from' = 'mail@example.org'
                      and public.mail_status()::text not like '%' || 'clockKey' || '%', 'staff see that it is on, without the key');
select schola_test.owner();
select schola_test.ok((public.public_school_info() ->> 'emailsConfirmations')::boolean, 'visitors are told that an email comes');

delete from net.calls;
select public.schola_mail_tick();
select schola_test.ok((select url = 'https://server.example.org/functions/v1/school-mail' and headers ->> 'x-schola-clock' = (select clock_key from public.schola_mail_state) from net.calls), 'the clock calls the server and shows the key');
select public.schola_mail_report(null);
delete from net.calls;
select public.schola_mail_tick();
select schola_test.ok((select count(*) = 0 from net.calls), 'and leaves it alone when nothing is due');
update public.schola_mail_state set since = now() - interval '1 day';
insert into public.registrations (person_id, source, status, confirmation_code, submitted_at, total_cents, confirmation)
values (:'pc', 'paper', 'submitted', 'AAA-AAA', now(), 0, '{"emailedAt": null}');
select public.schola_mail_tick();
select schola_test.ok((select count(*) = 0 from net.calls), 'not for a registration of this minute');
update public.schola_mail_state set since = now() - interval '1 day';
alter table public.registrations disable trigger schola_90_stamp;
update public.registrations set created_at = now() - interval '3 minutes';
select public.schola_mail_tick();
select schola_test.ok((select count(*) = 1 from net.calls), 'but two minutes later');
update public.registrations set created_at = now() - interval '2 days';
delete from net.calls;
select public.schola_mail_tick();
select schola_test.ok((select count(*) = 0 from net.calls), 'and not for those from before it was switched on');
alter table public.registrations enable trigger schola_90_stamp;
select schola_test.ok(public.schola_mail_begin() and not public.schola_mail_begin(), 'two runs never work at the same time');
select public.schola_mail_report('The password is wrong.');
select schola_test.ok(public.schola_mail_begin(), 'after the report the next one may begin');
select public.schola_mail_report('The password is wrong.');

-- ── The queue ───────────────────────────────────────────────────────────────
select schola_test.ok(pg_temp.mailing('news:1', 'group', true, null, jsonb_build_array(
  jsonb_build_object('personId', :'pa', 'name', 'Ann', 'email', 'home@example.org'), jsonb_build_object('personId', :'pc', 'name', 'Cleo', 'email', 'cleo@example.org'))), 'a mailing is added');
select schola_test.ok(not pg_temp.mailing('news:1', 'group', true, null, '[]'), 'once under its key');
select schola_test.ok(public.schola_mail_known(array['news:1', 'news:2']) = array['news:1'], 'and is known then');
select schola_test.ok((select status = 'scheduled' and recipient_count = 2 and channel = 'email' from pg_temp.entry('news:1')), 'the history has an entry');
select pg_temp.mailing('confirmation:1', 'confirmation', false, null, jsonb_build_array(jsonb_build_object('personId', :'pc', 'registrationId', gen_random_uuid(), 'name', 'Cleo', 'email', 'cleo@example.org')));
select pg_temp.mailing('late:1', 'reminder', false, now() - interval '1 minute', jsonb_build_array(jsonb_build_object('personId', :'pc', 'name', 'Cleo', 'email', 'cleo@example.org')));

create temp table claimed as select * from jsonb_array_elements(public.schola_mail_claim(5, false)) as x(d);
select schola_test.ok((select count(*) = 1 and min(d ->> 'kind') = 'confirmation' and min(d #>> '{content,subject}') = 'About confirmation:1' from claimed), 'without news only what may not wait is taken');
select schola_test.ok((select status = 'failed' and error like 'Not sent in time%' from pg_temp.entry('late:1')), 'what is too late is given up and says so');
select public.schola_mail_settle((d ->> 'id')::uuid, '{"status": "sent"}') from claimed;
select schola_test.ok((select status = 'sent' and sent_at is not null and error is null from pg_temp.entry('confirmation:1')), 'sent: the history says so');
truncate claimed;
insert into claimed select * from jsonb_array_elements(public.schola_mail_claim(5, true));
select schola_test.ok((select string_agg(d ->> 'name', ' ') = 'Ann Cleo' from claimed), 'then the news, in their order');
select schola_test.ok(jsonb_array_length(public.schola_mail_claim(5, true)) = 0, 'nobody gets the same ones a second time');
select public.schola_mail_settle((d ->> 'id')::uuid, '{"status": "sent"}') from claimed where d ->> 'name' = 'Ann';
select schola_test.ok((select status = 'scheduled' from pg_temp.entry('news:1')), 'a mailing is not finished while one of it is open');
select public.schola_mail_settle((d ->> 'id')::uuid, jsonb_build_object('status', 'waiting', 'nextTryAt', now() + interval '5 minutes', 'error', 'busy', 'counted', true)) from claimed where d ->> 'name' = 'Cleo';
select schola_test.ok(jsonb_array_length(public.schola_mail_claim(5, true)) = 0 and (select attempts = 1 from public.schola_deliveries where status = 'waiting'), 'one that has to wait is not taken before its time');
update public.schola_deliveries set status = 'sending', taken_at = now() - interval '11 minutes' where status = 'waiting';
select public.schola_mail_claim(5, true);
select schola_test.ok((select status = 'sent' and error = '1 of 2 could not be delivered.' from pg_temp.entry('news:1')), 'one that was lost on the way is never sent again by itself');
select schola_test.ok(public.schola_mail_sent_since(now() - interval '1 day') = 2, 'the sent ones are counted for the daily limit');

-- ── What staff see and do ───────────────────────────────────────────────────
create temp table ids as select key, id from public.schola_mailings;
grant select on ids to authenticated;
select schola_test.login(:'publicity');
select schola_test.ok(jsonb_array_length(public.mail_deliveries((select id from ids where key = 'news:1'))) = 2, 'publicity sees to whom an email went');
select schola_test.ok(public.mail_content((select id from ids where key = 'news:1')) ->> 'text' = 'T', 'and what it said');
select schola_test.fails($sql$select public.mail_content((select id from ids where key = 'confirmation:1'))$sql$, '42501', 'but not what was in somebody''s confirmation');
select schola_test.login(:'treasurer');
select schola_test.fails($sql$select public.mail_deliveries((select id from ids where key = 'news:1'))$sql$, '42501', 'others do not see it');
select schola_test.fails($sql$select public.mail_retry((select id from ids where key = 'news:1'))$sql$, '42501', 'nor try it again');
select schola_test.login(:'registrar');
select schola_test.ok(public.mail_content((select id from ids where key = 'confirmation:1')) ->> 'subject' = 'About confirmation:1', 'the registrar reads confirmations');
select schola_test.ok(public.mail_retry((select id from ids where key = 'news:1')) = 1, 'the ones that failed are tried again');
select schola_test.ok((select status = 'scheduled' and error is null from public.messages where id = (select id from ids where key = 'news:1')), 'and the history says that it is on its way');
select schola_test.ok(public.mail_stop((select id from ids where key = 'news:1')) = 1 and public.mail_stop((select id from ids where key = 'news:1')) = 0, 'or stopped');
select schola_test.fails($sql$select public.mail_retry((select id from ids where key = 'late:1'))$sql$, 'P0001', 'a reminder is not sent when the day is over');

-- ── Leaving the mailing list ────────────────────────────────────────────────
select schola_test.owner();
select public.schola_mail_token(:'pa') as token \gset
select schola_test.ok(public.schola_mail_token(:'pa') = :'token' and length(:'token') = 64, 'everybody has one link that stays the same');
select schola_test.anon();
select schola_test.ok(public.public_leave_list('nonsense') is null, 'an unknown link does nothing');
select schola_test.ok(public.public_leave_list(:'token') ->> 'email' not like '%home@%', 'the page does not give the address away');
select schola_test.owner();
select schola_test.ok((select count(*) = 2 and bool_and(contact_prefs ->> 'weekly' = 'false') from public.people where id in (:'pa', :'pb')), 'everybody with that address leaves, as they get one copy');
select schola_test.ok((select contact_prefs ->> 'weekly' is null from public.people where id = :'pc'), 'and nobody else');
select schola_test.ok((select count(*) = 1 from public.audit where summary = 'Left the mailing list'), 'the record of changes says so');
select schola_test.anon();
select public.public_leave_list(:'token');
select public.public_leave_list(:'token', false);
select schola_test.owner();
select schola_test.ok((select count(*) = 2 and bool_and(contact_prefs ->> 'weekly' = 'true') from public.people where id in (:'pa', :'pb')), 'and can come back');
select schola_test.ok((select count(*) = 1 from public.audit where summary = 'Left the mailing list'), 'leaving twice is written down once');

-- ── Switching off, and restoring a backup ───────────────────────────────────
select pg_temp.mailing('news:2', 'group', true, null, jsonb_build_array(jsonb_build_object('personId', :'pa', 'name', 'Ann', 'email', 'home@example.org')));
select schola_test.login(:'admin');
update public.settings set timezone = 'America/Chicago';
select schola_test.ok((public.mail_status() ->> 'on')::boolean, 'changing the settings leaves sending alone');
select schola_test.raw_header(true);
update public.settings set timezone = 'America/New_York';
select schola_test.raw_header(false);
select schola_test.ok(not (public.mail_status() ->> 'on')::boolean and public.mail_status() ->> 'problem' like '%backup was restored%' and (public.mail_status() ->> 'waiting')::int = 0
                      and not (public.mail_status() ->> 'clock')::boolean, 'a restored backup switches sending off and stops what was waiting');
select schola_test.owner();
select public.schola_mail_switch_on(null, 'https://server.example.org/functions/v1/school-mail', 'mail@example.org');
select schola_test.login(:'admin');
select public.mail_off();
select schola_test.ok(not (public.mail_status() ->> 'on')::boolean and not (public.mail_status() ->> 'clock')::boolean, 'an administrator switches it off, and the clock with it');
select schola_test.owner();
delete from net.calls;
select public.schola_mail_tick();
select schola_test.ok((select count(*) = 0 from net.calls), 'then nothing calls the server');

rollback;
