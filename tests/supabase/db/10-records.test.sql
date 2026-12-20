-- Version numbers, timestamps, the `extra` column and raw writes (restore).
-- Everything is rolled back at the end. Fictional names only.
\set ON_ERROR_STOP 1
\o /dev/null
begin;

select schola_test.seed_settings();
select schola_test.make_user('admin.one@example.org', '["admin"]') as admin_sub \gset
select schola_test.make_user('registrar.one@example.org', '["registrar"]') as registrar_sub \gset

-- ── Inserts: version 1, created_at = updated_at, whole milliseconds ─────────
select schola_test.login(:'registrar_sub');
insert into public.people (first_name, last_name, email, birth_date, member_status, member_since, contact_prefs,
                           merged_into_id, custom, version, created_at, updated_at)
values ('Ada', 'Example', 'ada@example.org', null, 'non-member', null, '{"email": true, "sms": false, "mail": false}',
        null, '{}', 7, '2001-01-01T00:00:00Z', '2001-01-01T00:00:00Z')
returning id as p1 \gset

select schola_test.ok((select version = 1 from public.people where id = :'p1'),
  'an insert starts at version 1, whatever version was sent');
select schola_test.ok((select created_at = updated_at and created_at > '2020-01-01' from public.people where id = :'p1'),
  'an insert sets created_at = updated_at from the server clock');
select schola_test.ok((select extract(microseconds from created_at)::bigint % 1000 = 0 from public.people where id = :'p1'),
  'timestamps are whole milliseconds, like the app''s');

-- ── Updates: version + 1, updated_at strictly later, id and created_at fixed ─
update public.people set last_name = 'Sample' where id = :'p1';
select schola_test.ok((select version = 2 and updated_at = created_at + interval '1 millisecond'
                       from public.people where id = :'p1'),
  'an update adds 1 to the version and moves updated_at strictly later (even within one millisecond)');
update public.people set created_at = '1999-01-01', version = 40 where id = :'p1';
select schola_test.ok((select version = 3 and created_at > '2020-01-01' from public.people where id = :'p1'),
  'created_at and version cannot be set by an update');
select schola_test.ok(schola_test.affected(format('update public.people set first_name = %L where id = %L and version = 2', 'X', :'p1')) = 0,
  'an update for an old version changes nothing (optimistic concurrency)');

-- ── extra: the {"$patch"} instruction sets and removes keys ────────────────
update public.people set extra = '{"$patch": true, "set": {"+shoeSize": 9, "phone": 5551234}, "unset": []}' where id = :'p1';
update public.people set extra = '{"$patch": true, "set": {"+hat": "blue"}, "unset": ["phone"]}' where id = :'p1';
select schola_test.ok((select extra = '{"+shoeSize": 9, "+hat": "blue"}'::jsonb from public.people where id = :'p1'),
  'extra patches add and remove keys and keep the others');
update public.people set first_name = 'Ada' where id = :'p1';
select schola_test.ok((select extra = '{"+shoeSize": 9, "+hat": "blue"}'::jsonb from public.people where id = :'p1'),
  'an update that does not mention extra keeps it');
select schola_test.fails(format('update public.people set extra = %L where id = %L', '[1]', :'p1'), '22023',
  'extra must be a JSON object');

-- ── Raw writes (restore / switching storage) ───────────────────────────────
select schola_test.raw_header(true);
select schola_test.fails(
  $sql$insert into public.people (first_name, last_name, member_status, contact_prefs, custom, version, created_at, updated_at)
       values ('Bo', 'Example', 'non-member', '{}', '{}', 5, '2020-02-02T10:00:00.123Z', '2020-03-03T10:00:00.456Z')$sql$,
  '42501', 'a registrar cannot write records with their own version and timestamps (restore is for administrators)');
select schola_test.login(:'admin_sub');
select schola_test.raw_header(true);
insert into public.people (id, first_name, last_name, member_status, contact_prefs, custom, version, created_at, updated_at)
values ('00000000-0000-4000-8000-0000000000b0', 'Bo', 'Example', 'non-member', '{}', '{}', 5,
        '2020-02-02T10:00:00.123Z', '2020-03-03T10:00:00.456Z');
select schola_test.ok((select version = 5 and created_at = '2020-02-02T10:00:00.123Z' and updated_at = '2020-03-03T10:00:00.456Z'
                       from public.people where id = '00000000-0000-4000-8000-0000000000b0'),
  'an administrator''s restore keeps version and timestamps exactly');
insert into public.people (id, first_name, last_name, member_status, contact_prefs, custom, version, created_at, updated_at)
values ('00000000-0000-4000-8000-0000000000b0', 'Bo', 'Example', 'member', '{}', '{}', 9,
        '2020-02-02T10:00:00.123Z', '2030-01-01T00:00:00.000Z')
on conflict (id) do update set member_status = excluded.member_status, version = excluded.version, updated_at = excluded.updated_at;
select schola_test.ok((select version = 9 and member_status = 'member' and updated_at = '2030-01-01T00:00:00Z'
                       from public.people where id = '00000000-0000-4000-8000-0000000000b0'),
  'a restore can replace a record (upsert) with the version it had');
select schola_test.raw_header(false);
update public.people set member_status = 'non-member' where id = '00000000-0000-4000-8000-0000000000b0';
select schola_test.ok((select version = 10 and updated_at = '2030-01-01T00:00:00.001Z'
                       from public.people where id = '00000000-0000-4000-8000-0000000000b0'),
  'after a restore, the next ordinary update is version + 1 and later than the restored updated_at');

-- ── The settings row ───────────────────────────────────────────────────────
select schola_test.owner();
select schola_test.fails($sql$insert into public.settings (id) values ('other')$sql$, '23514',
  'there is only one settings row, with id ''settings''');

rollback;
