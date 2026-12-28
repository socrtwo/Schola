-- Reports people have made and kept, and what the private-details add-on
-- opens. Everything is rolled back at the end. Fictional names only.
\set ON_ERROR_STOP 1
\o /dev/null
begin;

select schola_test.seed_settings();
select schola_test.make_person('Ann', 'Alpha', 'ann@example.org', '555-0100') as pa \gset
select schola_test.make_user('admin@example.org', '["admin"]') as admin \gset
select schola_test.make_user('info@example.org', '["information-manager"]') as info \gset
select schola_test.make_user('reports@example.org', '["reports"]') as reports \gset
select schola_test.make_user('private@example.org', '["reports", "reports-private"]') as private \gset
select schola_test.make_user('treasurer@example.org', '["treasurer"]') as treasurer \gset
select schola_test.make_user('cover@example.org', '["cover-editor"]') as cover \gset

-- ── Keeping reports ────────────────────────────────────────────────────────
select schola_test.login(:'reports');
insert into public.saved_reports (id, name, parts, owner_user_id, owner_name, shared) values
  ('00000000-0000-4000-8000-0000000000c1', 'Mine', '[{"v": 1, "subject": "people"}]', schola_test.app_user_id(:'reports'), 'Reports', false),
  ('00000000-0000-4000-8000-0000000000c2', 'Ours', '[]', schola_test.app_user_id(:'reports'), 'Reports', true);
select schola_test.fails(format($sql$insert into public.saved_reports (name, parts, owner_user_id, shared) values ('X', '[]', %L, true)$sql$, schola_test.app_user_id(:'treasurer')),
  '42501', 'nobody keeps a report in another person''s name');
select schola_test.fails($sql$insert into public.saved_reports (name, parts, owner_user_id, shared) values ('X', '[]', null, true)$sql$, '42501', 'a report belongs to whoever made it');
select schola_test.ok(schola_test.affected($sql$update public.saved_reports set name = 'My list' where name = 'Mine'$sql$) = 1, 'one''s own report can be changed');
select schola_test.fails(format($sql$update public.saved_reports set owner_user_id = %L$sql$, schola_test.app_user_id(:'treasurer')), '42501', 'and cannot be given away');

select schola_test.login(:'treasurer');
select schola_test.ok((select array_agg(name) = array['Ours'] from public.saved_reports), 'others see the shared reports only');
select schola_test.ok(schola_test.affected($sql$update public.saved_reports set name = 'Taken'$sql$) = 0
                      and schola_test.affected('delete from public.saved_reports') = 0, 'and cannot change or delete them');

select schola_test.login(:'cover');
select schola_test.ok(schola_test.count_rows('select * from public.saved_reports') = 0, 'without reports.view there are none');
select schola_test.fails(format($sql$insert into public.saved_reports (name, parts, owner_user_id, shared) values ('X', '[]', %L, false)$sql$, schola_test.app_user_id(:'cover')),
  '42501', 'and none can be kept');

select schola_test.login(:'info');
select schola_test.ok(schola_test.count_rows('select * from public.saved_reports') = 2 and schola_test.affected('delete from public.saved_reports') = 0,
  'the information manager reads all, as a backup needs, and changes none');

select schola_test.login(:'admin');
select schola_test.ok(schola_test.count_rows('select * from public.saved_reports') = 2
                      and schola_test.affected($sql$update public.saved_reports set shared = false where name = 'Ours'$sql$) = 1
                      and schola_test.affected($sql$delete from public.saved_reports where name = 'My list'$sql$) = 1, 'an administrator looks after all of them');
select schola_test.anon();
select schola_test.fails('select * from public.saved_reports', '42501', 'the public cannot read them');

-- ── Private details ────────────────────────────────────────────────────────
select schola_test.login(:'admin');
insert into public.bookings (title, status) values ('Lighthouse keepers', 'proposed');
select schola_test.login(:'reports');
select schola_test.ok((select phone is null and email is null from public.people_visible where last_name = 'Alpha'), 'the reports role does not see contact details');
select schola_test.ok(schola_test.count_rows('select * from public.bookings') = 1, 'and may read the bookings');
select schola_test.login(:'private');
select schola_test.ok((select phone = '555-0100' and email = 'ann@example.org' from public.people_visible where last_name = 'Alpha'), 'with the add-on it does');
select schola_test.ok(schola_test.affected($sql$update public.people set phone = '555-0199'$sql$) = 0, 'and still changes nothing');

rollback;
