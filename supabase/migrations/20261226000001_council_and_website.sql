-- Schola 2 on Supabase: the council's work and the school's website (December 2026).
--
-- New tables: bookings (the booking grid), documents (the council's records),
-- awards (award applications) and videos (recordings for the website). New
-- columns for the website pages, officers and committees, funds and budget,
-- room setups, poster approval, donor thank-yous, vouchers, meetings called
-- off, and the council's approval of each account. The new permissions are in
-- the *_role_permissions.sql file that follows.
--
-- A project set up before this file existed: run supabase/updates/
-- schola-update-2.sql once (it holds this file and the next one).

-- ─────────────────────────────────────────────────────────────────────────────
-- New columns
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.settings add column site_pages jsonb;
alter table public.settings add column positions jsonb;
alter table public.settings add column finance jsonb;
alter table public.settings add column awards_program jsonb;
alter table public.app_users add column access_approval jsonb;
alter table public.offerings add column setup jsonb;
alter table public.offerings add column poster jsonb;
alter table public.payments add column fund text collate "C";
alter table public.payments add column thanked_on date;
alter table public.payments add column thanked_by text collate "C";
alter table public.expenses add column fund text collate "C";
alter table public.expenses add column voucher_date date;
alter table public.expenses add column voucher_number text collate "C";
alter table public.sessions add column called_off_reason text collate "C";

-- ─────────────────────────────────────────────────────────────────────────────
-- New tables, in the same form as the others (part 1)
-- ─────────────────────────────────────────────────────────────────────────────

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  term_id uuid,
  title text collate "C",
  kind text collate "C",
  category text collate "C",
  booking_date date,
  start_time text collate "C",
  end_time text collate "C",
  venue_id uuid,
  presenter_id uuid,
  presenter_name text collate "C",
  presenter_email text collate "C",
  presenter_phone text collate "C",
  abstract text collate "C",
  bio text collate "C",
  honorarium_cents bigint,
  honorarium_authorized_on date,
  honorarium_authorized_by text collate "C",
  host_id uuid,
  notes text collate "C",
  booked_by_user_id uuid,
  booked_by_name text collate "C",
  status text collate "C",
  decided_on date,
  decided_by text collate "C",
  decision_note text collate "C",
  offering_id uuid,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.bookings is 'Schola: the booking grid - presenters and dates being arranged.';

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  title text collate "C",
  kind text collate "C",
  document_date date,
  body text collate "C",
  link text collate "C",
  kept_at text collate "C",
  status text collate "C",
  extra jsonb not null default '{}'::jsonb
);
comment on table public.documents is 'Schola: records of the school''s council (minutes, agendas, bylaws...). Staff only.';

create table public.awards (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  award_year integer,
  applicant_name text collate "C",
  email text collate "C",
  phone text collate "C",
  affiliation text collate "C",
  college text collate "C",
  program text collate "C",
  statement text collate "C",
  interview_notes text collate "C",
  status text collate "C",
  amount_cents bigint,
  approved_on date,
  payouts jsonb,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.awards is 'Schola: applications for the school''s yearly awards. Private to the awards committee.';

create table public.videos (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  title text collate "C",
  presenter_name text collate "C",
  description text collate "C",
  url text collate "C",
  recorded_on date,
  offering_id uuid,
  term_id uuid,
  permission_on_file boolean,
  published boolean,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.videos is 'Schola: recordings for the website''s video library.';

create index bookings_term_idx on public.bookings (term_id);
create index bookings_date_idx on public.bookings (booking_date);
create index bookings_booked_by_idx on public.bookings (booked_by_user_id);
create index bookings_offering_idx on public.bookings (offering_id);
create index documents_date_idx on public.documents (document_date);
create index awards_year_idx on public.awards (award_year);
create index videos_offering_idx on public.videos (offering_id);
create index videos_term_idx on public.videos (term_id);

do $$
declare
  t text;
begin
  foreach t in array array['bookings', 'documents', 'awards', 'videos'] loop
    execute format('create trigger schola_00_extra before insert or update on public.%I for each row execute function public.schola_apply_extra()', t);
    execute format('create trigger schola_90_stamp before insert or update on public.%I for each row execute function public.schola_stamp()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon, public', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
    -- Live updates, as in part 5.
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime' and not puballtables)
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Bookings: committee members enter and change their own; only the program
-- chair (bookings.decide) reserves dates, authorizes pay and accepts.
-- ─────────────────────────────────────────────────────────────────────────────

create policy "bookings.view reads the booking grid" on public.bookings for select to authenticated
  using ((select public.schola_has_permission('bookings.view')));
create policy "bookings.propose adds bookings of one's own" on public.bookings for insert to authenticated
  with check ((select public.schola_has_permission('bookings.decide'))
      or ((select public.schola_has_permission('bookings.propose')) and booked_by_user_id = (select public.schola_current_user_id())));
create policy "bookings.decide changes bookings; members change their own" on public.bookings for update to authenticated
  using ((select public.schola_has_permission('bookings.decide'))
      or ((select public.schola_has_permission('bookings.propose')) and booked_by_user_id = (select public.schola_current_user_id())))
  with check ((select public.schola_has_permission('bookings.decide'))
      or ((select public.schola_has_permission('bookings.propose')) and booked_by_user_id = (select public.schola_current_user_id())));
create policy "bookings.decide removes bookings" on public.bookings for delete to authenticated
  using ((select public.schola_has_permission('bookings.decide')));

create or replace function public.schola_guard_bookings()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  changed text[];
  f text;
begin
  if not public.schola_is_end_user() or public.schola_raw_write() or public.schola_has_permission('bookings.decide') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.status is distinct from 'proposed' or new.honorarium_authorized_on is not null or new.honorarium_authorized_by is not null
       or new.decided_on is not null or new.decided_by is not null or new.decision_note is not null or new.offering_id is not null
       or new.extra <> '{}'::jsonb then
      raise exception 'Only the program chair can reserve a date, authorize presenter pay or accept a booking. Nothing was saved.' using errcode = '42501';
    end if;
    return new;
  end if;
  if old.status = 'accepted' then
    raise exception 'This booking has been accepted, so only the program chair can change it. Nothing was saved.' using errcode = '42501';
  end if;
  changed := public.schola_changed_fields(to_jsonb(old), to_jsonb(new));
  foreach f in array changed loop
    if f in ('term_id', 'title', 'kind', 'category', 'booking_date', 'start_time', 'end_time', 'venue_id', 'presenter_id', 'presenter_name',
             'presenter_email', 'presenter_phone', 'abstract', 'bio', 'honorarium_cents', 'host_id', 'notes') then
      continue;
    end if;
    if f = 'status' and new.status in ('proposed', 'withdrawn') then
      continue;
    end if;
    if f in ('honorarium_authorized_on', 'honorarium_authorized_by') and new.honorarium_authorized_on is null and new.honorarium_authorized_by is null then
      continue;
    end if;
    raise exception 'Only the program chair can reserve a date, authorize presenter pay or accept a booking (%). Nothing was saved.', f
      using errcode = '42501';
  end loop;
  -- What was authorized or reserved no longer holds once it changes.
  if 'honorarium_cents' = any(changed) and new.honorarium_authorized_on is not null then
    raise exception 'The presenter''s pay has changed, so it must be authorized again. Nothing was saved.' using errcode = '42501';
  end if;
  if new.status = 'tentative' and changed && array['booking_date', 'start_time', 'end_time', 'venue_id'] then
    raise exception 'The date, time or place has changed, so it must be reserved again. Nothing was saved.' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger schola_10_guard before insert or update on public.bookings
  for each row execute function public.schola_guard_bookings();

-- ─────────────────────────────────────────────────────────────────────────────
-- The council's records, awards, recordings
-- ─────────────────────────────────────────────────────────────────────────────

create policy "records.view reads the council's records" on public.documents for select to authenticated
  using ((select public.schola_has_permission('records.view')));
create policy "records.edit adds records; finance.setup files its reports" on public.documents for insert to authenticated
  with check ((select public.schola_has_permission('records.edit'))
    or (kind = 'report' and (select public.schola_has_permission('finance.setup'))));
create policy "records.edit changes records" on public.documents for update to authenticated
  using ((select public.schola_has_permission('records.edit')));
create policy "records.edit removes records" on public.documents for delete to authenticated
  using ((select public.schola_has_permission('records.edit')));

create policy "awards.view reads award applications" on public.awards for select to authenticated
  using ((select public.schola_has_permission('awards.view')));
create policy "awards.edit adds award applications" on public.awards for insert to authenticated
  with check ((select public.schola_has_permission('awards.edit')));
create policy "awards.edit changes award applications" on public.awards for update to authenticated
  using ((select public.schola_has_permission('awards.edit')));
create policy "awards.edit removes award applications" on public.awards for delete to authenticated
  using ((select public.schola_has_permission('awards.edit')));

create policy "Staff read videos" on public.videos for select to authenticated
  using ((select public.schola_has_permission('offerings.view')) or (select public.schola_has_scoped_permission('offerings.view')));
create policy "site.edit adds videos" on public.videos for insert to authenticated
  with check ((select public.schola_has_permission('site.edit')));
create policy "site.edit changes videos" on public.videos for update to authenticated
  using ((select public.schola_has_permission('site.edit')));
create policy "site.edit removes videos" on public.videos for delete to authenticated
  using ((select public.schola_has_permission('site.edit')));

-- ─────────────────────────────────────────────────────────────────────────────
-- Settings: the website, the finances and the awards belong to their editors.
-- ─────────────────────────────────────────────────────────────────────────────

drop policy "Settings are changed by their editors" on public.settings;
create policy "Settings are changed by their editors" on public.settings for update to authenticated
  using ((select public.schola_has_permission('settings.manage')) or (select public.schola_has_permission('catalog.edit'))
      or (select public.schola_has_permission('communications.send')) or (select public.schola_has_permission('publicity.edit'))
      or (select public.schola_has_permission('terms.edit')) or (select public.schola_has_permission('offerings.edit'))
      or (select public.schola_has_permission('site.edit')) or (select public.schola_has_permission('finance.setup'))
      or (select public.schola_has_permission('awards.edit')));

create or replace function public.schola_guard_settings()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  f text;
  ok boolean;
begin
  if not public.schola_is_end_user() or public.schola_raw_write() then
    return new;
  end if;
  foreach f in array public.schola_changed_fields(to_jsonb(old), to_jsonb(new)) loop
    ok := case
      -- Funds, accounts and the budget are the treasurer's, whoever else looks after the settings.
      when f = 'finance' then public.schola_has_permission('finance.setup')
      when public.schola_has_permission('settings.manage') then true
      when f = 'policies' then public.schola_has_permission('catalog.edit')
      when f = 'communications' then public.schola_has_permission('communications.send') or public.schola_has_permission('publicity.edit')
      when f in ('current_term_id', 'term_system') then public.schola_has_permission('terms.edit')
      when f in ('offering_kinds', 'categories') then public.schola_has_permission('offerings.edit')
      when f in ('site_pages', 'positions') then public.schola_has_permission('site.edit')
      when f = 'awards_program' then public.schola_has_permission('awards.edit')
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

-- ─────────────────────────────────────────────────────────────────────────────
-- Offerings: besides the catalog text (as before), room setups, and asking
-- for and giving approval of a poster.
-- ─────────────────────────────────────────────────────────────────────────────

drop policy "offerings.edit or catalog.edit changes offerings" on public.offerings;
create policy "Offerings are changed by their editors" on public.offerings for update to authenticated
  using ((select public.schola_has_permission('offerings.edit')) or (select public.schola_has_permission('catalog.edit'))
      or (select public.schola_has_permission('rooms.edit')) or (select public.schola_has_permission('publicity.edit'))
      or (select public.schola_has_permission('posters.approve')));

create or replace function public.schola_guard_offerings()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  f text;
  texts boolean;
  details boolean;
begin
  if not public.schola_is_end_user() or public.schola_raw_write() or public.schola_has_permission('offerings.edit') then
    return new;
  end if;
  texts := public.schola_has_permission('catalog.edit');
  details := texts and public.schola_has_permission('catalog.details.edit');
  foreach f in array public.schola_changed_fields(to_jsonb(old), to_jsonb(new)) loop
    if f = 'setup' and public.schola_has_permission('rooms.edit') then
      continue;
    end if;
    if f = 'poster' and (public.schola_has_permission('posters.approve')
        or (public.schola_has_permission('publicity.edit') and new.poster ->> 'status' = 'asked')) then
      continue;
    end if;
    if texts and f in (
      'title', 'subtitle', 'description', 'catalog_blurb', 'image_url', 'image_attachment_id', 'image_credit',
      'catalog_order', 'featured'
    ) then
      continue;
    end if;
    if details and f in (
      'number', 'schedule', 'capacity', 'fee_cents', 'member_fee_cents', 'door_price_cents'
    ) then
      continue;
    end if;
    if details then
      raise exception 'Your account may change only the catalog text, pictures, number, dates and times, class size and prices of an offering (not %). Nothing was saved.', f
        using errcode = '42501';
    end if;
    if texts then
      raise exception 'Your account may change only the catalog text and pictures of an offering (not %). Nothing was saved.', f
        using errcode = '42501';
    end if;
    raise exception 'Your account is not allowed to change this part of an offering (%). Nothing was saved.', f
      using errcode = '42501';
  end loop;
  return new;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Meetings called off (offerings.callOff). Publicity, whoever sends the weekly
-- email and whoever prepares the rooms see them too; the table holds dates,
-- numbers and staff notes, nothing about people.
-- ─────────────────────────────────────────────────────────────────────────────

drop policy "Rosters read meetings" on public.sessions;
create policy "Rosters, publicity, senders and room setups read meetings" on public.sessions for select to authenticated
  using ((select public.schola_has_permission('rosters.view')) or (select public.schola_has_permission('attendance.record'))
      or (select public.schola_has_permission('offerings.callOff')) or (select public.schola_has_permission('publicity.edit'))
      or (select public.schola_has_permission('communications.send')) or (select public.schola_has_permission('rooms.edit'))
      or (((select public.schola_has_scoped_permission('rosters.view')) or (select public.schola_has_scoped_permission('attendance.record')))
          and public.schola_is_own_offering(offering_id)));
drop policy "attendance.record adds meetings" on public.sessions;
create policy "attendance.record adds meetings; offerings.callOff calls off" on public.sessions for insert to authenticated
  with check ((select public.schola_has_permission('attendance.record')) or (select public.schola_has_permission('offerings.callOff'))
      or ((select public.schola_has_scoped_permission('attendance.record')) and public.schola_is_own_offering(offering_id)));
drop policy "attendance.record changes meetings" on public.sessions;
create policy "attendance.record changes meetings; offerings.callOff calls off" on public.sessions for update to authenticated
  using ((select public.schola_has_permission('attendance.record')) or (select public.schola_has_permission('offerings.callOff'))
      or ((select public.schola_has_scoped_permission('attendance.record')) and public.schola_is_own_offering(offering_id)))
  with check ((select public.schola_has_permission('attendance.record')) or (select public.schola_has_permission('offerings.callOff'))
      or ((select public.schola_has_scoped_permission('attendance.record')) and public.schola_is_own_offering(offering_id)));

-- Calling a meeting back on takes the entry away again, when it holds nothing else.
drop policy "attendance.record removes meetings" on public.sessions;
create policy "attendance.record removes meetings; offerings.callOff its own" on public.sessions for delete to authenticated
  using ((select public.schola_has_permission('attendance.record'))
      or ((select public.schola_has_permission('offerings.callOff')) and held is false and walk_in_count = 0 and coalesce(notes, '') = '')
      or ((select public.schola_has_scoped_permission('attendance.record')) and public.schola_is_own_offering(offering_id)));

create or replace function public.schola_guard_sessions()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  f text;
begin
  if not public.schola_is_end_user() or public.schola_raw_write() or public.schola_has_permission('attendance.record')
     or (public.schola_has_scoped_permission('attendance.record') and public.schola_is_own_offering(new.offering_id)) then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.held is distinct from false or coalesce(new.walk_in_count, 0) <> 0 or new.extra <> '{}'::jsonb then
      raise exception 'Your account may only call a meeting off, not record one. Nothing was saved.' using errcode = '42501';
    end if;
    return new;
  end if;
  foreach f in array public.schola_changed_fields(to_jsonb(old), to_jsonb(new)) loop
    if f not in ('held', 'called_off_reason', 'recorded_by_user_id') then
      raise exception 'Your account may only call a meeting off or back on (not change %). Nothing was saved.', f using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;
create trigger schola_10_guard before insert or update on public.sessions
  for each row execute function public.schola_guard_sessions();

-- ─────────────────────────────────────────────────────────────────────────────
-- Payments: donors.thank may note that a donor was thanked, and nothing else.
-- ─────────────────────────────────────────────────────────────────────────────

drop policy "payments.record or batches.manage change payments" on public.payments;
create policy "Payments: changed by their keepers, thanks by donors.thank" on public.payments for update to authenticated
  using ((select public.schola_has_permission('payments.view'))
      and ((select public.schola_has_permission('payments.record')) or (select public.schola_has_permission('batches.manage'))
        or (select public.schola_has_permission('donors.thank'))));

create or replace function public.schola_guard_payments()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  f text;
begin
  if not public.schola_is_end_user() or public.schola_raw_write()
     or public.schola_has_permission('payments.record') or public.schola_has_permission('batches.manage') then
    return new;
  end if;
  foreach f in array public.schola_changed_fields(to_jsonb(old), to_jsonb(new)) loop
    if f not in ('thanked_on', 'thanked_by') then
      raise exception 'Your account may only note that a donor was thanked (not change %). Nothing was saved.', f using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;
create trigger schola_10_guard before update on public.payments
  for each row execute function public.schola_guard_payments();

-- ─────────────────────────────────────────────────────────────────────────────
-- Accounts: users.approve records the council's approval of an account, and
-- nothing else; users.manage cannot approve. Someone with users.manage who is
-- not an administrator cannot change an administrator's account, make anyone an
-- administrator, or change their own roles (accountChangeProblem in
-- src/core/roles.ts). Only administrators hold storage.manage.
-- ─────────────────────────────────────────────────────────────────────────────

drop policy "Users see themselves; users.manage and audit.view see everyone" on public.app_users;
create policy "Users see themselves; account keepers and audit see everyone" on public.app_users for select to authenticated
  using (auth_user_id = (select auth.uid())
      or (select public.schola_has_permission('users.manage')) or (select public.schola_has_permission('users.approve'))
      or (select public.schola_has_permission('audit.view')));
drop policy "users.manage changes accounts; users change their own name" on public.app_users;
create policy "users.manage and users.approve; users change their own name" on public.app_users for update to authenticated
  using ((select public.schola_has_permission('users.manage')) or (select public.schola_has_permission('users.approve'))
      or (auth_user_id = (select auth.uid()) and active is true))
  with check ((select public.schola_has_permission('users.manage')) or (select public.schola_has_permission('users.approve'))
      or auth_user_id = (select auth.uid()));

drop policy "users.manage removes accounts" on public.app_users;
create policy "users.manage removes accounts; administrators only by their own" on public.app_users for delete to authenticated
  using ((select public.schola_has_permission('users.manage'))
      and ((select public.schola_has_permission('storage.manage')) or not coalesce(roles, '[]'::jsonb) ? 'admin'));

create or replace function public.schola_guard_app_users()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  f text;
  mine boolean;
  is_admin boolean;
begin
  if not public.schola_is_end_user() then
    return new;
  end if;
  is_admin := public.schola_has_permission('storage.manage');
  if tg_op = 'INSERT' then
    if not is_admin and coalesce(new.roles, '[]'::jsonb) ? 'admin' then
      raise exception 'Only an administrator can make someone an administrator. Nothing was saved.' using errcode = '42501';
    end if;
    if new.auth_user_id is not null then
      raise exception 'Accounts are linked to sign-in logins only by Schola''s invitation function.' using errcode = '42501';
    end if;
    if not public.schola_raw_write() and (new.access_approval is not null or new.extra ? 'access_approval')
       and not public.schola_has_permission('users.approve') then
      raise exception 'Your account may not approve who signs in. Nothing was saved.' using errcode = '42501';
    end if;
    return new;
  end if;
  if new.auth_user_id is distinct from old.auth_user_id then
    raise exception 'Accounts are linked to sign-in logins only by Schola''s invitation function.' using errcode = '42501';
  end if;
  if public.schola_raw_write() then
    return new;
  end if;
  mine := old.auth_user_id is not distinct from auth.uid();
  foreach f in array public.schola_changed_fields(to_jsonb(old), to_jsonb(new)) loop
    if f = 'access_approval' then
      if public.schola_has_permission('users.approve') then
        continue;
      end if;
      raise exception 'Your account may not approve who signs in. Nothing was saved.' using errcode = '42501';
    end if;
    if mine and f in ('display_name', 'last_sign_in_at') then
      continue;
    end if;
    if is_admin then
      continue;
    end if;
    if public.schola_has_permission('users.manage') then
      if coalesce(old.roles, '[]'::jsonb) ? 'admin' then
        raise exception 'Only an administrator can change an administrator''s account. Nothing was saved.' using errcode = '42501';
      end if;
      if f = 'roles' and coalesce(new.roles, '[]'::jsonb) ? 'admin' then
        raise exception 'Only an administrator can make someone an administrator. Nothing was saved.' using errcode = '42501';
      end if;
      if f in ('roles', 'extra') and mine then
        raise exception 'You cannot change your own roles. Ask an administrator. Nothing was saved.' using errcode = '42501';
      end if;
      continue;
    end if;
    raise exception 'Only an administrator can change % of an account. Nothing was saved.', f using errcode = '42501';
  end loop;
  return new;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- What the public website shows besides the offerings (PublicSite in
-- src/core/site.ts; the same rules): published pages and positions, places,
-- published recordings, meetings called off from today on, and the awards.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.public_site()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'pages', (
      select coalesce(jsonb_agg(jsonb_build_object('slug', p -> 'slug', 'title', p -> 'title', 'body', p -> 'body', 'inMenu', public.schola_js_truthy(p -> 'inMenu'))
        order by case when jsonb_typeof(p -> 'order') = 'number' then (p ->> 'order')::numeric end nulls last, i), '[]'::jsonb)
      from jsonb_array_elements(case when jsonb_typeof(s.site_pages) = 'array' then s.site_pages else '[]'::jsonb end) with ordinality as x(p, i)
      where public.schola_js_truthy(p -> 'published')
    ),
    'positions', (
      select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('title', p -> 'title', 'group', p -> 'group', 'duties', p -> 'duties',
          'holder', nullif(p ->> 'holder', ''), 'email', nullif(p ->> 'email', '')))
        order by case when jsonb_typeof(p -> 'order') = 'number' then (p ->> 'order')::numeric end nulls last, i), '[]'::jsonb)
      from jsonb_array_elements(case when jsonb_typeof(s.positions) = 'array' then s.positions else '[]'::jsonb end) with ordinality as x(p, i)
      where public.schola_js_truthy(p -> 'published')
    ),
    'venues', (
      select coalesce(jsonb_agg(jsonb_build_object('name', v.name, 'address', v.address)
          || jsonb_strip_nulls(jsonb_build_object('directions', v.directions, 'accessibilityNotes', v.notes)) order by v.name), '[]'::jsonb)
      from (
        select concat_ws(', ', nullif(x.name, ''), nullif(x.room, '')) as name,
          nullif(concat_ws(', ', nullif(btrim(x.street), ''), nullif(btrim(x.city), ''),
            nullif(btrim(concat_ws(' ', nullif(x.state, ''), nullif(x.zip, ''))), '')), '') as address,
          nullif(x.directions, '') as directions, nullif(x.accessibility_notes, '') as notes
        from public.venues x
        where x.active is true
      ) v
      where v.address is not null or v.directions is not null
    ),
    'videos', (
      select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'title', v.title, 'url', v.url,
            'recordedOn', to_char(v.recorded_on, 'YYYY-MM-DD'), 'termName', t.name)
          || jsonb_strip_nulls(jsonb_build_object('presenterName', nullif(v.presenter_name, ''), 'description', nullif(v.description, '')))
        order by v.recorded_on desc nulls last, v.title), '[]'::jsonb)
      from public.videos v
      left join public.terms t on t.id = v.term_id
      where v.published is true
    ),
    'calledOff', (
      select coalesce(jsonb_agg(jsonb_build_object('offeringId', o.id, 'number', o.number, 'title', o.title,
            'date', to_char(m.session_date, 'YYYY-MM-DD'), 'start', o.schedule -> 'start')
          || jsonb_strip_nulls(jsonb_build_object('reason', nullif(m.called_off_reason, '')))
        order by m.session_date, coalesce(o.schedule ->> 'start', ''), o.title), '[]'::jsonb)
      from public.sessions m
      join public.offerings o on o.id = m.offering_id and o.status = 'published'
      where m.held is false and to_char(m.session_date, 'YYYY-MM-DD') >= public.schola_today(s.timezone)
    ),
    'awards', case when public.schola_js_truthy(s.awards_program -> 'published') then s.awards_program end
  )
  from public.settings s
  where s.id = 'settings'
$$;

-- The version of these tables, which the app compares with what it needs.
create or replace function public.schola_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'installed', true,
    'schemaVersion', 2,
    'hasSettings', exists (select 1 from public.settings),
    'hasAdmin', exists (
      select 1 from public.app_users u
      where u.active is true and jsonb_typeof(u.roles) = 'array' and u.roles ? 'admin' and u.auth_user_id is not null)
  )
$$;

revoke execute on function
  public.schola_guard_bookings(), public.schola_guard_sessions(), public.schola_guard_payments(), public.public_site()
from public, anon, authenticated;

grant execute on function
  public.public_site()
to anon, authenticated, service_role;
