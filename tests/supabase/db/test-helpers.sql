-- Helpers for Schola's SQL tests (tests/supabase/db/*.test.sql). FOR LOCAL TESTS ONLY.
-- All names, addresses and phone numbers in the tests are fictional.

create schema if not exists schola_test;
grant usage on schema schola_test to anon, authenticated, service_role;

-- Act as a signed-in Supabase user (what PostgREST does for a request with that user's token).
create or replace function schola_test.login(sub uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', sub, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', '{}', true);
  perform set_config('role', 'authenticated', true);
end;
$$;

-- Act as the public (no sign-in).
create or replace function schola_test.anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role": "anon"}', true);
  perform set_config('request.headers', '{}', true);
  perform set_config('role', 'anon', true);
end;
$$;

-- Back to the database owner (the SQL editor / migrations).
create or replace function schola_test.owner() returns void language plpgsql as $$
begin
  perform set_config('role', 'none', true);
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.headers', '', true);
end;
$$;

-- Send the header the app sends for putMany / clear (restore and switching storage).
create or replace function schola_test.raw_header(on_off boolean) returns void language plpgsql as $$
begin
  perform set_config('request.headers', case when on_off then '{"x-schola-put-many": "1"}' else '{}' end, true);
end;
$$;

create or replace function schola_test.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then
    raise exception 'FAILED: %', label;
  end if;
  raise notice 'ok - %', label;
end;
$$;

-- The statement must fail (with this SQLSTATE, unless null).
create or replace function schola_test.fails(stmt text, expected text, label text) returns void language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    if expected is null or sqlstate = expected then
      raise notice 'ok - % (refused with %: %)', label, sqlstate, sqlerrm;
      return;
    end if;
    raise exception 'FAILED: % (expected SQLSTATE %, got %: %)', label, expected, sqlstate, sqlerrm;
  end;
  raise exception 'FAILED: % (expected an error, there was none)', label;
end;
$$;

-- How many rows a query returns, as the current role sees them.
create or replace function schola_test.count_rows(q text) returns bigint language plpgsql as $$
declare
  n bigint;
begin
  execute 'select count(*) from (' || q || ') x' into n;
  return n;
end;
$$;

-- How many rows a statement (insert, update, delete) changed, as the current role.
create or replace function schola_test.affected(stmt text) returns bigint language plpgsql as $$
declare
  n bigint;
begin
  execute stmt;
  get diagnostics n = row_count;
  return n;
end;
$$;

-- A sign-in account with an app_users row. Returns the auth user id.
create or replace function schola_test.make_user(
  email text, roles jsonb, presenter uuid default null, is_active boolean default true
) returns uuid language plpgsql as $$
declare
  uid uuid := gen_random_uuid();
begin
  insert into auth.users (id, email) values (uid, email);
  insert into public.app_users (email, display_name, roles, active, presenter_id, last_sign_in_at, auth_user_id)
  values (email, split_part(email, '@', 1), roles, is_active, presenter, null, uid);
  return uid;
end;
$$;

-- The app_users id of a login, whoever is asking (a test helper, so it reads past row-level security).
create or replace function schola_test.app_user_id(sub uuid) returns uuid language sql security definer as $$
  select id from public.app_users where auth_user_id = sub
$$;

-- The settings row with the given registration rules merged over the defaults.
create or replace function schola_test.seed_settings(rules jsonb default '{}', custom_fields jsonb default '[]')
returns void language plpgsql as $$
begin
  delete from public.settings;
  insert into public.settings (
    id, schema_version, org, term_system, current_term_id, offering_kinds, categories, custom_fields, policies,
    registration, membership, communications, timezone, currency, week_starts_on, setup_mode, setup_completed_at
  ) values (
    'settings', 2, '{"name": "Example Lifelong Learning"}', 'semesters-2', null,
    '[{"key": "course", "label": "Course", "recurring": true}]', '["Arts"]', custom_fields,
    '[{"id": "00000000-0000-4000-8000-000000000001", "title": "Refunds", "body": "Ask us.", "includeInCatalog": true, "order": 2},
      {"id": "00000000-0000-4000-8000-000000000002", "title": "Internal", "body": "Staff only.", "includeInCatalog": false, "order": 1}]',
    jsonb_build_object(
      'deadlineMode', 'none', 'daysBeforeFirstSession', 0, 'allowLateRegistration', true, 'lateFeeCents', 0,
      'waitlistEnabled', true, 'walkInsAllowed', true, 'publicFormEnabled', true, 'requireBirthDate', false,
      'requireAddress', false) || rules,
    '{"enabled": true, "feeCents": 2500, "label": "Membership"}',
    '{"weeklyEmailDay": 0, "weeklyEmailTime": "17:00", "weeklyEmailEnabled": false}',
    'America/New_York', 'USD', 0, 'manual', now()
  );
end;
$$;

-- A published offering. Returns its id.
create or replace function schola_test.make_offering(
  title text, cap integer default 20, fee bigint default 8500, member_fee bigint default null,
  schedule jsonb default null, term uuid default null, presenters jsonb default '[]', status text default 'published'
) returns uuid language plpgsql as $$
declare
  oid uuid;
begin
  insert into public.offerings (
    term_id, number, title, description, kind, category, status, presenter_ids, host_id, venue_id, schedule,
    capacity, fee_cents, member_fee_cents, door_price_cents, presenter_fee_cents, other_cost_cents, custom
  ) values (
    term, '101', title, 'A fictional offering for tests.', 'course', 'Arts', status, presenters, null, null,
    coalesce(schedule, jsonb_build_object('kind', 'single', 'date', to_char(current_date + 60, 'YYYY-MM-DD'), 'start', '10:00', 'end', '12:00')),
    cap, fee, member_fee, null, 0, 0, '{}'
  ) returning id into oid;
  return oid;
end;
$$;

create or replace function schola_test.make_person(first text, last text, email text default null, phone text default null)
returns uuid language plpgsql as $$
declare
  pid uuid;
begin
  insert into public.people (first_name, last_name, email, phone, birth_date, member_status, member_since,
                             contact_prefs, merged_into_id, custom)
  values (first, last, email, phone, null, 'non-member', null, '{"email": true, "sms": false, "mail": false}', null, '{}')
  returning id into pid;
  return pid;
end;
$$;

-- A registration form as the public page sends it.
create or replace function schola_test.form(first text, last text, email text, phone text, offerings jsonb, extra jsonb default '{}')
returns jsonb language sql as $$
  select jsonb_build_object('firstName', first, 'lastName', last, 'offeringIds', offerings, 'acceptWaitlist', true)
    || case when email is null then '{}'::jsonb else jsonb_build_object('email', email) end
    || case when phone is null then '{}'::jsonb else jsonb_build_object('phone', phone) end
    || extra
$$;

grant execute on all functions in schema schola_test to anon, authenticated, service_role;
