-- The first administrator (claim_first_admin) and "never leave Schola without
-- an administrator". Rolled back at the end. Fictional names only.
\set ON_ERROR_STOP 1
\o /dev/null
begin;

-- ── claim_first_admin ──────────────────────────────────────────────────────
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'first@example.org'),
  ('00000000-0000-4000-8000-0000000000a2', 'second@example.org'),
  ('00000000-0000-4000-8000-0000000000a3', 'restored@example.org');

select schola_test.login('00000000-0000-4000-8000-0000000000a1');
select public.claim_first_admin('  First Admin  ') as first_id \gset
select schola_test.owner();
select schola_test.ok((select roles = '["admin"]'::jsonb and active and display_name = 'First Admin'
                              and auth_user_id = '00000000-0000-4000-8000-0000000000a1' and email = 'first@example.org'
                       from public.app_users where id = :'first_id'),
  'the first signed-in account becomes the administrator');

select schola_test.login('00000000-0000-4000-8000-0000000000a1');
select schola_test.ok(public.claim_first_admin('First Admin') = :'first_id'::uuid,
  'claiming again with the same login gives the same account (the app may ask twice at once)');
select schola_test.owner();
select schola_test.ok((select count(*) = 1 from public.app_users), 'and adds no second row');

select schola_test.login('00000000-0000-4000-8000-0000000000a2');
select schola_test.fails($sql$select public.claim_first_admin('Second')$sql$, 'SCH05',
  'nobody else can claim it while there is an active administrator');
select schola_test.ok(schola_test.count_rows('select * from public.app_users') = 0,
  'and the second account was not given an account row');

select schola_test.login(null);
select schola_test.fails($sql$select public.claim_first_admin('Nobody')$sql$, '42501', 'claiming needs a signed-in account');

rollback;

-- A row restored from a backup with the same email address and no login is
-- taken over instead of duplicated; administrators who are turned off or have
-- no login do not count as "Schola already has an administrator".
begin;
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'first@example.org'),
  ('00000000-0000-4000-8000-0000000000a3', 'restored@example.org');
insert into public.app_users (email, display_name, roles, active, presenter_id, last_sign_in_at, auth_user_id)
values ('Restored@Example.org', 'From the backup', '["registrar"]', true, null, null, null),
       ('old.admin@example.org', 'Old admin, never signed in here', '["admin"]', true, null, null, null),
       ('first@example.org', 'Turned off', '["admin"]', false, null, null, '00000000-0000-4000-8000-0000000000a1');
select schola_test.login('00000000-0000-4000-8000-0000000000a3');
select public.claim_first_admin('') as restored_id \gset
select schola_test.owner();
select schola_test.ok((select count(*) = 3 from public.app_users), 'claiming takes over the restored row with the same email (no duplicate)');
select schola_test.ok((select roles = '["registrar", "admin"]'::jsonb and auth_user_id = '00000000-0000-4000-8000-0000000000a3'
                              and display_name = 'restored@example.org'
                       from public.app_users where id = :'restored_id'),
  'the restored row keeps its roles, gains admin and is linked to the login');
select schola_test.ok(true, 'administrators that are turned off or have no login did not block claiming');
rollback;

-- ── The last administrator ─────────────────────────────────────────────────
begin;
select schola_test.make_user('admin.a@example.org', '["admin"]') as a \gset
select schola_test.make_user('admin.b@example.org', '["admin", "treasurer"]') as b \gset
select schola_test.make_user('off@example.org', '["admin"]', null, false) as off \gset
select schola_test.make_user('registrar@example.org', '["registrar"]') as r \gset

select schola_test.login(:'a');
select schola_test.ok(schola_test.affected(format('update public.app_users set roles = %L where auth_user_id = %L', '["treasurer"]', :'b')) = 1,
  'an administrator can take the admin role from another administrator');
select schola_test.fails(format('update public.app_users set active = false where auth_user_id = %L', :'a'), 'SCH01',
  'the last active administrator cannot be turned off');
select schola_test.fails(format('update public.app_users set roles = %L where auth_user_id = %L', '["registrar"]', :'a'), 'SCH01',
  'the last active administrator cannot lose the admin role');
select schola_test.fails(format('delete from public.app_users where auth_user_id = %L', :'a'), 'SCH01',
  'the last active administrator cannot be removed');
select schola_test.owner();
select schola_test.fails(format('update public.app_users set auth_user_id = null where auth_user_id = %L', :'a'), 'SCH01',
  'not even in the SQL editor');
select schola_test.fails(format('delete from auth.users where id = %L', :'a'), 'SCH01',
  'deleting the last administrator''s login (Supabase dashboard) is refused too');
select schola_test.login(:'a');
select schola_test.ok(schola_test.affected(format('update public.app_users set active = true, roles = %L where auth_user_id = %L', '["admin"]', :'off')) = 1,
  'turning another administrator back on');
select schola_test.ok(schola_test.affected(format('update public.app_users set active = false where auth_user_id = %L', :'a')) = 1,
  'then the first one can be turned off');
rollback;
