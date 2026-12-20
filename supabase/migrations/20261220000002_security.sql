-- Schola 2 on Supabase, part 2 of 5: who may see and change what.
--
-- Sign-in accounts are Supabase Auth users (auth.users). Each staff member also
-- has a row in public.app_users that links to their account (auth_user_id) and
-- lists their Schola roles. The role -> permission table (part 3) is generated
-- from src/core/roles.ts, so the database enforces exactly what the app shows.
--
-- Every Schola table has row-level security. The public (not signed in) can
-- reach nothing directly; they use the functions in part 4.

-- ─────────────────────────────────────────────────────────────────────────────
-- Roles and permissions (filled by part 3)
-- ─────────────────────────────────────────────────────────────────────────────

create table public.schola_roles (
  role text collate "C" primary key,
  label text not null,
  -- 'own-offerings': the role's permissions apply only to offerings whose
  -- presenter_ids contain the user's presenter_id (the presenter role).
  scope text collate "C" check (scope in ('own-offerings'))
);
comment on table public.schola_roles is 'Schola: the roles of src/core/roles.ts. Generated; do not edit.';

create table public.schola_role_permissions (
  role text collate "C" not null references public.schola_roles (role) on delete cascade,
  permission text collate "C" not null,
  primary key (role, permission)
);
comment on table public.schola_role_permissions is 'Schola: which role grants which permission. Generated from src/core/roles.ts; do not edit.';

alter table public.schola_roles enable row level security;
alter table public.schola_role_permissions enable row level security;
create policy "Signed-in users can read the roles" on public.schola_roles for select to authenticated using (true);
create policy "Signed-in users can read the role permissions" on public.schola_role_permissions for select to authenticated using (true);
revoke all on table public.schola_roles, public.schola_role_permissions from anon, public;
grant select on table public.schola_roles, public.schola_role_permissions to authenticated;
grant all on table public.schola_roles, public.schola_role_permissions to service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- Helpers used by the policies. SECURITY DEFINER so that they can read
-- app_users whatever the caller may see; they only ever answer about the caller.
-- ─────────────────────────────────────────────────────────────────────────────

-- The role in the request's token: 'anon', 'authenticated', 'service_role', or null (SQL editor, migrations).
create or replace function public.schola_jwt_role()
returns text
language sql
stable
set search_path = ''
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role'
  )
$$;

-- True for requests from the app (signed in or not), false inside database
-- functions, for the service role and in the SQL editor.
create or replace function public.schola_is_end_user()
returns boolean
language sql
stable
set search_path = ''
as $$
  select current_user in ('authenticated', 'anon')
$$;

-- The caller's active app_users row id (null if signed out, unknown or turned off).
create or replace function public.schola_current_user_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.id from public.app_users u
  where u.auth_user_id = auth.uid() and u.active is true
  limit 1
$$;

create or replace function public.schola_is_active_user()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.app_users u where u.auth_user_id = auth.uid() and u.active is true)
$$;

-- Does the caller hold permission p through a role without a scope limit?
create or replace function public.schola_has_permission(p text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.app_users u
    join public.schola_role_permissions rp on jsonb_typeof(u.roles) = 'array' and u.roles ? rp.role
    join public.schola_roles r on r.role = rp.role
    where u.auth_user_id = auth.uid()
      and u.active is true
      and r.scope is null
      and rp.permission = p
  )
$$;

-- Does the caller hold permission p only for their own offerings (presenter role)?
create or replace function public.schola_has_scoped_permission(p text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.app_users u
    join public.schola_role_permissions rp on jsonb_typeof(u.roles) = 'array' and u.roles ? rp.role
    join public.schola_roles r on r.role = rp.role
    where u.auth_user_id = auth.uid()
      and u.active is true
      and r.scope = 'own-offerings'
      and u.presenter_id is not null
      and rp.permission = p
  )
$$;

-- Every permission the caller holds (for the app's own checks; the database checks each request itself).
create or replace function public.schola_my_permissions()
returns table (permission text, scope text)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct rp.permission::text, r.scope::text
  from public.app_users u
  join public.schola_role_permissions rp on jsonb_typeof(u.roles) = 'array' and u.roles ? rp.role
  join public.schola_roles r on r.role = rp.role
  where u.auth_user_id = auth.uid() and u.active is true
$$;

create or replace function public.schola_my_presenter_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.presenter_id from public.app_users u
  where u.auth_user_id = auth.uid() and u.active is true
  limit 1
$$;

-- Is this offering one of the caller's own (their presenter_id is in presenter_ids)?
create or replace function public.schola_is_own_offering(offering uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.offerings o
    join public.app_users u on u.auth_user_id = auth.uid() and u.active is true and u.presenter_id is not null
    where o.id = offering
      and jsonb_typeof(o.presenter_ids) = 'array'
      and o.presenter_ids ? u.presenter_id::text
  )
$$;

-- Raw writes (restore, switching storage) are for administrators only.
create or replace function public.schola_may_raw_write()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when auth.uid() is null then coalesce(public.schola_jwt_role(), '') not in ('anon', 'authenticated')
    else public.schola_has_permission('storage.manage') or public.schola_has_permission('data.import')
  end
$$;

-- Fields (column names, or keys of extra) that differ between two versions of a row.
create or replace function public.schola_changed_fields(o jsonb, n jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct k order by k), '{}'::text[])
  from (
    select c.key as k
    from jsonb_each(n) c
    where c.key not in ('id', 'version', 'created_at', 'updated_at', 'extra')
      and (n -> c.key) is distinct from (o -> c.key)
    union all
    select e.key
    from (
      select key from jsonb_each(coalesce(n -> 'extra', '{}'::jsonb))
      union
      select key from jsonb_each(coalesce(o -> 'extra', '{}'::jsonb))
    ) e
    where e.key not in ('created_at', 'updated_at')
      and (n -> 'extra' -> e.key) is distinct from (o -> 'extra' -> e.key)
  ) s
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Triggers on every table, in name order:
--   schola_00_extra  applies the {"$patch": ...} instruction the app sends for `extra`
--   schola_10_*      checks that only depend on the table (below)
--   schola_90_stamp  sets version, created_at and updated_at
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.schola_apply_extra()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  patch jsonb;
  base jsonb;
  unset_keys text[];
begin
  base := case when tg_op = 'UPDATE' then coalesce(old.extra, '{}'::jsonb) else '{}'::jsonb end;
  if new.extra is null then
    new.extra := base;
  elsif jsonb_typeof(new.extra) <> 'object' then
    raise exception 'extra must be a JSON object' using errcode = '22023';
  elsif new.extra ? '$patch' then
    patch := new.extra;
    unset_keys := case when jsonb_typeof(patch -> 'unset') = 'array'
      then array(select jsonb_array_elements_text(patch -> 'unset')) else '{}'::text[] end;
    new.extra := (base - unset_keys)
      || case when jsonb_typeof(patch -> 'set') = 'object' then patch -> 'set' else '{}'::jsonb end;
  end if;
  return new;
end;
$$;

create or replace function public.schola_stamp()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  now_ms timestamptz := date_trunc('milliseconds', now());
begin
  if public.schola_raw_write() then
    if not public.schola_may_raw_write() then
      raise exception 'Only an administrator can restore or copy data into Schola. Nothing was saved.'
        using errcode = '42501';
    end if;
    return new;  -- keep version and timestamps exactly as given
  end if;
  if tg_op = 'INSERT' then
    new.version := 1;
    new.created_at := now_ms;
    new.updated_at := now_ms;
    new.extra := new.extra - 'created_at' - 'updated_at';
  else
    new.id := old.id;
    new.version := old.version + 1;
    new.created_at := old.created_at;
    new.updated_at := greatest(now_ms, old.updated_at + interval '1 millisecond');
    new.extra := new.extra - 'updated_at' - 'created_at';
    if old.extra ? 'created_at' then
      new.extra := new.extra || jsonb_build_object('created_at', old.extra -> 'created_at');
    end if;
  end if;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'settings', 'app_users', 'terms', 'series', 'presenters', 'hosts', 'venues', 'attachments',
    'offerings', 'people', 'registrations', 'enrollments', 'batches', 'payments', 'expenses',
    'sessions', 'attendance', 'messages', 'audit'
  ] loop
    execute format('create trigger schola_00_extra before insert or update on public.%I for each row execute function public.schola_apply_extra()', t);
    execute format('create trigger schola_90_stamp before insert or update on public.%I for each row execute function public.schola_stamp()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, public', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
end;
$$;

-- Settings: parts of the settings belong to other jobs (policy pages to the
-- catalog editor, the weekly email to publicity, the current term to the
-- program chair). Everything else needs settings.manage.
create or replace function public.schola_guard_settings()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  f text;
  ok boolean;
begin
  if not public.schola_is_end_user() or public.schola_raw_write() or public.schola_has_permission('settings.manage') then
    return new;
  end if;
  foreach f in array public.schola_changed_fields(to_jsonb(old), to_jsonb(new)) loop
    ok := case
      when f = 'policies' then public.schola_has_permission('catalog.edit')
      when f = 'communications' then public.schola_has_permission('communications.send') or public.schola_has_permission('publicity.edit')
      when f in ('current_term_id', 'term_system') then public.schola_has_permission('terms.edit')
      when f in ('offering_kinds', 'categories') then public.schola_has_permission('offerings.edit')
      else false
    end;
    if not ok then
      raise exception 'Your account is not allowed to change this part of the settings (%). Nothing was saved.', f
        using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;
create trigger schola_10_guard before update on public.settings
  for each row execute function public.schola_guard_settings();

-- Offerings: the catalog editor may change catalog text and pictures only.
create or replace function public.schola_guard_offerings()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  f text;
begin
  if not public.schola_is_end_user() or public.schola_raw_write() or public.schola_has_permission('offerings.edit') then
    return new;
  end if;
  foreach f in array public.schola_changed_fields(to_jsonb(old), to_jsonb(new)) loop
    if not (public.schola_has_permission('catalog.edit') and f in (
      'subtitle', 'description', 'catalog_blurb', 'image_url', 'image_attachment_id', 'image_credit',
      'catalog_order', 'featured'
    )) then
      raise exception 'Your account may change only the catalog text and pictures of an offering (not %). Nothing was saved.', f
        using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;
create trigger schola_10_guard before update on public.offerings
  for each row execute function public.schola_guard_offerings();

-- App users: the sign-in link is set only by claim_first_admin() and the
-- admin-users Edge Function; people without users.manage may change only their
-- own display name and last sign-in time.
create or replace function public.schola_guard_app_users()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  f text;
begin
  if not public.schola_is_end_user() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.auth_user_id is not null then
      raise exception 'Accounts are linked to sign-in logins only by Schola''s invitation function.' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.auth_user_id is distinct from old.auth_user_id then
    raise exception 'Accounts are linked to sign-in logins only by Schola''s invitation function.' using errcode = '42501';
  end if;
  if public.schola_raw_write() or public.schola_has_permission('users.manage') then
    return new;
  end if;
  foreach f in array public.schola_changed_fields(to_jsonb(old), to_jsonb(new)) loop
    if f not in ('display_name', 'last_sign_in_at') then
      raise exception 'Only an administrator can change accounts and roles. Nothing was saved.' using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;
create trigger schola_10_guard before insert or update on public.app_users
  for each row execute function public.schola_guard_app_users();

-- Payments recorded at the door: remember who recorded them, so that a door
-- volunteer (who may record payments but not see the payment list) sees their own.
create or replace function public.schola_default_recorder()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.recorded_by_user_id is null and not (new.extra ? 'recorded_by_user_id')
     and public.schola_is_end_user() and not public.schola_raw_write() then
    new.recorded_by_user_id := public.schola_current_user_id();
  end if;
  return new;
end;
$$;
create trigger schola_10_recorder before insert on public.payments
  for each row execute function public.schola_default_recorder();

-- Enrollments: capacity and "no double enrollment" hold for every way of
-- writing (staff screens, the public function), not only for the public
-- function. The offering row is locked, so two writers cannot both take the
-- last place. Restores (raw writes) keep the data as it was.
create or replace function public.schola_guard_enrollment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  cap integer;
  taken integer;
begin
  if public.schola_raw_write() then
    return new;
  end if;
  if new.status is distinct from 'cancelled' and new.offering_id is not null and new.person_id is not null
     and (tg_op = 'INSERT'
          or old.status is not distinct from 'cancelled'
          or old.offering_id is distinct from new.offering_id
          or old.person_id is distinct from new.person_id
          or (new.status = 'enrolled' and old.status is distinct from 'enrolled')) then
    select o.capacity into cap from public.offerings o where o.id = new.offering_id for update;
    if exists (
      select 1 from public.enrollments e
      where e.offering_id = new.offering_id and e.person_id = new.person_id
        and e.status is distinct from 'cancelled' and e.id <> new.id
    ) then
      raise exception 'This person already has a place (or a waitlist place) in this offering. Nothing was saved.'
        using errcode = 'SCH04';
    end if;
    if new.status = 'enrolled' and cap is not null
       and (tg_op = 'INSERT' or old.status is distinct from 'enrolled' or old.offering_id is distinct from new.offering_id) then
      select count(*) into taken from public.enrollments e
      where e.offering_id = new.offering_id and e.status = 'enrolled' and e.id <> new.id;
      if taken >= cap then
        raise exception 'This offering is full. Nothing was saved. Use the waitlist, or raise the capacity on the Offerings screen.'
          using errcode = 'SCH03';
      end if;
    end if;
  end if;
  return new;
end;
$$;
create trigger schola_10_guard before insert or update on public.enrollments
  for each row execute function public.schola_guard_enrollment();

-- Never leave Schola without an active administrator who can sign in.
create or replace function public.schola_keep_an_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.active is true and jsonb_typeof(old.roles) = 'array' and old.roles ? 'admin' and old.auth_user_id is not null
     and not exists (
       select 1 from public.app_users u
       where u.active is true and jsonb_typeof(u.roles) = 'array' and u.roles ? 'admin' and u.auth_user_id is not null
     ) then
    raise exception 'Schola needs at least one active administrator who can sign in. This change would leave none, so nothing was changed. Make someone else an administrator first.'
      using errcode = 'SCH01';
  end if;
  return null;
end;
$$;
create trigger schola_keep_an_admin after update or delete on public.app_users
  for each row execute function public.schola_keep_an_admin();

-- ─────────────────────────────────────────────────────────────────────────────
-- Row-level security policies. A permission like 'people.view' means: the
-- caller's app_users row is active and one of its roles grants it.
-- ─────────────────────────────────────────────────────────────────────────────

-- settings
create policy "Staff read the settings" on public.settings for select to authenticated
  using ((select public.schola_is_active_user()));
create policy "settings.manage adds the settings" on public.settings for insert to authenticated
  with check ((select public.schola_has_permission('settings.manage')));
create policy "Settings are changed by their editors" on public.settings for update to authenticated
  using ((select public.schola_has_permission('settings.manage')) or (select public.schola_has_permission('catalog.edit'))
      or (select public.schola_has_permission('communications.send')) or (select public.schola_has_permission('publicity.edit'))
      or (select public.schola_has_permission('terms.edit')) or (select public.schola_has_permission('offerings.edit')));
create policy "settings.manage removes the settings" on public.settings for delete to authenticated
  using ((select public.schola_has_permission('settings.manage')));

-- app_users
create policy "Users see themselves; users.manage and audit.view see everyone" on public.app_users for select to authenticated
  using (auth_user_id = (select auth.uid())
      or (select public.schola_has_permission('users.manage')) or (select public.schola_has_permission('audit.view')));
create policy "users.manage adds accounts" on public.app_users for insert to authenticated
  with check ((select public.schola_has_permission('users.manage')));
create policy "users.manage changes accounts; users change their own name" on public.app_users for update to authenticated
  using ((select public.schola_has_permission('users.manage')) or (auth_user_id = (select auth.uid()) and active is true))
  with check ((select public.schola_has_permission('users.manage')) or auth_user_id = (select auth.uid()));
create policy "users.manage removes accounts" on public.app_users for delete to authenticated
  using ((select public.schola_has_permission('users.manage')));

-- terms, series, hosts, venues, attachments: everyone who sees offerings sees these
create policy "Staff read terms" on public.terms for select to authenticated
  using ((select public.schola_has_permission('offerings.view')) or (select public.schola_has_scoped_permission('offerings.view')));
create policy "terms.edit adds terms" on public.terms for insert to authenticated
  with check ((select public.schola_has_permission('terms.edit')));
create policy "terms.edit changes terms" on public.terms for update to authenticated
  using ((select public.schola_has_permission('terms.edit')));
create policy "terms.edit removes terms" on public.terms for delete to authenticated
  using ((select public.schola_has_permission('terms.edit')));

create policy "Staff read numbering series" on public.series for select to authenticated
  using ((select public.schola_has_permission('offerings.view')) or (select public.schola_has_scoped_permission('offerings.view')));
create policy "offerings.edit or terms.edit add series" on public.series for insert to authenticated
  with check ((select public.schola_has_permission('offerings.edit')) or (select public.schola_has_permission('terms.edit')));
create policy "offerings.edit or terms.edit change series" on public.series for update to authenticated
  using ((select public.schola_has_permission('offerings.edit')) or (select public.schola_has_permission('terms.edit')));
create policy "offerings.edit or terms.edit remove series" on public.series for delete to authenticated
  using ((select public.schola_has_permission('offerings.edit')) or (select public.schola_has_permission('terms.edit')));

create policy "Staff read hosts" on public.hosts for select to authenticated
  using ((select public.schola_has_permission('offerings.view')) or (select public.schola_has_scoped_permission('offerings.view')));
create policy "hosts.edit adds hosts" on public.hosts for insert to authenticated
  with check ((select public.schola_has_permission('hosts.edit')));
create policy "hosts.edit changes hosts" on public.hosts for update to authenticated
  using ((select public.schola_has_permission('hosts.edit')));
create policy "hosts.edit removes hosts" on public.hosts for delete to authenticated
  using ((select public.schola_has_permission('hosts.edit')));

create policy "Staff read venues" on public.venues for select to authenticated
  using ((select public.schola_has_permission('offerings.view')) or (select public.schola_has_scoped_permission('offerings.view')));
create policy "venues.edit adds venues" on public.venues for insert to authenticated
  with check ((select public.schola_has_permission('venues.edit')));
create policy "venues.edit changes venues" on public.venues for update to authenticated
  using ((select public.schola_has_permission('venues.edit')));
create policy "venues.edit removes venues" on public.venues for delete to authenticated
  using ((select public.schola_has_permission('venues.edit')));

create or replace function public.schola_can_edit_attachments()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.schola_has_permission('offerings.edit') or public.schola_has_permission('catalog.edit')
      or public.schola_has_permission('catalog.cover.edit') or public.schola_has_permission('presenters.edit')
      or public.schola_has_permission('publicity.edit') or public.schola_has_permission('settings.manage')
$$;

create policy "Staff read attachment details" on public.attachments for select to authenticated
  using ((select public.schola_has_permission('offerings.view')) or (select public.schola_has_scoped_permission('offerings.view')));
create policy "Editors add attachments" on public.attachments for insert to authenticated
  with check ((select public.schola_can_edit_attachments()));
create policy "Editors change attachments" on public.attachments for update to authenticated
  using ((select public.schola_can_edit_attachments()));
create policy "Editors remove attachments" on public.attachments for delete to authenticated
  using ((select public.schola_can_edit_attachments()));

-- presenters: presenters (scoped) see only their own record
create policy "Staff read presenters; presenters read their own record" on public.presenters for select to authenticated
  using ((select public.schola_has_permission('offerings.view'))
      or ((select public.schola_has_scoped_permission('offerings.view')) and id = (select public.schola_my_presenter_id())));
create policy "presenters.edit adds presenters" on public.presenters for insert to authenticated
  with check ((select public.schola_has_permission('presenters.edit')));
create policy "presenters.edit changes presenters" on public.presenters for update to authenticated
  using ((select public.schola_has_permission('presenters.edit')));
create policy "presenters.edit removes presenters" on public.presenters for delete to authenticated
  using ((select public.schola_has_permission('presenters.edit')));

-- offerings: presenters (scoped) see only their own offerings
create policy "Staff read offerings; presenters read their own" on public.offerings for select to authenticated
  using ((select public.schola_has_permission('offerings.view'))
      or ((select public.schola_has_scoped_permission('offerings.view'))
          and jsonb_typeof(presenter_ids) = 'array' and presenter_ids ? (select public.schola_my_presenter_id())::text));
create policy "offerings.edit adds offerings" on public.offerings for insert to authenticated
  with check ((select public.schola_has_permission('offerings.edit')));
create policy "offerings.edit or catalog.edit changes offerings" on public.offerings for update to authenticated
  using ((select public.schola_has_permission('offerings.edit')) or (select public.schola_has_permission('catalog.edit')));
create policy "offerings.edit removes offerings" on public.offerings for delete to authenticated
  using ((select public.schola_has_permission('offerings.edit')));

-- people: the table itself only for people.viewContact; everyone else with
-- people.view or rosters.view reads people_visible (below), without contact details.
create policy "people.viewContact reads people" on public.people for select to authenticated
  using ((select public.schola_has_permission('people.viewContact')));
create policy "people.edit adds people" on public.people for insert to authenticated
  with check ((select public.schola_has_permission('people.edit')));
create policy "people.edit changes people" on public.people for update to authenticated
  using ((select public.schola_has_permission('people.edit')));
create policy "people.edit removes people" on public.people for delete to authenticated
  using ((select public.schola_has_permission('people.edit')));

-- registrations
create policy "registrations.view reads registrations" on public.registrations for select to authenticated
  using ((select public.schola_has_permission('registrations.view')));
create policy "registrations.enter adds registrations" on public.registrations for insert to authenticated
  with check ((select public.schola_has_permission('registrations.enter')) or (select public.schola_has_permission('registrations.edit')));
create policy "registrations.edit or .enter change registrations" on public.registrations for update to authenticated
  using ((select public.schola_has_permission('registrations.edit')) or (select public.schola_has_permission('registrations.enter')));
create policy "registrations.edit removes registrations" on public.registrations for delete to authenticated
  using ((select public.schola_has_permission('registrations.edit')));

-- enrollments: rosters; presenters see the rosters of their own offerings
create policy "Registrations and rosters read enrollments" on public.enrollments for select to authenticated
  using ((select public.schola_has_permission('registrations.view')) or (select public.schola_has_permission('rosters.view'))
      or ((select public.schola_has_scoped_permission('rosters.view')) and public.schola_is_own_offering(offering_id)));
create policy "registrations.enter adds enrollments" on public.enrollments for insert to authenticated
  with check ((select public.schola_has_permission('registrations.enter')) or (select public.schola_has_permission('registrations.edit')));
create policy "registrations.edit or .enter change enrollments" on public.enrollments for update to authenticated
  using ((select public.schola_has_permission('registrations.edit')) or (select public.schola_has_permission('registrations.enter')));
create policy "registrations.edit removes enrollments" on public.enrollments for delete to authenticated
  using ((select public.schola_has_permission('registrations.edit')));

-- batches
create policy "payments.view reads deposit batches" on public.batches for select to authenticated
  using ((select public.schola_has_permission('payments.view')) or (select public.schola_has_permission('batches.manage')));
create policy "batches.manage adds batches" on public.batches for insert to authenticated
  with check ((select public.schola_has_permission('batches.manage')));
create policy "batches.manage changes batches" on public.batches for update to authenticated
  using ((select public.schola_has_permission('batches.manage')));
create policy "batches.manage removes batches" on public.batches for delete to authenticated
  using ((select public.schola_has_permission('batches.manage')));

-- payments: door volunteers record payments and see only the ones they recorded
create policy "payments.view reads payments; recorders read their own" on public.payments for select to authenticated
  using ((select public.schola_has_permission('payments.view'))
      or (recorded_by_user_id is not null and recorded_by_user_id = (select public.schola_current_user_id())));
create policy "payments.record adds payments" on public.payments for insert to authenticated
  with check ((select public.schola_has_permission('payments.record'))
      and ((select public.schola_has_permission('payments.view')) or recorded_by_user_id = (select public.schola_current_user_id())));
create policy "payments.record or batches.manage change payments" on public.payments for update to authenticated
  using ((select public.schola_has_permission('payments.view'))
      and ((select public.schola_has_permission('payments.record')) or (select public.schola_has_permission('batches.manage'))));
create policy "payments.record removes payments" on public.payments for delete to authenticated
  using ((select public.schola_has_permission('payments.view')) and (select public.schola_has_permission('payments.record')));

-- expenses
create policy "expenses.view reads expenses" on public.expenses for select to authenticated
  using ((select public.schola_has_permission('expenses.view')));
create policy "expenses.edit adds expenses" on public.expenses for insert to authenticated
  with check ((select public.schola_has_permission('expenses.edit')));
create policy "expenses.edit changes expenses" on public.expenses for update to authenticated
  using ((select public.schola_has_permission('expenses.edit')));
create policy "expenses.edit removes expenses" on public.expenses for delete to authenticated
  using ((select public.schola_has_permission('expenses.edit')));

-- sessions and attendance: rosters and attendance; presenters only for their own offerings
create policy "Rosters read meetings" on public.sessions for select to authenticated
  using ((select public.schola_has_permission('rosters.view')) or (select public.schola_has_permission('attendance.record'))
      or (((select public.schola_has_scoped_permission('rosters.view')) or (select public.schola_has_scoped_permission('attendance.record')))
          and public.schola_is_own_offering(offering_id)));
create policy "attendance.record adds meetings" on public.sessions for insert to authenticated
  with check ((select public.schola_has_permission('attendance.record'))
      or ((select public.schola_has_scoped_permission('attendance.record')) and public.schola_is_own_offering(offering_id)));
create policy "attendance.record changes meetings" on public.sessions for update to authenticated
  using ((select public.schola_has_permission('attendance.record'))
      or ((select public.schola_has_scoped_permission('attendance.record')) and public.schola_is_own_offering(offering_id)))
  with check ((select public.schola_has_permission('attendance.record'))
      or ((select public.schola_has_scoped_permission('attendance.record')) and public.schola_is_own_offering(offering_id)));
create policy "attendance.record removes meetings" on public.sessions for delete to authenticated
  using ((select public.schola_has_permission('attendance.record'))
      or ((select public.schola_has_scoped_permission('attendance.record')) and public.schola_is_own_offering(offering_id)));

create policy "Rosters read attendance" on public.attendance for select to authenticated
  using ((select public.schola_has_permission('rosters.view')) or (select public.schola_has_permission('attendance.record'))
      or (((select public.schola_has_scoped_permission('rosters.view')) or (select public.schola_has_scoped_permission('attendance.record')))
          and public.schola_is_own_offering(offering_id)));
create policy "attendance.record adds attendance" on public.attendance for insert to authenticated
  with check ((select public.schola_has_permission('attendance.record'))
      or ((select public.schola_has_scoped_permission('attendance.record')) and public.schola_is_own_offering(offering_id)));
create policy "attendance.record changes attendance" on public.attendance for update to authenticated
  using ((select public.schola_has_permission('attendance.record'))
      or ((select public.schola_has_scoped_permission('attendance.record')) and public.schola_is_own_offering(offering_id)))
  with check ((select public.schola_has_permission('attendance.record'))
      or ((select public.schola_has_scoped_permission('attendance.record')) and public.schola_is_own_offering(offering_id)));
create policy "attendance.record removes attendance" on public.attendance for delete to authenticated
  using ((select public.schola_has_permission('attendance.record'))
      or ((select public.schola_has_scoped_permission('attendance.record')) and public.schola_is_own_offering(offering_id)));

-- messages
create policy "Senders and reports read messages" on public.messages for select to authenticated
  using ((select public.schola_has_permission('communications.send')) or (select public.schola_has_permission('reports.view')));
create policy "communications.send adds messages" on public.messages for insert to authenticated
  with check ((select public.schola_has_permission('communications.send')));
create policy "communications.send changes messages" on public.messages for update to authenticated
  using ((select public.schola_has_permission('communications.send')));
create policy "communications.send removes messages" on public.messages for delete to authenticated
  using ((select public.schola_has_permission('communications.send')));

-- audit: anyone signed in adds entries about themselves; audit.view reads all;
-- nobody changes or removes entries, except an administrator restoring a backup.
create policy "audit.view reads the audit trail; users read their own entries" on public.audit for select to authenticated
  using ((select public.schola_has_permission('audit.view'))
      or (user_id is not null and user_id = (select public.schola_current_user_id())));
create policy "Staff add audit entries about themselves" on public.audit for insert to authenticated
  with check ((user_id is not null and user_id = (select public.schola_current_user_id()))
      or ((select public.schola_raw_write()) and (select public.schola_may_raw_write())));
create policy "Only a restore replaces audit entries" on public.audit for update to authenticated
  using ((select public.schola_raw_write()) and (select public.schola_may_raw_write()));
create policy "Only a restore removes audit entries" on public.audit for delete to authenticated
  using ((select public.schola_raw_write()) and (select public.schola_may_raw_write()));

-- ─────────────────────────────────────────────────────────────────────────────
-- people_visible: what the app reads people from.
--
-- people.viewContact: every column.
-- people.view without people.viewContact (treasurer, publicity, reports):
--   names, member status and non-sensitive custom fields; email, phone,
--   address, birth date, emergency contact, accessibility needs, notes and
--   sensitive custom fields are blank.
-- rosters.view without people.view (door volunteers; presenters for their own
--   offerings): the same, and only people with a place in those offerings.
--
-- This view runs with its owner's rights (it filters rows itself), which is
-- why Supabase's security advisor lists it as a "security definer view".
-- ─────────────────────────────────────────────────────────────────────────────

create or replace view public.people_visible with (security_barrier = true) as
with access as (
  select
    public.schola_has_permission('people.viewContact') as contact,
    public.schola_has_permission('people.view') as view_all,
    public.schola_has_permission('rosters.view') as rosters_all,
    public.schola_has_scoped_permission('rosters.view') as rosters_own,
    public.schola_my_presenter_id() as presenter_id,
    coalesce((
      select array_agg(f ->> 'key')
      from public.settings s, jsonb_array_elements(case when jsonb_typeof(s.custom_fields) = 'array' then s.custom_fields else '[]'::jsonb end) f
      where f ->> 'entity' = 'person' and f -> 'sensitive' = 'true'::jsonb
    ), '{}'::text[]) as sensitive_keys
)
select
  p.id, p.version, p.created_at, p.updated_at,
  p.first_name, p.last_name,
  case when a.contact then p.email end as email,
  case when a.contact then p.phone end as phone,
  case when a.contact then p.street end as street,
  case when a.contact then p.city end as city,
  case when a.contact then p.state end as state,
  case when a.contact then p.zip end as zip,
  case when a.contact then p.birth_date end as birth_date,
  p.member_status, p.member_since,
  case when a.contact then p.emergency_contact_name end as emergency_contact_name,
  case when a.contact then p.emergency_contact_phone end as emergency_contact_phone,
  case when a.contact then p.accessibility_needs end as accessibility_needs,
  p.contact_prefs, p.how_heard,
  case when a.contact then p.notes end as notes,
  p.merged_into_id,
  p.not_duplicate_of_ids,
  case when a.contact or jsonb_typeof(p.custom) <> 'object' then p.custom else p.custom - a.sensitive_keys end as custom,
  case when a.contact then p.extra else (
    select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
    from jsonb_each(p.extra) e
    where e.key not like '+%'
      and e.key not in ('email', 'phone', 'street', 'city', 'state', 'zip', 'birth_date', 'emergency_contact_name',
                        'emergency_contact_phone', 'accessibility_needs', 'notes', 'custom')
  ) end as extra
from public.people p
cross join access a
where a.contact or a.view_all
   or (a.rosters_all and exists (
         select 1 from public.enrollments e where e.person_id = p.id and e.status is distinct from 'cancelled'))
   or (a.rosters_own and exists (
         select 1 from public.enrollments e
         join public.offerings o on o.id = e.offering_id
         where e.person_id = p.id and e.status is distinct from 'cancelled'
           and jsonb_typeof(o.presenter_ids) = 'array' and o.presenter_ids ? a.presenter_id::text));

revoke all on table public.people_visible from anon, public;
grant select on table public.people_visible to authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- The first administrator
-- ─────────────────────────────────────────────────────────────────────────────

-- Makes the signed-in account Schola's administrator, only while Schola has no
-- active administrator who can sign in. Returns the app_users id.
create or replace function public.claim_first_admin(display_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  account_email text;
  name text := left(btrim(coalesce(display_name, '')), 200);
  user_id uuid;
begin
  if uid is null then
    raise exception 'Please sign in first.' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('schola:claim_first_admin'));
  -- Asked again by the same login (for example twice at once by the app): the answer is the same.
  select u.id into user_id from public.app_users u
    where u.auth_user_id = uid and u.active is true and jsonb_typeof(u.roles) = 'array' and u.roles ? 'admin';
  if user_id is not null then
    return user_id;
  end if;
  if exists (
    select 1 from public.app_users u
    where u.active is true and jsonb_typeof(u.roles) = 'array' and u.roles ? 'admin' and u.auth_user_id is not null
  ) then
    raise exception 'Schola already has an administrator. Ask them to add you on the Users screen.' using errcode = 'SCH05';
  end if;
  select u.email into account_email from auth.users u where u.id = uid;
  if name = '' then
    name := coalesce(account_email, 'Administrator');
  end if;
  -- This account's own row (for example one that was turned off).
  update public.app_users u
    set roles = case when jsonb_typeof(u.roles) = 'array' and u.roles ? 'admin' then u.roles
                     when jsonb_typeof(u.roles) = 'array' then u.roles || '["admin"]'::jsonb
                     else '["admin"]'::jsonb end,
        active = true, display_name = name, last_sign_in_at = now()
    where u.auth_user_id = uid
    returning u.id into user_id;
  if user_id is null and account_email is not null then
    -- A row with this email address and no login yet (e.g. from a restored backup).
    update public.app_users u
      set roles = case when jsonb_typeof(u.roles) = 'array' and u.roles ? 'admin' then u.roles
                       when jsonb_typeof(u.roles) = 'array' then u.roles || '["admin"]'::jsonb
                       else '["admin"]'::jsonb end,
          active = true, display_name = name, last_sign_in_at = now(), auth_user_id = uid
      where u.id = (
        select x.id from public.app_users x
        where x.auth_user_id is null and lower(x.email) = lower(account_email)
        order by x.created_at, x.id
        limit 1
      )
      returning u.id into user_id;
  end if;
  if user_id is null then
    insert into public.app_users (email, display_name, roles, active, presenter_id, last_sign_in_at, auth_user_id)
    values (coalesce(account_email, ''), name, '["admin"]'::jsonb, true, null, now(), uid)
    returning id into user_id;
  end if;
  return user_id;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Who may call which helper
-- ─────────────────────────────────────────────────────────────────────────────

revoke execute on function
  public.schola_raw_write(), public.schola_jwt_role(), public.schola_is_end_user(),
  public.schola_current_user_id(), public.schola_is_active_user(), public.schola_has_permission(text),
  public.schola_has_scoped_permission(text), public.schola_my_permissions(), public.schola_my_presenter_id(),
  public.schola_is_own_offering(uuid), public.schola_may_raw_write(), public.schola_changed_fields(jsonb, jsonb),
  public.schola_can_edit_attachments(), public.claim_first_admin(text),
  public.schola_apply_extra(), public.schola_stamp(), public.schola_guard_settings(), public.schola_guard_offerings(),
  public.schola_guard_app_users(), public.schola_default_recorder(), public.schola_guard_enrollment(),
  public.schola_keep_an_admin()
from public, anon;

grant execute on function
  public.schola_raw_write(), public.schola_jwt_role(), public.schola_is_end_user(),
  public.schola_current_user_id(), public.schola_is_active_user(), public.schola_has_permission(text),
  public.schola_has_scoped_permission(text), public.schola_my_permissions(), public.schola_my_presenter_id(),
  public.schola_is_own_offering(uuid), public.schola_may_raw_write(), public.schola_changed_fields(jsonb, jsonb),
  public.schola_can_edit_attachments(), public.claim_first_admin(text)
to authenticated, service_role;
