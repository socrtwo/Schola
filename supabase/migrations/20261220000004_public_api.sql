-- Schola 2 on Supabase, part 4 of 5: what the public (not signed in) can do.
--
--   public_school_info()                 the school's name, form fields, policies
--   public_list_offerings()              published offerings, with places taken
--   submit_public_registration(input)    online registration, applying the
--                                        registration rules of docs/ARCHITECTURE.md
--   schola_status()                      whether Schola is installed and has an administrator
--
-- The registration rules here must give the same answers as the app's own
-- (src/core/registration.ts, src/core/deadlines.ts, src/core/schedule.ts,
-- src/core/people.ts, src/core/text.ts). The helper functions below mirror
-- those files line by line; tests/supabase compares them on many inputs.

-- ─────────────────────────────────────────────────────────────────────────────
-- Text helpers (src/core/text.ts, src/core/people.ts)
-- ─────────────────────────────────────────────────────────────────────────────

-- JavaScript's String.prototype.trim(): the same set of white-space characters as \s in a JS regular expression.
create or replace function public.schola_js_trim(t text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select regexp_replace(coalesce(t, ''),
    '^[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$',
    '', 'g')
$$;

-- s.trim().replace(/\s+/g, ' ')
create or replace function public.schola_clean_text(t text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select regexp_replace(public.schola_js_trim(t),
    '[\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+', ' ', 'g')
$$;

-- normalizeName(): trim, collapse white space, lower case.
create or replace function public.schola_normalize_name(t text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select lower(public.schola_clean_text(t) collate "default")
$$;

-- normalizeName(personName(p)); '' when there is no name.
create or replace function public.schola_person_name_key(first_name text, last_name text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select public.schola_normalize_name(coalesce(first_name, '') || ' ' || coalesce(last_name, ''))
$$;

create or replace function public.schola_normalize_email(t text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select lower(public.schola_js_trim(t) collate "default")
$$;

-- phoneDigits(): digits only, without a leading US country code.
create or replace function public.schola_phone_digits(t text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case when length(d) = 11 and left(d, 1) = '1' then substr(d, 2) else d end
  from (select regexp_replace(coalesce(t, ''), '[^0-9]', '', 'g') as d) x
$$;

-- phoneKey(): the last 10 digits when there are at least 7, otherwise ''.
create or replace function public.schola_phone_key(t text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select case when length(d) >= 7 then right(d, 10) else '' end
  from (select public.schola_phone_digits(t) as d) x
$$;

-- samePerson(a, b) for records in the app's shape ({firstName, lastName, email, phone}).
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
           and public.schola_phone_key(a ->> 'phone') = public.schola_phone_key(b ->> 'phone'))
     )
$$;

create index people_name_key_idx on public.people (public.schola_person_name_key(first_name, last_name));

-- isValidEmail()
create or replace function public.schola_is_valid_email(t text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select public.schola_js_trim(t) ~
    '^[^\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff@]+@[^\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff@]+\.[^\t\n\v\f\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff@]+$'
$$;

-- isISODate(): 'YYYY-MM-DD' naming a real day (JavaScript treats years 0-99 as 1900-1999, so they never match).
create or replace function public.schola_is_iso_date(t text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
begin
  if t is null or t !~ '^\d{4}-\d{2}-\d{2}$' or left(t, 4)::int < 100 then
    return false;
  end if;
  return to_char(t::date, 'YYYY-MM-DD') = t;
exception when others then
  return false;
end;
$$;

-- JavaScript truthiness of a JSON value.
create or replace function public.schola_js_truthy(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case jsonb_typeof(v)
    when 'boolean' then v = 'true'::jsonb
    when 'number' then v <> '0'::jsonb
    when 'string' then v <> '""'::jsonb
    when 'object' then true
    when 'array' then true
    else false
  end
$$;

-- formatShortDate(): "Sep 8, 2026"
create or replace function public.schola_short_date(d text)
returns text
language sql
immutable
set search_path = ''
as $$
  select (array['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'])[split_part(d, '-', 2)::int]
    || ' ' || split_part(d, '-', 3)::int || ', ' || split_part(d, '-', 1)::int
$$;

-- formatCents(): "$1,234.50", "-$5.00"
create or replace function public.schola_format_cents(c bigint)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when c < 0 then '-' else '' end || '$'
    || to_char(abs(c) / 100, 'FM999,999,999,999,990') || '.' || lpad((abs(c) % 100)::text, 2, '0')
$$;

-- Today in the school's time zone, as 'YYYY-MM-DD'.
create or replace function public.schola_today(tz text)
returns text
language plpgsql
stable
set search_path = ''
as $$
begin
  return to_char((now() at time zone coalesce(nullif(tz, ''), 'UTC'))::date, 'YYYY-MM-DD');
exception when others then
  return to_char((now() at time zone 'UTC')::date, 'YYYY-MM-DD');
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Meeting dates (src/core/schedule.ts, sessionDates)
-- ─────────────────────────────────────────────────────────────────────────────

-- nthWeekdayOfMonth(): the Nth (1-4) or last (-1) weekday (0 = Sunday) of a month.
create or replace function public.schola_nth_weekday(y int, m int, weekday int, ordinal int)
returns date
language plpgsql
immutable
set search_path = ''
as $$
declare
  first_day date := make_date(y, m, 1);
  last_day date := (make_date(y, m, 1) + interval '1 month' - interval '1 day')::date;
begin
  if ordinal = -1 then
    return last_day - ((extract(dow from last_day)::int - weekday + 7) % 7);
  end if;
  return first_day + ((weekday - extract(dow from first_day)::int + 7) % 7) + (ordinal - 1) * 7;
end;
$$;

-- Every meeting date of a schedule, in order, as 'YYYY-MM-DD' text.
create or replace function public.schola_session_dates(s jsonb)
returns text[]
language plpgsql
immutable
set search_path = ''
as $$
declare
  max_sessions constant int := 200;
  kind text;
  result text[] := '{}';
  skip text[];
  lim numeric;
  step int;
  d date;
  dt text;
  until_t text;
  first_t text;
  y int;
  m int;
  wd int;
  ord int;
  guard int := 0;
begin
  if s is null or jsonb_typeof(s) <> 'object' then
    return result;
  end if;
  kind := s ->> 'kind';
  if kind = 'single' then
    return case when jsonb_typeof(s -> 'date') = 'string' then array[s ->> 'date'] else result end;
  elsif kind = 'dates' then
    if jsonb_typeof(s -> 'dates') <> 'array' then
      return result;
    end if;
    return coalesce((select array_agg(x order by x collate "C") from (select distinct jsonb_array_elements_text(s -> 'dates') as x) q), result);
  elsif kind not in ('weekly', 'monthly') then
    return result;
  end if;

  first_t := s ->> 'firstDate';
  until_t := nullif(s ->> 'until', '');
  skip := case when jsonb_typeof(s -> 'skipDates') = 'array'
    then array(select jsonb_array_elements_text(s -> 'skipDates')) else '{}'::text[] end;
  lim := case when jsonb_typeof(s -> 'count') = 'number' then (s ->> 'count')::numeric else max_sessions end;

  if kind = 'weekly' then
    step := 7 * greatest(1, floor(case when jsonb_typeof(s -> 'everyNWeeks') = 'number' and (s ->> 'everyNWeeks')::numeric <> 0
                                       then (s ->> 'everyNWeeks')::numeric else 1 end))::int;
    d := first_t::date;
    dt := first_t;
    while coalesce(array_length(result, 1), 0) < lim and guard < max_sessions * 4 loop
      if until_t is not null and dt collate "C" > until_t collate "C" then
        exit;
      end if;
      if not (dt = any(skip)) then
        result := result || dt;
      end if;
      d := d + step;
      dt := to_char(d, 'YYYY-MM-DD');
      guard := guard + 1;
    end loop;
    return result;
  end if;

  -- monthly
  wd := extract(dow from first_t::date)::int;
  y := split_part(first_t, '-', 1)::int;
  m := split_part(first_t, '-', 2)::int;
  ord := (s ->> 'ordinal')::int;
  while coalesce(array_length(result, 1), 0) < lim and guard < max_sessions * 2 loop
    dt := to_char(public.schola_nth_weekday(y, m, wd, ord), 'YYYY-MM-DD');
    if until_t is not null and dt collate "C" > until_t collate "C" then
      exit;
    end if;
    if dt collate "C" >= first_t collate "C" and not (dt = any(skip)) then
      result := result || dt;
    end if;
    m := m + 1;
    if m > 12 then
      m := 1;
      y := y + 1;
    end if;
    guard := guard + 1;
  end loop;
  return result;
exception when others then
  return '{}'::text[];
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Registration window (src/core/deadlines.ts, registrationWindow), on records
-- in the app's shape: offering {status, schedule, registrationCloses?},
-- term {registrationOpens, registrationCloses} or null, the settings'
-- registration rules, and today ('YYYY-MM-DD').
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.schola_registration_window(offering jsonb, term jsonb, rules jsonb, today text)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  t jsonb := case when jsonb_typeof(term) = 'object' then term else null end;
  opens text := t ->> 'registrationOpens';
  closes text;
  dates text[];
  first_d text;
  last_d text;
  days numeric;
  fee jsonb := rules -> 'lateFeeCents';
  base jsonb;
begin
  if offering ? 'registrationCloses' then
    closes := offering ->> 'registrationCloses';
  elsif rules ->> 'deadlineMode' = 'term' then
    closes := t ->> 'registrationCloses';
  elsif rules ->> 'deadlineMode' = 'per-offering' then
    dates := public.schola_session_dates(offering -> 'schedule');
    first_d := dates[1];
    if first_d is not null then
      days := case when jsonb_typeof(rules -> 'daysBeforeFirstSession') = 'number' then (rules ->> 'daysBeforeFirstSession')::numeric else 0 end;
      closes := to_char(first_d::date - ceil(greatest(0, days))::int, 'YYYY-MM-DD');
    end if;
  end if;
  base := jsonb_build_object('opensOn', opens, 'closesOn', closes, 'lateFeeCents', 0);

  if offering ->> 'status' is distinct from 'published' then
    return base || jsonb_build_object('status', 'not-offered', 'canRegister', false, 'message',
      case when offering ->> 'status' = 'cancelled' then 'This offering has been cancelled.' else 'This offering is not open for registration.' end);
  end if;
  dates := coalesce(dates, public.schola_session_dates(offering -> 'schedule'));
  last_d := dates[coalesce(array_length(dates, 1), 0)];
  if coalesce(last_d, '') <> '' and today collate "C" > last_d collate "C" then
    return base || jsonb_build_object('status', 'ended', 'canRegister', false, 'message', 'This offering has already taken place.');
  end if;
  if coalesce(opens, '') <> '' and today collate "C" < opens collate "C" then
    return base || jsonb_build_object('status', 'not-yet-open', 'canRegister', false,
      'message', 'Registration opens ' || public.schola_short_date(opens) || '.');
  end if;
  if coalesce(closes, '') <> '' and today collate "C" > closes collate "C" then
    if public.schola_js_truthy(rules -> 'allowLateRegistration') then
      return base || jsonb_build_object('status', 'late', 'canRegister', true, 'lateFeeCents', coalesce(fee, 'null'::jsonb),
        'message', 'The registration deadline was ' || public.schola_short_date(closes) || '. Late registration is still accepted'
          || case when public.schola_js_truthy(fee) then ' with a late fee' else '' end || '.');
    end if;
    return base || jsonb_build_object('status', 'closed', 'canRegister', false,
      'message', 'Registration closed on ' || public.schola_short_date(closes) || '.');
  end if;
  return base || jsonb_build_object('status', 'open', 'canRegister', true,
    'message', case when coalesce(closes, '') <> '' then 'Register by ' || public.schola_short_date(closes) || '.' else 'Registration is open.' end);
end;
$$;

-- An offering row in the app's shape, as far as the window needs it.
create or replace function public.schola_offering_window_shape(o public.offerings)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('status', coalesce(o.extra -> 'status', to_jsonb(o.status)), 'schedule', o.schedule)
    || case
         when o.registration_closes is not null then jsonb_build_object('registrationCloses', to_char(o.registration_closes, 'YYYY-MM-DD'))
         when o.extra ? 'registration_closes' then jsonb_build_object('registrationCloses', o.extra -> 'registration_closes')
         else '{}'::jsonb
       end
$$;

create or replace function public.schola_term_shape(t public.terms)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when t.id is null then null else jsonb_build_object(
    'registrationOpens', coalesce(t.extra -> 'registration_opens', to_jsonb(to_char(t.registration_opens, 'YYYY-MM-DD'))),
    'registrationCloses', coalesce(t.extra -> 'registration_closes', to_jsonb(to_char(t.registration_closes, 'YYYY-MM-DD')))
  ) end
$$;

-- The custom fields asked on the registration form, in order (registrationFormFields()).
create or replace function public.schola_form_fields(custom_fields jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_agg(f order by case when jsonb_typeof(f -> 'order') = 'number' then (f ->> 'order')::numeric end nulls last, i), '[]'::jsonb)
  from jsonb_array_elements(case when jsonb_typeof(custom_fields) = 'array' then custom_fields else '[]'::jsonb end) with ordinality as x(f, i)
  where public.schola_js_truthy(f -> 'onRegistrationForm')
    and f ->> 'entity' in ('person', 'registration', 'enrollment')
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Public read functions
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.schola_status()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'installed', true,
    'schemaVersion', 1,
    'hasSettings', exists (select 1 from public.settings),
    'hasAdmin', exists (
      select 1 from public.app_users u
      where u.active is true and jsonb_typeof(u.roles) = 'array' and u.roles ? 'admin' and u.auth_user_id is not null)
  )
$$;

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
      then coalesce(nullif(s.membership ->> 'label', ''), 'Membership') end
  )
  from public.settings s
  where s.id = 'settings'
$$;

-- Published offerings (not in archived terms, not already over, not "not offered")
-- with what the public catalog shows.
-- The app works out each offering's registration window from this (the same
-- registrationWindow() code as everywhere else), using `today` from here.
create or replace function public.public_list_offerings()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'today', public.schola_today(s.timezone),
    'registration', s.registration,
    'currentTermId', s.current_term_id,
    'offerings', coalesce((
      select jsonb_agg(jsonb_build_object(
        'offering', jsonb_build_object(
            'id', o.id, 'termId', o.term_id, 'number', o.number, 'title', o.title, 'description', o.description,
            'kind', o.kind, 'category', o.category, 'status', o.status, 'schedule', o.schedule,
            'capacity', o.capacity, 'feeCents', o.fee_cents, 'memberFeeCents', o.member_fee_cents,
            'doorPriceCents', o.door_price_cents)
          || jsonb_strip_nulls(jsonb_build_object(
            'subtitle', o.subtitle, 'catalogBlurb', o.catalog_blurb, 'imageUrl', o.image_url,
            'featured', o.featured, 'catalogOrder', o.catalog_order))
          || (public.schola_offering_window_shape(o) - 'status' - 'schedule'),
        'term', case when t.id is null then null else jsonb_build_object(
            'id', t.id, 'name', t.name, 'sequence', t.sequence, 'status', t.status,
            'registrationOpens', to_char(t.registration_opens, 'YYYY-MM-DD'),
            'registrationCloses', to_char(t.registration_closes, 'YYYY-MM-DD')) end,
        'presenters', coalesce((
          select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name', p.name, 'bio', p.bio, 'photoUrl', nullif(p.photo_url, '')))
                           order by ids.i)
          from jsonb_array_elements_text(case when jsonb_typeof(o.presenter_ids) = 'array' then o.presenter_ids else '[]'::jsonb end)
               with ordinality as ids(pid, i)
          join public.presenters p on p.id::text = ids.pid
        ), '[]'::jsonb),
        'host', (select jsonb_build_object('name', h.name) from public.hosts h where h.id = o.host_id),
        'venue', (select jsonb_strip_nulls(jsonb_build_object('name', v.name, 'room', v.room, 'street', v.street,
                         'city', v.city, 'state', v.state, 'zip', v.zip))
                  from public.venues v where v.id = o.venue_id),
        'enrolled', (select count(*) from public.enrollments e where e.offering_id = o.id and e.status = 'enrolled')
      ) order by o.id)
      from public.offerings o
      left join public.terms t on t.id = o.term_id
      where o.status = 'published' and t.status is distinct from 'archived'
        -- Leave out what the catalog never shows: offerings already over or not offered.
        and (public.schola_registration_window(public.schola_offering_window_shape(o), public.schola_term_shape(t),
               case when jsonb_typeof(s.registration) = 'object' then s.registration else '{}'::jsonb end,
               public.schola_today(s.timezone)) ->> 'status') not in ('ended', 'not-offered')
    ), '[]'::jsonb)
  )
  from public.settings s
  where s.id = 'settings'
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Online registration
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.schola_new_confirmation_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
  s text := '';
begin
  -- Bytes 0-5 of a version 4 UUID are fully random; 32 letters, so % 32 is unbiased.
  for i in 0..5 loop
    s := s || substr(alphabet, (get_byte(b, i) % 32) + 1, 1);
  end loop;
  return substr(s, 1, 3) || '-' || substr(s, 4, 3);
end;
$$;

-- Limits that keep the public form from being abused.
create or replace function public.schola_registration_limits()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select '{"maxInputBytes": 32768, "maxOfferings": 20, "maxCustomAnswers": 100, "maxAnswerLength": 2000,
           "maxPerContactPerHour": 20,
           "lengths": {"firstName": 100, "lastName": 100, "email": 254, "phone": 40, "street": 200, "city": 100,
                       "state": 50, "zip": 20, "emergencyContactName": 100, "emergencyContactPhone": 40,
                       "accessibilityNeeds": 2000, "howHeard": 200}}'::jsonb
$$;

-- Applies the registration rules (docs/ARCHITECTURE.md) to a form sent from the
-- public pages, in one transaction. Returns
--   {"ok": true, "confirmationCode", "registrationId", "outcomes", "totalCents", "lateFeeCents"}
--   {"ok": false, "kind": "validation", "message", "fields": {field: message}}
--   {"ok": false, "kind": "domain", "code", "message", "details"}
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
  if first_t = '' then errors := errors || '{"firstName": "Please enter your first name."}'; end if;
  if last_t = '' then errors := errors || '{"lastName": "Please enter your last name."}'; end if;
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
  if email_t = '' and phone_t = '' then
    errors := errors || '{"contact": "Please give an email address or a phone number, so that we can confirm your registration."}';
  end if;
  if public.schola_js_truthy(rules -> 'requireAddress') then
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
    elsif public.schola_js_truthy(rules -> 'requireBirthDate') then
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
        and ((email_key <> '' and public.schola_normalize_email(p.email) = email_key)
             or (phone_key <> '' and public.schola_phone_key(p.phone) = phone_key)))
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
  select p.* into person
  from public.people p
  where p.merged_into_id is null
    and not public.schola_js_truthy(p.extra -> 'merged_into_id')
    and public.schola_person_name_key(p.first_name, p.last_name) = name_key
    and name_key <> ''
    and ((email_key <> '' and public.schola_normalize_email(p.email) = email_key)
         or (phone_key <> '' and public.schola_phone_key(p.phone) = phone_key))
  order by p.created_at, p.id
  limit 1;
  person_found := found;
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
       and public.schola_phone_digits(txt ->> 'phone') <> public.schola_phone_digits(person.phone) then
      diff := diff || ('Phone: ' || public.schola_clean_text(txt ->> 'phone'));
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
      first_name, last_name, email, phone, street, city, state, zip, birth_date, member_status, member_since,
      emergency_contact_name, emergency_contact_phone, accessibility_needs, contact_prefs, how_heard,
      notes, merged_into_id, custom
    ) values (
      public.schola_clean_text(txt ->> 'firstName'), public.schola_clean_text(txt ->> 'lastName'),
      nullif(public.schola_clean_text(txt ->> 'email'), ''), nullif(public.schola_clean_text(txt ->> 'phone'), ''),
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
-- Who may call what
-- ─────────────────────────────────────────────────────────────────────────────

revoke execute on function
  public.schola_js_trim(text), public.schola_clean_text(text), public.schola_normalize_name(text),
  public.schola_person_name_key(text, text), public.schola_normalize_email(text), public.schola_phone_digits(text),
  public.schola_phone_key(text), public.schola_same_person(jsonb, jsonb), public.schola_is_valid_email(text),
  public.schola_is_iso_date(text), public.schola_js_truthy(jsonb), public.schola_short_date(text),
  public.schola_format_cents(bigint), public.schola_today(text), public.schola_nth_weekday(int, int, int, int),
  public.schola_session_dates(jsonb), public.schola_registration_window(jsonb, jsonb, jsonb, text),
  public.schola_offering_window_shape(public.offerings), public.schola_term_shape(public.terms),
  public.schola_form_fields(jsonb), public.schola_new_confirmation_code(), public.schola_registration_limits(),
  public.schola_status(), public.public_school_info(), public.public_list_offerings(),
  public.submit_public_registration(jsonb)
from public, anon, authenticated;

grant execute on function
  public.schola_status(), public.public_school_info(), public.public_list_offerings(),
  public.submit_public_registration(jsonb)
to anon, authenticated, service_role;

-- The index on people's names (people_name_key_idx) calls these when staff add
-- or change people, so signed-in users need them. They only reformat text.
grant execute on function
  public.schola_js_trim(text), public.schola_clean_text(text), public.schola_normalize_name(text),
  public.schola_person_name_key(text, text)
to authenticated, service_role;
