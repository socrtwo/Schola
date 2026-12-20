-- Schola 2 on Supabase, part 1 of 5: the tables.
--
-- One table per Schola collection (src/core/model.ts), in the same order as
-- COLLECTIONS. Every table has:
--   id          the record's id (a UUID made by the app; the settings row's id is 'settings')
--   version     1 on insert, +1 on every update (the app refuses to overwrite a newer version)
--   created_at  set by the database on insert
--   updated_at  set by the database on every change (always later than before)
--   extra       values that do not fit their column, kept exactly (see src/storage/supabase/mapping.ts)
-- plus one real column per field (text, numbers, dates, true/false) and jsonb
-- for nested objects and lists. Column names are the field names in
-- snake_case, so the tables can be used directly for SQL reports.
--
-- Text columns use the "C" collation so that sorting and comparing text works
-- exactly as in the app (by character code, not by language rules). For
-- alphabetical reports, sort with:  order by last_name collate "und-x-icu"
--
-- There are deliberately no foreign keys between Schola tables: Schola copies
-- a school's data between storage modes one collection at a time (backups,
-- restores, switching), and must accept everything the other modes accept.
-- Every reference column is indexed instead.
--
-- Migrations are applied once and never edited; later changes come as new files.

-- ─────────────────────────────────────────────────────────────────────────────
-- Writes that keep version and timestamps exactly as given (restore and
-- switching storage). The app asks for this with the request header
-- "x-schola-put-many: 1"; database functions with set_config('schola.raw_write', 'on', true).
-- Only administrators may do it (checked in schola_stamp, part 2).
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.schola_raw_write()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(current_setting('schola.raw_write', true), '') = 'on'
      or coalesce(nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-schola-put-many', '') = '1'
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- The tables
-- ─────────────────────────────────────────────────────────────────────────────

create table public.settings (
  id text primary key default 'settings' check (id = 'settings'),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  schema_version integer,
  org jsonb,
  term_system text collate "C",
  current_term_id uuid,
  offering_kinds jsonb,
  categories jsonb,
  custom_fields jsonb,
  policies jsonb,
  registration jsonb,
  membership jsonb,
  communications jsonb,
  timezone text collate "C",
  currency text collate "C",
  week_starts_on integer,
  setup_mode text collate "C",
  setup_completed_at timestamptz,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.settings is 'Schola: the school''s settings (a single row with id ''settings'').';

create table public.app_users (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  email text collate "C",
  display_name text collate "C",
  roles jsonb,
  active boolean,
  presenter_id uuid,
  last_sign_in_at timestamptz,
  extra jsonb not null default '{}'::jsonb,
  -- The Supabase Auth account this person signs in with. Not part of the Schola
  -- record; set only by claim_first_admin() and the admin-users Edge Function.
  auth_user_id uuid unique references auth.users (id) on delete set null
);
comment on table public.app_users is 'Schola: people who can sign in to the editors'' screens, and their roles.';

create table public.terms (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name text collate "C",
  code text collate "C",
  sequence integer,
  start_date date,
  end_date date,
  registration_opens date,
  registration_closes date,
  status text collate "C",
  notes text collate "C",
  extra jsonb not null default '{}'::jsonb
);
comment on table public.terms is 'Schola: terms (semesters, quarters...).';

create table public.series (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name text collate "C",
  pattern text collate "C",
  start_number integer,
  end_number integer,
  kinds jsonb,
  per_term boolean,
  active boolean,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.series is 'Schola: numbering series for offering numbers.';

create table public.presenters (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name text collate "C",
  sort_name text collate "C",
  bio text collate "C",
  photo_url text collate "C",
  photo_attachment_id uuid,
  email text collate "C",
  phone text collate "C",
  street text collate "C",
  city text collate "C",
  state text collate "C",
  zip text collate "C",
  website text collate "C",
  default_fee_cents bigint,
  tax_form_on_file boolean,
  notes text collate "C",
  active boolean,
  custom jsonb,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.presenters is 'Schola: presenters (teachers, speakers, guides).';

create table public.hosts (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name text collate "C",
  kind text collate "C",
  contact_name text collate "C",
  email text collate "C",
  phone text collate "C",
  notes text collate "C",
  active boolean,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.hosts is 'Schola: hosts (organizations or people hosting offerings).';

create table public.venues (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name text collate "C",
  room text collate "C",
  street text collate "C",
  city text collate "C",
  state text collate "C",
  zip text collate "C",
  capacity integer,
  accessibility_notes text collate "C",
  directions text collate "C",
  active boolean,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.venues is 'Schola: places where offerings meet.';

create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name text collate "C",
  mime_type text collate "C",
  size bigint,
  purpose text collate "C",
  offering_id uuid,
  presenter_id uuid,
  blob_key text collate "C",
  extra jsonb not null default '{}'::jsonb
);
comment on table public.attachments is 'Schola: pictures and files; the bytes are in the Storage bucket "attachments" under blob_key.';

create table public.offerings (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  term_id uuid,
  number text collate "C",
  title text collate "C",
  subtitle text collate "C",
  description text collate "C",
  catalog_blurb text collate "C",
  kind text collate "C",
  category text collate "C",
  status text collate "C",
  presenter_ids jsonb,
  host_id uuid,
  venue_id uuid,
  location_note text collate "C",
  schedule jsonb,
  capacity integer,
  fee_cents bigint,
  member_fee_cents bigint,
  door_price_cents bigint,
  presenter_fee_cents bigint,
  other_cost_cents bigint,
  -- NULL here = follow the settings; an explicit "no deadline" is kept in extra.
  registration_closes date,
  image_url text collate "C",
  image_attachment_id uuid,
  image_credit text collate "C",
  catalog_order integer,
  featured boolean,
  custom jsonb,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.offerings is 'Schola: courses, lectures, workshops, trips... Money columns are in cents.';

create table public.people (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  first_name text collate "C",
  last_name text collate "C",
  email text collate "C",
  phone text collate "C",
  street text collate "C",
  city text collate "C",
  state text collate "C",
  zip text collate "C",
  birth_date date,
  member_status text collate "C",
  member_since date,
  emergency_contact_name text collate "C",
  emergency_contact_phone text collate "C",
  accessibility_needs text collate "C",
  contact_prefs jsonb,
  how_heard text collate "C",
  notes text collate "C",
  merged_into_id uuid,
  not_duplicate_of_ids jsonb,
  custom jsonb,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.people is 'Schola: students and contacts. Read through people_visible, which hides contact details from roles without people.viewContact.';

create table public.registrations (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  person_id uuid,
  term_id uuid,
  source text collate "C",
  status text collate "C",
  confirmation_code text collate "C",
  submitted_at timestamptz,
  entered_by_user_id uuid,
  total_cents bigint,
  confirmation jsonb,
  notes text collate "C",
  custom jsonb,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.registrations is 'Schola: registrations (one per form submitted); see enrollments for the offerings.';

create table public.enrollments (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  registration_id uuid,
  person_id uuid,
  offering_id uuid,
  price_cents bigint,
  status text collate "C",
  waitlist_position integer,
  custom jsonb,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.enrollments is 'Schola: one person in one offering (enrolled, waitlisted or cancelled).';

create table public.batches (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  label text collate "C",
  prepared_by_name text collate "C",
  prepared_at timestamptz,
  deposited_on date,
  notes text collate "C",
  counted_cents bigint,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.batches is 'Schola: bank deposits of checks and cash.';

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  person_id uuid,
  registration_id uuid,
  offering_id uuid,
  term_id uuid,
  kind text collate "C",
  method text collate "C",
  amount_cents bigint,
  received_on date,
  check_number text collate "C",
  reference text collate "C",
  batch_id uuid,
  recorded_by_user_id uuid,
  notes text collate "C",
  reverses_payment_id uuid,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.payments is 'Schola: money received (refunds are negative amounts of kind ''refund''), in cents.';

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  offering_id uuid,
  term_id uuid,
  presenter_id uuid,
  kind text collate "C",
  payee text collate "C",
  amount_cents bigint,
  paid_on date,
  check_number text collate "C",
  notes text collate "C",
  method text collate "C",
  extra jsonb not null default '{}'::jsonb
);
comment on table public.expenses is 'Schola: money paid out, in cents.';

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  offering_id uuid,
  session_date date,
  held boolean,
  walk_in_count integer,
  notes text collate "C",
  recorded_by_user_id uuid,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.sessions is 'Schola: meetings of offerings, created when attendance is first taken.';

create table public.attendance (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  offering_id uuid,
  session_date date,
  person_id uuid,
  present boolean,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.attendance is 'Schola: one registered person at one meeting.';

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  channel text collate "C",
  purpose text collate "C",
  subject text collate "C",
  recipient_count integer,
  term_id uuid,
  offering_ids jsonb,
  status text collate "C",
  sent_at timestamptz,
  sent_by_user_id uuid,
  error text collate "C",
  extra jsonb not null default '{}'::jsonb
);
comment on table public.messages is 'Schola: emails, texts and letters sent (or handed off).';

create table public.audit (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  at timestamptz,
  user_id uuid,
  user_name text collate "C",
  action text collate "C",
  collection text collate "C",
  record_id text collate "C",
  summary text collate "C",
  extra jsonb not null default '{}'::jsonb
);
comment on table public.audit is 'Schola: the audit trail. Staff can add entries for themselves; nobody can change them.';

-- ─────────────────────────────────────────────────────────────────────────────
-- Indexes on every reference and on what the app looks things up by
-- ─────────────────────────────────────────────────────────────────────────────

create index app_users_email_idx on public.app_users (lower(email));
create index app_users_presenter_idx on public.app_users (presenter_id);
create index terms_sequence_idx on public.terms (sequence);
create index presenters_name_idx on public.presenters (name);
create index attachments_offering_idx on public.attachments (offering_id);
create index attachments_presenter_idx on public.attachments (presenter_id);
create index offerings_term_idx on public.offerings (term_id);
create index offerings_status_idx on public.offerings (status);
create index offerings_host_idx on public.offerings (host_id);
create index offerings_venue_idx on public.offerings (venue_id);
create index offerings_presenter_ids_idx on public.offerings using gin (presenter_ids);
create index people_last_first_idx on public.people (last_name, first_name);
create index people_email_idx on public.people (lower(email));
create index people_merged_idx on public.people (merged_into_id);
create index registrations_person_idx on public.registrations (person_id);
create index registrations_term_idx on public.registrations (term_id);
create index registrations_code_idx on public.registrations (confirmation_code);
create index registrations_submitted_idx on public.registrations (submitted_at);
create index enrollments_offering_status_idx on public.enrollments (offering_id, status);
create index enrollments_person_idx on public.enrollments (person_id);
create index enrollments_registration_idx on public.enrollments (registration_id);
create index payments_person_idx on public.payments (person_id);
create index payments_registration_idx on public.payments (registration_id);
create index payments_offering_idx on public.payments (offering_id);
create index payments_term_idx on public.payments (term_id);
create index payments_batch_idx on public.payments (batch_id);
create index payments_received_idx on public.payments (received_on);
create index payments_reverses_idx on public.payments (reverses_payment_id);
create index expenses_offering_idx on public.expenses (offering_id);
create index expenses_term_idx on public.expenses (term_id);
create index expenses_presenter_idx on public.expenses (presenter_id);
create index sessions_offering_date_idx on public.sessions (offering_id, session_date);
create index attendance_offering_date_idx on public.attendance (offering_id, session_date, person_id);
create index attendance_person_idx on public.attendance (person_id);
create index messages_term_idx on public.messages (term_id);
create index audit_at_idx on public.audit (at);
create index audit_record_idx on public.audit (record_id);
create index audit_user_idx on public.audit (user_id);
