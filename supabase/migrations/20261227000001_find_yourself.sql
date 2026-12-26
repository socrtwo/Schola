-- Schola 2 on Supabase: registering by finding yourself in the school's list,
-- and the first page of the website (December 2026).
--
-- For a school whose students all live in one community: people get a student
-- ID, a cell phone, a building and a unit; the public may look for a person by
-- name, or by building and unit, choose them and register them. What a search
-- shows is limited to what lets people recognise themselves (contact details
-- are partly hidden), and the number of searches is limited.
--
-- A project set up before this file existed: run supabase/updates/
-- schola-update-3.sql once (it holds this file).

-- ─────────────────────────────────────────────────────────────────────────────
-- New columns
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.settings add column home jsonb;
alter table public.settings add column directory jsonb;
alter table public.people add column student_number text collate "C";
alter table public.people add column cell_phone text collate "C";
alter table public.people add column building text collate "C";
alter table public.people add column unit text collate "C";
-- Asked to be left out of the public search below.
alter table public.people add column unlisted boolean;

-- people_visible as before, with the new columns: everybody who may see people
-- sees the student ID; cell phone, building and unit are contact details.
create or replace view public.people_visible with (security_barrier = true) as
with access as (
  select
    public.schola_has_permission('people.viewContact') as contact,
    public.schola_has_permission('people.viewContact') or public.schola_has_permission('people.viewEmail') as email_ok,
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
  case when a.email_ok then p.email end as email,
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
      and (e.key <> 'email' or a.email_ok)
      and e.key not in ('phone', 'street', 'city', 'state', 'zip', 'birth_date', 'emergency_contact_name',
                        'emergency_contact_phone', 'accessibility_needs', 'notes', 'custom', 'cell_phone', 'building', 'unit')
  ) end as extra,
  p.student_number,
  case when a.contact then p.cell_phone end as cell_phone,
  case when a.contact then p.building end as building,
  case when a.contact then p.unit end as unit,
  p.unlisted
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

-- ─────────────────────────────────────────────────────────────────────────────
-- Settings: the first page of the website belongs to site.edit, like the other pages.
-- How people register (directory) stays with settings.manage.
-- ─────────────────────────────────────────────────────────────────────────────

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
      when f in ('site_pages', 'positions', 'home') then public.schola_has_permission('site.edit')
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
-- One person: a number given as phone or as cell phone counts the same.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.schola_same_person(a jsonb, b jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public.schola_person_name_key(a ->> 'firstName', a ->> 'lastName') <> ''
     and public.schola_person_name_key(a ->> 'firstName', a ->> 'lastName')
         = public.schola_person_name_key(b ->> 'firstName', b ->> 'lastName')
     and (
       (public.schola_normalize_email(a ->> 'email') <> ''
        and public.schola_normalize_email(a ->> 'email') = public.schola_normalize_email(b ->> 'email'))
       or (public.schola_phone_key(a ->> 'phone') <> ''
           and public.schola_phone_key(a ->> 'phone') in (public.schola_phone_key(b ->> 'phone'), public.schola_phone_key(b ->> 'cellPhone')))
       or (public.schola_phone_key(a ->> 'cellPhone') <> ''
           and public.schola_phone_key(a ->> 'cellPhone') in (public.schola_phone_key(b ->> 'phone'), public.schola_phone_key(b ->> 'cellPhone')))
     )
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Looking for a person (src/core/directory.ts; the same rules)
-- ─────────────────────────────────────────────────────────────────────────────

-- Searches and wrong answers of the last day, to limit them. `caller` is a
-- fingerprint that changes every day, never an address. Only the functions
-- below read or write this table.
create table public.lookups (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null,
  caller text not null
);
create index lookups_recent_idx on public.lookups (kind, at);
alter table public.lookups enable row level security;
revoke all on table public.lookups from anon, authenticated, public;

-- "pat@example.org" -> "p•••@e•••.org"
create or replace function public.schola_mask_email(t text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when position('@' in e) > 0 and length(e) - position('@' in reverse(e)) > 0 then
    substr(e, 1, 1) || '•••@' || substr(d, 1, 1) || '•••'
      || case when position('.' in d) > 0 and length(d) - position('.' in reverse(d)) > 0
           then substr(d, length(d) - position('.' in reverse(d)) + 1) else '' end
    end
  from (select e, substr(e, length(e) - position('@' in reverse(e)) + 2) as d
        from (select public.schola_normalize_email(t) as e) x) y
$$;

-- "(555) 555-0142" -> "•••-•••-••42", or only "on file" while the school asks for the last digits.
create or replace function public.schola_mask_phone(t text, phone_check boolean)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when k = '' then null when phone_check then 'on file' else '•••-•••-••' || right(k, 2) end
  from (select public.schola_phone_key(t) as k) x
$$;

-- "111" -> "••1"
create or replace function public.schola_mask_unit(t text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case length(u) when 0 then null when 1 then '•' else repeat('•', length(u) - 1) || right(u, 1) end
  from (select public.schola_js_trim(t) as u) x
$$;

-- What a visitor is told when something is refused.
create or replace function public.schola_refusal(code text, message text)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object('ok', false, 'kind', 'domain', 'code', code, 'message', message)
$$;

-- Why this person may not be looked at or registered from the public pages;
-- null when they may. Wrong answers to the phone question are counted.
create or replace function public.schola_person_problem(s public.settings, person_id text, phone_check text)
returns jsonb
language plpgsql
volatile
set search_path = ''
as $$
declare
  p public.people;
  digits text := regexp_replace(coalesce(phone_check, ''), '[^0-9]', '', 'g');
begin
  if not public.schola_js_truthy(s.directory -> 'enabled') then
    return public.schola_refusal('lookup-off',
      'Finding yourself in the list is turned off. Please use the registration form or contact the office.');
  end if;
  select x.* into p from public.people x
  where x.id::text = person_id and x.unlisted is not true and x.merged_into_id is null and not public.schola_js_truthy(x.extra -> 'merged_into_id');
  if not found then
    return public.schola_refusal('person-not-found', 'That person is no longer in the list. Please search again.');
  end if;
  if public.schola_js_truthy(s.directory -> 'phoneCheck') then
    if (select count(*) from public.lookups l
        where l.kind = 'phone' and l.caller = p.id::text and l.at > now() - interval '1 hour') >= 10 then
      return public.schola_refusal('too-many',
        'There were too many wrong answers for this person. Please wait an hour, or contact the office.');
    end if;
    if length(digits) <> 4
       or not (right(public.schola_phone_key(p.phone), 4) = digits or right(public.schola_phone_key(p.cell_phone), 4) = digits) then
      insert into public.lookups (kind, caller) values ('phone', p.id::text);
      return public.schola_refusal('phone-check',
        'Those are not the last four digits of a phone number we have for this person. Please check them, or contact the office.');
    end if;
  end if;
  return null;
end;
$$;

-- Everyone matching all of what was given, exactly (capitals and spaces aside).
-- Limits: 120 searches in ten minutes from one address, 2000 in an hour altogether.
create or replace function public.public_find_people(query jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  s public.settings;
  headers jsonb;
  who text;
  first_t text; last_t text; building_t text; unit_t text;
  name_key text;
  fields jsonb := '{}'::jsonb;
  message text;
begin
  select * into s from public.settings where id = 'settings';
  if not found then
    return public.schola_refusal('not-set-up', 'Registration is not available yet: the school has not been set up.');
  end if;
  if not public.schola_js_truthy(s.directory -> 'enabled') then
    return public.schola_refusal('lookup-off',
      'Finding yourself in the list is turned off. Please use the registration form or contact the office.');
  end if;
  first_t := left(public.schola_js_trim(query ->> 'firstName'), 100);
  last_t := left(public.schola_js_trim(query ->> 'lastName'), 100);
  building_t := left(public.schola_js_trim(query ->> 'building'), 100);
  unit_t := left(public.schola_js_trim(query ->> 'unit'), 100);

  -- findProblems()
  if first_t = '' and last_t = '' and building_t = '' and unit_t = '' then
    fields := '{"query": "Enter your first and last name, or choose your building and enter your unit."}';
  else
    if first_t <> '' and last_t = '' then fields := fields || '{"lastName": "Enter the last name too."}'; end if;
    if last_t <> '' and first_t = '' then fields := fields || '{"firstName": "Enter the first name too."}'; end if;
    if building_t <> '' and unit_t = '' then fields := fields || '{"unit": "Enter the unit too."}'; end if;
    if unit_t <> '' and building_t = '' then fields := fields || '{"building": "Choose the building too."}'; end if;
  end if;
  if fields <> '{}'::jsonb then
    message := coalesce(fields ->> 'query', fields ->> 'lastName', fields ->> 'firstName', fields ->> 'unit', fields ->> 'building');
    return jsonb_build_object('ok', false, 'kind', 'validation', 'message', message, 'fields', fields);
  end if;

  -- Limits
  begin
    headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    headers := null;
  end;
  who := md5(coalesce(nullif(btrim(headers ->> 'cf-connecting-ip'), ''), nullif(btrim(split_part(headers ->> 'x-forwarded-for', ',', 1)), ''), '')
    || '|' || current_date || '|' || s.created_at);
  delete from public.lookups where at < now() - interval '1 day';
  if (select count(*) from public.lookups l where l.kind = 'find' and l.caller = who and l.at > now() - interval '10 minutes') >= 120
     or (select count(*) from public.lookups l where l.kind = 'find' and l.at > now() - interval '1 hour') >= 2000 then
    return public.schola_refusal('too-many', 'There have been many searches in a short time. Please wait a few minutes, or contact the office.');
  end if;
  insert into public.lookups (kind, caller) values ('find', who);

  name_key := public.schola_person_name_key(first_t, last_t);
  return jsonb_build_object('ok', true, 'people', (
    select coalesce(jsonb_agg(jsonb_build_object(
        'personId', p.id,
        'name', public.schola_clean_text(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, '')),
        'studentNumber', nullif(public.schola_js_trim(p.student_number), ''),
        'email', public.schola_mask_email(p.email),
        'phone', public.schola_mask_phone(p.phone, public.schola_js_truthy(s.directory -> 'phoneCheck')),
        'cellPhone', public.schola_mask_phone(p.cell_phone, public.schola_js_truthy(s.directory -> 'phoneCheck')),
        'building', nullif(public.schola_js_trim(p.building), ''),
        'unit', case when unit_t <> '' then nullif(public.schola_js_trim(p.unit), '') else public.schola_mask_unit(p.unit) end
      ) order by p.n), '[]'::jsonb)
    from (
      select x.*, row_number() over (order by public.schola_normalize_name(x.last_name) collate "C", public.schola_normalize_name(x.first_name) collate "C", x.id) as n
      from public.people x
      where x.unlisted is not true and x.merged_into_id is null and not public.schola_js_truthy(x.extra -> 'merged_into_id')
        and (name_key = '' or public.schola_person_name_key(x.first_name, x.last_name) = name_key)
        and (building_t = '' or public.schola_normalize_name(x.building) = public.schola_normalize_name(building_t))
        and (unit_t = '' or public.schola_normalize_name(x.unit) = public.schola_normalize_name(unit_t))
      order by n
      limit 20
    ) p));
end;
$$;

-- What someone already has a place in: published offerings of terms that are not archived.
create or replace function public.public_person_places(person_id text, phone_check text default null)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  s public.settings;
  problem jsonb;
begin
  select * into s from public.settings where id = 'settings';
  if not found then
    return public.schola_refusal('not-set-up', 'Registration is not available yet: the school has not been set up.');
  end if;
  problem := public.schola_person_problem(s, public_person_places.person_id, public_person_places.phone_check);
  if problem is not null then
    return problem;
  end if;
  return (
    select jsonb_build_object('ok', true, 'isMember', p.member_status in ('member', 'honorary'), 'places', (
      select coalesce(jsonb_agg(jsonb_build_object('offeringId', o.id, 'number', o.number, 'title', o.title, 'termId', o.term_id,
          'schedule', o.schedule, 'status', e.status, 'position', case when e.status = 'waitlisted' then e.waitlist_position end)
        order by o.number, o.title), '[]'::jsonb)
      from public.enrollments e
      join public.offerings o on o.id = e.offering_id and o.status = 'published'
      left join public.terms t on t.id = o.term_id
      where e.person_id = p.id and e.status is distinct from 'cancelled' and t.status is distinct from 'archived'))
    from public.people p
    where p.id::text = public_person_places.person_id);
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Registering (as before, and also someone found in the list by "personId").
-- A whole evening programme can be chosen at once, hence up to 100 offerings.
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.schola_registration_limits()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select '{"maxInputBytes": 32768, "maxOfferings": 100, "maxCustomAnswers": 100, "maxAnswerLength": 2000,
           "maxPerContactPerHour": 20,
           "lengths": {"firstName": 100, "lastName": 100, "email": 254, "phone": 40, "building": 100, "unit": 40, "street": 200, "city": 100,
                       "state": 50, "zip": 20, "emergencyContactName": 100, "emergencyContactPhone": 40,
                       "accessibilityNeeds": 2000, "howHeard": 200}}'::jsonb
$$;

create or replace function public.submit_public_registration(input jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  lim jsonb := public.schola_registration_limits();
  s public.settings;
  rules jsonb;
  today text;
  errors jsonb := '{}'::jsonb;
  k text;
  v jsonb;
  txt jsonb := '{}'::jsonb;      -- the text fields, as given
  first_t text; last_t text; email_t text; phone_t text; zip_t text; birth_t text;
  digits int;
  form_fields jsonb;
  f jsonb;
  custom_in jsonb;
  custom_person jsonb := '{}'::jsonb;
  custom_registration jsonb := '{}'::jsonb;
  custom_enrollment jsonb := '{}'::jsonb;
  ids text[] := '{}';
  raw_ids jsonb;
  id_t text;
  name_key text;
  email_key text;
  phone_key text;
  person public.people;
  person_found boolean := false;
  known boolean := false;        -- someone found in the school's list
  problem jsonb;
  is_member boolean;
  accept_waitlist boolean;
  o public.offerings;
  t public.terms;
  w jsonb;
  held text;
  price bigint;
  enrolled_count int;
  left_places int;
  next_pos int;
  decisions jsonb := '[]'::jsonb;
  d jsonb;
  late_fee bigint := 0;
  enrolled_cents bigint := 0;
  accepted_terms jsonb := '[]'::jsonb;
  term_id uuid;
  reasons text[] := '{}';
  person_id uuid;
  registration_id uuid;
  code text;
  notes_parts text[] := '{}';
  diff text[] := '{}';
  answers text[] := '{}';
  who text;
  n_enrolled int := 0;
  n_waitlisted int := 0;
  n_refused int := 0;
  contact_prefs jsonb;
begin
  -- ── The form as a whole ───────────────────────────────────────────────────
  if input is null or jsonb_typeof(input) <> 'object' then
    return jsonb_build_object('ok', false, 'kind', 'validation', 'message', 'Some details need attention.',
      'fields', jsonb_build_object('form', 'The registration form was empty. Please fill it in again.'));
  end if;
  if octet_length(input::text) > (lim ->> 'maxInputBytes')::int then
    return jsonb_build_object('ok', false, 'kind', 'validation', 'message', 'Some details need attention.',
      'fields', jsonb_build_object('form', 'This form is too long to send. Please shorten your answers.'));
  end if;

  select * into s from public.settings where id = 'settings';
  if not found then
    return jsonb_build_object('ok', false, 'kind', 'domain', 'code', 'not-set-up',
      'message', 'Registration is not available yet: the school has not been set up.');
  end if;
  rules := case when jsonb_typeof(s.registration) = 'object' then s.registration else '{}'::jsonb end;
  if not public.schola_js_truthy(rules -> 'publicFormEnabled') then
    return jsonb_build_object('ok', false, 'kind', 'domain', 'code', 'online-off',
      'message', 'Online registration is turned off. Please use a paper form or contact the office.');
  end if;
  today := public.schola_today(s.timezone);

  -- ── Someone found in the list: who they are comes from their record ───────
  if jsonb_typeof(input -> 'personId') is not null and jsonb_typeof(input -> 'personId') <> 'null' then
    problem := public.schola_person_problem(s, input ->> 'personId', input ->> 'phoneCheck');
    if problem is not null then
      return problem;
    end if;
    select p.* into person from public.people p where p.id::text = input ->> 'personId';
    known := true;
    input := jsonb_build_object('firstName', coalesce(person.first_name, ''), 'lastName', coalesce(person.last_name, ''),
      'offeringIds', input -> 'offeringIds', 'acceptWaitlist', input -> 'acceptWaitlist', 'custom', input -> 'custom');
  end if;

  -- ── Text fields: strings only, within the length limits ───────────────────
  for k in select jsonb_object_keys(lim -> 'lengths') loop
    v := input -> k;
    if v is null or jsonb_typeof(v) = 'null' then
      continue;
    end if;
    if k in ('firstName', 'lastName') and jsonb_typeof(v) in ('number', 'boolean') then
      v := to_jsonb(v #>> '{}');  -- the app turns these into text too
    end if;
    if jsonb_typeof(v) <> 'string' then
      errors := errors || jsonb_build_object(k, 'Please check this answer.');
    elsif length(v #>> '{}') > ((lim -> 'lengths') ->> k)::int then
      errors := errors || jsonb_build_object(k, 'Please shorten this to ' || ((lim -> 'lengths') ->> k) || ' characters or fewer.');
    else
      txt := txt || jsonb_build_object(k, v);
    end if;
  end loop;
  if not errors = '{}'::jsonb then
    return jsonb_build_object('ok', false, 'kind', 'validation', 'message', 'Some details need attention.', 'fields', errors);
  end if;

  -- ── validateRegistrationInput() (public form) ─────────────────────────────
  first_t := public.schola_js_trim(txt ->> 'firstName');
  last_t := public.schola_js_trim(txt ->> 'lastName');
  email_t := public.schola_js_trim(txt ->> 'email');
  phone_t := public.schola_js_trim(txt ->> 'phone');
  if first_t = '' and not known then errors := errors || '{"firstName": "Please enter your first name."}'; end if;
  if last_t = '' and not known then errors := errors || '{"lastName": "Please enter your last name."}'; end if;
  if email_t <> '' and not public.schola_is_valid_email(email_t) then
    errors := errors || '{"email": "That email address does not look right. It should look like name@example.org."}';
  end if;
  if phone_t <> '' then
    digits := length(public.schola_phone_digits(phone_t));
    if digits < 7 then
      errors := errors || '{"phone": "That phone number looks too short. Please include the area code."}';
    elsif digits > 15 then
      errors := errors || '{"phone": "That phone number is too long. Please check it."}';
    end if;
  end if;
  if public.schola_js_trim(txt ->> 'emergencyContactPhone') <> ''
     and length(public.schola_phone_digits(public.schola_js_trim(txt ->> 'emergencyContactPhone'))) < 7 then
    errors := errors || '{"emergencyContactPhone": "That phone number looks too short. Please include the area code."}';
  end if;
  if email_t = '' and phone_t = '' and not known then
    errors := errors || '{"contact": "Please give an email address or a phone number, so that we can confirm your registration."}';
  end if;
  if public.schola_js_truthy(rules -> 'requireAddress') and not known then
    if public.schola_js_trim(txt ->> 'street') = '' then errors := errors || '{"street": "Please enter your street address."}'; end if;
    if public.schola_js_trim(txt ->> 'city') = '' then errors := errors || '{"city": "Please enter your city or town."}'; end if;
    if public.schola_js_trim(txt ->> 'state') = '' then errors := errors || '{"state": "Please enter your state."}'; end if;
    if public.schola_js_trim(txt ->> 'zip') = '' then errors := errors || '{"zip": "Please enter your ZIP code."}'; end if;
  end if;
  zip_t := public.schola_js_trim(txt ->> 'zip');
  if zip_t <> '' and zip_t !~ '^\d{5}(-?\d{4})?$' then
    errors := errors || '{"zip": "A ZIP code has 5 digits, for example 12345."}';
  end if;
  v := input -> 'birthDate';
  if v is not null and jsonb_typeof(v) not in ('null', 'string') then
    errors := errors || '{"birthDate": "That date does not exist. Please check the month, day and year."}';
  else
    birth_t := coalesce(v #>> '{}', '');
    if birth_t <> '' then
      if not public.schola_is_iso_date(birth_t) then
        errors := errors || '{"birthDate": "That date does not exist. Please check the month, day and year."}';
      elsif birth_t collate "C" >= today collate "C" then
        errors := errors || '{"birthDate": "The date of birth must be in the past."}';
      elsif birth_t collate "C" < '1900-01-01' collate "C" then
        errors := errors || '{"birthDate": "Please check the year of birth."}';
      end if;
    elsif public.schola_js_truthy(rules -> 'requireBirthDate') and not known then
      errors := errors || '{"birthDate": "Please enter your date of birth."}';
    end if;
  end if;

  -- Custom answers: an object of short, simple answers.
  custom_in := input -> 'custom';
  if custom_in is not null and jsonb_typeof(custom_in) <> 'null' then
    if jsonb_typeof(custom_in) <> 'object' then
      errors := errors || '{"custom": "Please check your answers."}';
      custom_in := '{}'::jsonb;
    elsif (select count(*) from jsonb_object_keys(custom_in)) > (lim ->> 'maxCustomAnswers')::int then
      errors := errors || '{"custom": "Too many answers were sent."}';
      custom_in := '{}'::jsonb;
    else
      for k, v in select key, value from jsonb_each(custom_in) loop
        if jsonb_typeof(v) not in ('string', 'number', 'boolean', 'null')
           or (jsonb_typeof(v) = 'string' and length(v #>> '{}') > (lim ->> 'maxAnswerLength')::int) then
          errors := errors || jsonb_build_object('custom.' || k, 'Please check this answer.');
        end if;
      end loop;
    end if;
  else
    custom_in := null;
  end if;
  form_fields := public.schola_form_fields(s.custom_fields);
  if known then
    -- What the school asks about the person is on their record already.
    select coalesce(jsonb_agg(x order by i), '[]'::jsonb) into form_fields
    from jsonb_array_elements(form_fields) with ordinality as y(x, i)
    where x ->> 'entity' is distinct from 'person';
  end if;
  for f in select x from jsonb_array_elements(form_fields) x loop
    if public.schola_js_truthy(f -> 'required') then
      v := custom_in -> (f ->> 'key');
      if v is null or jsonb_typeof(v) = 'null' or (jsonb_typeof(v) = 'string' and public.schola_js_trim(v #>> '{}') = '') then
        errors := errors || jsonb_build_object('custom.' || (f ->> 'key'), 'Please answer “' || coalesce(f ->> 'label', f ->> 'key') || '”.');
      end if;
    end if;
  end loop;

  -- Offering ids: the app turns each into text and drops blanks and repeats.
  raw_ids := input -> 'offeringIds';
  if jsonb_typeof(raw_ids) = 'array' then
    for v in select x from jsonb_array_elements(raw_ids) x loop
      id_t := case jsonb_typeof(v) when 'string' then v #>> '{}' else v::text end;
      if id_t <> '' and not (id_t = any(ids)) then
        ids := ids || id_t;
      end if;
    end loop;
  end if;
  if jsonb_typeof(raw_ids) is distinct from 'array' or jsonb_array_length(raw_ids) = 0 then
    errors := errors || '{"offeringIds": "Please choose at least one class or event."}';
  elsif jsonb_array_length(raw_ids) > (lim ->> 'maxOfferings')::int then
    errors := errors || jsonb_build_object('offeringIds', 'Please choose at most ' || (lim ->> 'maxOfferings') || ' at a time.');
  end if;

  contact_prefs := input -> 'contactPrefs';
  if contact_prefs is not null and jsonb_typeof(contact_prefs) <> 'null' then
    if jsonb_typeof(contact_prefs) <> 'object'
       or jsonb_typeof(contact_prefs -> 'email') is distinct from 'boolean'
       or jsonb_typeof(contact_prefs -> 'sms') is distinct from 'boolean'
       or jsonb_typeof(contact_prefs -> 'mail') is distinct from 'boolean' then
      errors := errors || '{"contactPrefs": "Please choose how we may contact you."}';
    else
      contact_prefs := jsonb_build_object('email', contact_prefs -> 'email', 'sms', contact_prefs -> 'sms', 'mail', contact_prefs -> 'mail');
    end if;
  else
    contact_prefs := null;
  end if;

  if not errors = '{}'::jsonb then
    return jsonb_build_object('ok', false, 'kind', 'validation', 'message', 'Some details need attention.', 'fields', errors);
  end if;

  is_member := input -> 'isMember' = 'true'::jsonb;
  accept_waitlist := input -> 'acceptWaitlist' = 'true'::jsonb;
  name_key := public.schola_person_name_key(txt ->> 'firstName', txt ->> 'lastName');
  email_key := public.schola_normalize_email(txt ->> 'email');
  phone_key := public.schola_phone_key(txt ->> 'phone');

  -- Too many registrations with these contact details in the last hour.
  if (select count(*) from public.registrations r join public.people p on p.id = r.person_id
      where r.source = 'online' and r.created_at > now() - interval '1 hour'
        and ((known and p.id = person.id)
             or (email_key <> '' and public.schola_normalize_email(p.email) = email_key)
             or (phone_key <> '' and phone_key in (public.schola_phone_key(p.phone), public.schola_phone_key(p.cell_phone)))))
     >= (lim ->> 'maxPerContactPerHour')::int then
    return jsonb_build_object('ok', false, 'kind', 'domain', 'code', 'too-many',
      'message', 'Many registrations have been sent with these contact details in the last hour. Please wait a while, or contact the office.');
  end if;

  -- ── Locks: the person (by name) and every offering asked for, in a fixed order ──
  perform pg_advisory_xact_lock(hashtext('schola:person:' || name_key));
  perform 1 from public.offerings x
    where x.id::text = any(ids)
    order by x.id
    for update;

  -- ── Rule 2: the person (samePerson: same name AND same email or phone) ─────
  if known then
    select p.* into person from public.people p where p.id = person.id;
    person_found := found;
  else
    select p.* into person
    from public.people p
    where p.merged_into_id is null
      and not public.schola_js_truthy(p.extra -> 'merged_into_id')
      and public.schola_person_name_key(p.first_name, p.last_name) = name_key
      and name_key <> ''
      and ((email_key <> '' and public.schola_normalize_email(p.email) = email_key)
           or (phone_key <> '' and phone_key in (public.schola_phone_key(p.phone), public.schola_phone_key(p.cell_phone))))
    order by p.created_at, p.id
    limit 1;
    person_found := found;
  end if;
  if person_found and person.member_status in ('member', 'honorary') then
    is_member := true;
  end if;

  -- ── Rules 1, 3, 4, 5 for each offering, in the order asked ────────────────
  foreach id_t in array ids loop
    o := null;
    select x.* into o from public.offerings x where x.id::text = id_t;
    if o.id is null then
      decisions := decisions || jsonb_build_object('offeringId', id_t, 'result', 'refused', 'code', 'not-found',
        'reason', 'This offering is no longer available.');
      continue;
    end if;
    held := null;
    if person_found then
      select e.status into held from public.enrollments e
      where e.person_id = person.id and e.offering_id = o.id and e.status is distinct from 'cancelled'
      order by e.created_at, e.id
      limit 1;
    end if;
    if held is not null then
      decisions := decisions || case when held = 'waitlisted'
        then jsonb_build_object('offeringId', id_t, 'result', 'refused', 'code', 'already-waitlisted', 'reason', 'Already on the waitlist for this offering.')
        else jsonb_build_object('offeringId', id_t, 'result', 'refused', 'code', 'already-enrolled', 'reason', 'Already registered for this offering.') end;
      continue;
    end if;
    t := null;
    if o.term_id is not null then
      select x.* into t from public.terms x where x.id = o.term_id;
    end if;
    w := public.schola_registration_window(public.schola_offering_window_shape(o), public.schola_term_shape(t), rules, today);
    if not (w -> 'canRegister' = 'true'::jsonb) then
      decisions := decisions || jsonb_build_object('offeringId', id_t, 'result', 'refused',
        'code', case w ->> 'status' when 'not-yet-open' then 'not-yet-open' when 'closed' then 'closed' when 'ended' then 'ended' else 'not-offered' end,
        'reason', w ->> 'message');
      continue;
    end if;
    price := case when is_member and o.member_fee_cents is not null then o.member_fee_cents else o.fee_cents end;
    select count(*) into enrolled_count from public.enrollments e where e.offering_id = o.id and e.status = 'enrolled';
    left_places := case when o.capacity is null then null else greatest(0, o.capacity - enrolled_count) end;
    if left_places is null or left_places > 0 then
      decisions := decisions || jsonb_build_object('offeringId', id_t, 'result', 'enrolled', 'priceCents', price,
        'late', w ->> 'status' = 'late', 'termId', o.term_id);
    elsif public.schola_js_truthy(rules -> 'waitlistEnabled') and accept_waitlist then
      select coalesce(max(coalesce(e.waitlist_position, 0)), 0) + 1 into next_pos
      from public.enrollments e where e.offering_id = o.id and e.status = 'waitlisted';
      decisions := decisions || jsonb_build_object('offeringId', id_t, 'result', 'waitlisted', 'position', next_pos,
        'priceCents', price, 'late', w ->> 'status' = 'late', 'termId', o.term_id);
    elsif public.schola_js_truthy(rules -> 'waitlistEnabled') then
      decisions := decisions || jsonb_build_object('offeringId', id_t, 'result', 'refused', 'code', 'full-waitlist-declined',
        'reason', 'This offering is full. It was not added because joining the waitlist was not chosen.');
    else
      decisions := decisions || jsonb_build_object('offeringId', id_t, 'result', 'refused', 'code', 'full',
        'reason', 'This offering is full.');
    end if;
  end loop;

  -- Late fee once, when any enrolled offering was registered for late; the total.
  if exists (select 1 from jsonb_array_elements(decisions) x where x ->> 'result' = 'enrolled' and x -> 'late' = 'true'::jsonb) then
    late_fee := case when jsonb_typeof(rules -> 'lateFeeCents') = 'number' then (rules ->> 'lateFeeCents')::numeric::bigint else 0 end;
  end if;
  select coalesce(sum((x ->> 'priceCents')::bigint), 0) into enrolled_cents
  from jsonb_array_elements(decisions) x where x ->> 'result' = 'enrolled';

  for d in select x from jsonb_array_elements(decisions) x loop
    if d ->> 'result' = 'enrolled' then n_enrolled := n_enrolled + 1;
    elsif d ->> 'result' = 'waitlisted' then n_waitlisted := n_waitlisted + 1;
    else
      n_refused := n_refused + 1;
      if not ((d ->> 'reason') = any(reasons)) then
        reasons := reasons || (d ->> 'reason');
      end if;
    end if;
  end loop;

  if n_enrolled + n_waitlisted = 0 then
    return jsonb_build_object('ok', false, 'kind', 'domain', 'code', 'nothing-registered',
      'message', 'Nothing was registered. ' || case when coalesce(array_length(reasons, 1), 0) = 1 then reasons[1]
                                                    else 'None of the chosen offerings can be registered for right now.' end,
      'details', (select coalesce(jsonb_agg(x - 'late' - 'termId' - 'priceCents' order by i), '[]'::jsonb)
                  from jsonb_array_elements(decisions) with ordinality as y(x, i)));
  end if;

  -- The registration's term: the one term of the accepted offerings, else the current term, else the first.
  select coalesce(jsonb_agg(tid order by first_i), '[]'::jsonb) into accepted_terms
  from (select x -> 'termId' as tid, min(i) as first_i
        from jsonb_array_elements(decisions) with ordinality as y(x, i)
        where x ->> 'result' <> 'refused'
        group by x -> 'termId') q;
  if jsonb_array_length(accepted_terms) = 1 then
    term_id := (accepted_terms ->> 0)::uuid;
  elsif accepted_terms @> jsonb_build_array(coalesce(to_jsonb(s.current_term_id), 'null'::jsonb)) then
    term_id := s.current_term_id;
  else
    select (x #>> '{}')::uuid into term_id from jsonb_array_elements(accepted_terms) x where jsonb_typeof(x) = 'string' limit 1;
    term_id := coalesce(term_id, s.current_term_id);
  end if;

  -- ── Rule 6: write everything ──────────────────────────────────────────────
  for f in select x from jsonb_array_elements(form_fields) x loop
    if custom_in is not null and custom_in ? (f ->> 'key') then
      v := custom_in -> (f ->> 'key');
      if jsonb_typeof(v) = 'string' then
        v := to_jsonb(public.schola_js_trim(v #>> '{}'));
      end if;
      if f ->> 'entity' = 'person' then
        custom_person := custom_person || jsonb_build_object(f ->> 'key', v);
        answers := answers || ((f ->> 'key') || ' = ' || case jsonb_typeof(v) when 'string' then v #>> '{}' else v::text end);
      elsif f ->> 'entity' = 'registration' then custom_registration := custom_registration || jsonb_build_object(f ->> 'key', v);
      else custom_enrollment := custom_enrollment || jsonb_build_object(f ->> 'key', v);
      end if;
    end if;
  end loop;

  if person_found then
    person_id := person.id;
    who := public.schola_clean_text(coalesce(person.first_name, '') || ' ' || coalesce(person.last_name, ''));
    -- Details that differ from the person's record go into the registration's notes for staff to review.
    if nullif(public.schola_clean_text(txt ->> 'email'), '') is not null
       and public.schola_normalize_name(public.schola_clean_text(txt ->> 'email')) <> public.schola_normalize_name(person.email) then
      diff := diff || ('Email: ' || public.schola_clean_text(txt ->> 'email'));
    end if;
    if nullif(public.schola_clean_text(txt ->> 'phone'), '') is not null
       and public.schola_phone_digits(txt ->> 'phone') not in (public.schola_phone_digits(person.phone), public.schola_phone_digits(person.cell_phone)) then
      diff := diff || ('Phone: ' || public.schola_clean_text(txt ->> 'phone'));
    end if;
    if nullif(public.schola_clean_text(txt ->> 'building'), '') is not null
       and public.schola_normalize_name(public.schola_clean_text(txt ->> 'building')) <> public.schola_normalize_name(person.building) then
      diff := diff || ('Building: ' || public.schola_clean_text(txt ->> 'building'));
    end if;
    if nullif(public.schola_clean_text(txt ->> 'unit'), '') is not null
       and public.schola_normalize_name(public.schola_clean_text(txt ->> 'unit')) <> public.schola_normalize_name(person.unit) then
      diff := diff || ('Unit: ' || public.schola_clean_text(txt ->> 'unit'));
    end if;
    if nullif(public.schola_clean_text(txt ->> 'street'), '') is not null
       and public.schola_normalize_name(public.schola_clean_text(txt ->> 'street')) <> public.schola_normalize_name(person.street) then
      diff := diff || ('Street: ' || public.schola_clean_text(txt ->> 'street'));
    end if;
    if nullif(public.schola_clean_text(txt ->> 'city'), '') is not null
       and public.schola_normalize_name(public.schola_clean_text(txt ->> 'city')) <> public.schola_normalize_name(person.city) then
      diff := diff || ('City: ' || public.schola_clean_text(txt ->> 'city'));
    end if;
    if nullif(public.schola_clean_text(txt ->> 'state'), '') is not null
       and public.schola_normalize_name(public.schola_clean_text(txt ->> 'state')) <> public.schola_normalize_name(person.state) then
      diff := diff || ('State: ' || public.schola_clean_text(txt ->> 'state'));
    end if;
    if nullif(public.schola_clean_text(txt ->> 'zip'), '') is not null
       and public.schola_normalize_name(public.schola_clean_text(txt ->> 'zip')) <> public.schola_normalize_name(person.zip) then
      diff := diff || ('ZIP: ' || public.schola_clean_text(txt ->> 'zip'));
    end if;
    if birth_t <> '' and birth_t is distinct from to_char(person.birth_date, 'YYYY-MM-DD') then
      diff := diff || ('Birth date: ' || birth_t);
    end if;
    if nullif(public.schola_clean_text(txt ->> 'emergencyContactName'), '') is not null
       and public.schola_normalize_name(public.schola_clean_text(txt ->> 'emergencyContactName')) <> public.schola_normalize_name(person.emergency_contact_name) then
      diff := diff || ('Emergency contact: ' || public.schola_clean_text(txt ->> 'emergencyContactName'));
    end if;
    if nullif(public.schola_clean_text(txt ->> 'emergencyContactPhone'), '') is not null
       and public.schola_normalize_name(public.schola_clean_text(txt ->> 'emergencyContactPhone')) <> public.schola_normalize_name(person.emergency_contact_phone) then
      diff := diff || ('Emergency phone: ' || public.schola_clean_text(txt ->> 'emergencyContactPhone'));
    end if;
    if nullif(public.schola_clean_text(txt ->> 'accessibilityNeeds'), '') is not null
       and public.schola_normalize_name(public.schola_clean_text(txt ->> 'accessibilityNeeds')) <> public.schola_normalize_name(person.accessibility_needs) then
      diff := diff || ('Accessibility needs: ' || public.schola_clean_text(txt ->> 'accessibilityNeeds'));
    end if;
    if input -> 'isMember' = 'true'::jsonb and person.member_status is distinct from 'member'
       and person.member_status is distinct from 'honorary' then
      diff := diff || 'Says they are a member'::text;
    end if;
    if coalesce(array_length(diff, 1), 0) > 0 then
      notes_parts := notes_parts || ('Details given with this registration that differ from the person''s record: ' || array_to_string(diff, '; ') || '.');
    end if;
    if coalesce(array_length(answers, 1), 0) > 0 then
      notes_parts := notes_parts || ('Answers given: ' || array_to_string(answers, '; ') || '.');
    end if;
  else
    insert into public.people (
      first_name, last_name, email, phone, building, unit, street, city, state, zip, birth_date, member_status, member_since,
      emergency_contact_name, emergency_contact_phone, accessibility_needs, contact_prefs, how_heard,
      notes, merged_into_id, custom
    ) values (
      public.schola_clean_text(txt ->> 'firstName'), public.schola_clean_text(txt ->> 'lastName'),
      nullif(public.schola_clean_text(txt ->> 'email'), ''), nullif(public.schola_clean_text(txt ->> 'phone'), ''),
      nullif(public.schola_clean_text(txt ->> 'building'), ''), nullif(public.schola_clean_text(txt ->> 'unit'), ''),
      nullif(public.schola_clean_text(txt ->> 'street'), ''), nullif(public.schola_clean_text(txt ->> 'city'), ''),
      nullif(public.schola_clean_text(txt ->> 'state'), ''), nullif(public.schola_clean_text(txt ->> 'zip'), ''),
      nullif(birth_t, '')::date, case when input -> 'isMember' = 'true'::jsonb then 'member' else 'non-member' end, null,
      nullif(public.schola_clean_text(txt ->> 'emergencyContactName'), ''),
      nullif(public.schola_clean_text(txt ->> 'emergencyContactPhone'), ''),
      nullif(public.schola_clean_text(txt ->> 'accessibilityNeeds'), ''),
      coalesce(contact_prefs, jsonb_build_object(
        'email', nullif(public.schola_clean_text(txt ->> 'email'), '') is not null,
        'sms', false,
        'mail', nullif(public.schola_clean_text(txt ->> 'street'), '') is not null)),
      nullif(public.schola_clean_text(txt ->> 'howHeard'), ''),
      null, null, custom_person
    )
    returning id into person_id;
    who := public.schola_clean_text(public.schola_clean_text(txt ->> 'firstName') || ' ' || public.schola_clean_text(txt ->> 'lastName'));
  end if;

  if late_fee > 0 then
    notes_parts := notes_parts || ('Includes a late registration fee of ' || public.schola_format_cents(late_fee) || '.');
  end if;

  for i in 1..8 loop
    code := public.schola_new_confirmation_code();
    exit when not exists (select 1 from public.registrations r where r.confirmation_code = code);
    code := null;
  end loop;
  if code is null then
    raise exception 'Could not make a new confirmation code. Please try again.' using errcode = 'SCH06';
  end if;

  insert into public.registrations (
    person_id, term_id, source, status, confirmation_code, submitted_at, entered_by_user_id, total_cents,
    confirmation, notes, custom
  ) values (
    person_id, term_id, 'online', 'submitted', code, date_trunc('milliseconds', now()), null, enrolled_cents + late_fee,
    '{"emailedAt": null, "textedAt": null, "mailedAt": null, "printedAt": null}'::jsonb,
    nullif(array_to_string(notes_parts, E'\n'), ''), custom_registration
  )
  returning id into registration_id;

  for d in select x from jsonb_array_elements(decisions) x where x ->> 'result' <> 'refused' loop
    insert into public.enrollments (registration_id, person_id, offering_id, price_cents, status, waitlist_position, custom)
    values (registration_id, person_id, (d ->> 'offeringId')::uuid, (d ->> 'priceCents')::bigint, d ->> 'result',
            case when d ->> 'result' = 'waitlisted' then (d ->> 'position')::int end, custom_enrollment);
  end loop;

  -- The audit trail, as the app writes it (no signed-in user).
  if not person_found then
    insert into public.audit (at, user_id, action, collection, record_id, summary)
    values (date_trunc('milliseconds', now()), null, 'create', 'people', person_id::text,
            'Added ' || who || ' from a registration (online).');
  end if;
  insert into public.audit (at, user_id, action, collection, record_id, summary)
  values (date_trunc('milliseconds', now()), null, 'create', 'registrations', registration_id::text,
          'Registration ' || code || ' for ' || who || ' (online): ' || n_enrolled || ' enrolled'
          || case when n_waitlisted > 0 then ', ' || n_waitlisted || ' waitlisted' else '' end
          || case when n_refused > 0 then ', ' || n_refused || ' refused' else '' end || '.');

  return jsonb_build_object(
    'ok', true,
    'confirmationCode', code,
    'registrationId', registration_id,
    'outcomes', (
      select coalesce(jsonb_agg(case x ->> 'result'
        when 'enrolled' then jsonb_build_object('offeringId', x -> 'offeringId', 'result', 'enrolled', 'priceCents', x -> 'priceCents')
        when 'waitlisted' then jsonb_build_object('offeringId', x -> 'offeringId', 'result', 'waitlisted', 'position', x -> 'position')
        else jsonb_build_object('offeringId', x -> 'offeringId', 'result', 'refused', 'reason', x -> 'reason') end
        order by i), '[]'::jsonb)
      from jsonb_array_elements(decisions) with ordinality as y(x, i)),
    'totalCents', enrolled_cents + late_fee,
    'lateFeeCents', late_fee
  );
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- What the public pages show
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.public_school_info()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'org', s.org,
    'offeringKinds', s.offering_kinds,
    'registration', s.registration,
    'formFields', public.schola_form_fields(s.custom_fields),
    'policies', (
      select coalesce(jsonb_agg(p order by case when jsonb_typeof(p -> 'order') = 'number' then (p ->> 'order')::numeric end nulls last, i), '[]'::jsonb)
      from jsonb_array_elements(case when jsonb_typeof(s.policies) = 'array' then s.policies else '[]'::jsonb end) with ordinality as x(p, i)
      where public.schola_js_truthy(p -> 'includeInCatalog')
    ),
    'membershipLabel', case when public.schola_js_truthy(s.membership -> 'enabled')
      then coalesce(nullif(s.membership ->> 'label', ''), 'Membership') end,
    'currentTermId', s.current_term_id,
    'directory', case when public.schola_js_truthy(s.directory -> 'enabled')
      then s.directory - 'enabled' - 'studentNumberPattern' end
  )
  from public.settings s
  where s.id = 'settings'
$$;

create or replace function public.public_site()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'home', (
      select jsonb_build_object(
        'tagline', nullif(public.schola_js_trim(s.org ->> 'tagline'), ''),
        'termName', case when public.schola_js_truthy(h -> 'showTerm') then (select t.name from public.terms t where t.id = s.current_term_id) end,
        'news', (
          select coalesce(jsonb_agg(n -> 'text' order by case when jsonb_typeof(n -> 'order') = 'number' then (n ->> 'order')::numeric end nulls last, i), '[]'::jsonb)
          from jsonb_array_elements(case when jsonb_typeof(h -> 'news') = 'array' then h -> 'news' else '[]'::jsonb end) with ordinality as x(n, i)
          where public.schola_js_truthy(n -> 'published')
        ),
        'links', (
          select coalesce(jsonb_agg(jsonb_build_object('label', n -> 'label', 'url', n -> 'url')
            order by case when jsonb_typeof(n -> 'order') = 'number' then (n ->> 'order')::numeric end nulls last, i), '[]'::jsonb)
          from jsonb_array_elements(case when jsonb_typeof(h -> 'links') = 'array' then h -> 'links' else '[]'::jsonb end) with ordinality as x(n, i)
        ),
        'picture', case when public.schola_js_trim(h ->> 'pictureUrl') <> ''
          then jsonb_build_object('url', public.schola_js_trim(h ->> 'pictureUrl'), 'alt', public.schola_js_trim(h ->> 'pictureAlt')) end,
        'footer', nullif(public.schola_js_trim(h ->> 'footer'), ''),
        'donate', case when public.schola_js_truthy(h -> 'donate' -> 'published')
          then jsonb_build_object('label', h -> 'donate' -> 'label', 'body', h -> 'donate' -> 'body',
            'url', nullif(public.schola_js_trim(h -> 'donate' ->> 'url'), '')) end
      )
      from (select case when jsonb_typeof(s.home) = 'object' then s.home else '{}'::jsonb end as h) y
    ),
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
    'schemaVersion', 3,
    'hasSettings', exists (select 1 from public.settings),
    'hasAdmin', exists (
      select 1 from public.app_users u
      where u.active is true and jsonb_typeof(u.roles) = 'array' and u.roles ? 'admin' and u.auth_user_id is not null)
  )
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Who may call what
-- ─────────────────────────────────────────────────────────────────────────────

revoke execute on function
  public.schola_mask_email(text), public.schola_mask_phone(text, boolean), public.schola_mask_unit(text),
  public.schola_refusal(text, text), public.schola_person_problem(public.settings, text, text),
  public.public_find_people(jsonb), public.public_person_places(text, text)
from public, anon, authenticated;

grant execute on function
  public.public_find_people(jsonb), public.public_person_places(text, text)
to anon, authenticated, service_role;
