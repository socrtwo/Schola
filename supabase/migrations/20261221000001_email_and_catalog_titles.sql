-- Schola 2 on Supabase: role changes decided by the school (December 2026).
-- Runs after parts 1 to 5; the role permissions that go with it follow in
-- the next *_role_permissions.sql file.
--
--   * Publicity sees people's email addresses, and nothing else of their
--     contact details (the new permission people.viewEmail): people_visible
--     keeps the email column for callers who hold it.
--   * The catalog editor (catalog.edit) may also correct an offering's title.
--   * Registrars may import people from a CSV file (the new permission
--     people.import). The import uses ordinary inserts and updates, which
--     people.edit already allows, so nothing changes here for it.
--
-- A project set up before this file existed: run this file and then the
-- *_role_permissions.sql files dated after it, in name order (Part 11 of
-- docs/SUPABASE-SETUP.md).

-- ─────────────────────────────────────────────────────────────────────────────
-- people_visible: what the app reads people from.
--
-- people.viewContact: every column.
-- people.viewEmail without people.viewContact (publicity): as below, but with
--   the email address.
-- people.view without people.viewContact (treasurer, publicity, reports):
--   names, member status and non-sensitive custom fields; phone, address,
--   birth date, emergency contact, accessibility needs, notes and sensitive
--   custom fields are blank (and the email address too, without
--   people.viewEmail).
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

comment on table public.people is 'Schola: students and contacts. Read through people_visible, which hides contact details from roles without people.viewContact (people.viewEmail: the email address only).';

-- ─────────────────────────────────────────────────────────────────────────────
-- Offerings: the catalog editor may change the catalog text and pictures,
-- now including the title, so that typos anywhere in the catalog can be fixed.
-- The same list is CATALOG_OFFERING_FIELDS in src/core/roles.ts.
--
-- PENDING: whether catalog.edit may also change prices, fees, presenter pay,
-- capacity, dates and times, the meeting schedule, numbering, status, the
-- venue or the host is still being asked of the school. Until then those stay
-- with offerings.edit (the program chair).
-- ─────────────────────────────────────────────────────────────────────────────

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
      'title', 'subtitle', 'description', 'catalog_blurb', 'image_url', 'image_attachment_id', 'image_credit',
      'catalog_order', 'featured'
    )) then
      raise exception 'Your account may change only the catalog text and pictures of an offering (not %). Nothing was saved.', f
        using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;
