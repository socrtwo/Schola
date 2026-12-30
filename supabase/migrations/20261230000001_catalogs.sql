-- Schola 2 on Supabase: the catalog, its cover and its pictures (December 2026).
--
--   * New table catalogs: one per term, with its sections, its cover and a
--     note of the copy that was printed.
--   * app_users.catalog_limits: the parts of the catalog a catalog editor may
--     change, when an administrator has limited them.
--   * offerings.topics (what each meeting is about) and offerings.minimum;
--     settings.days_off (days on which the school does not meet).
--   * Visitors may open the pictures of published offerings, the school's logo
--     and finished catalogs that were put on the website; no other file.
--
-- A project set up before this file existed: run supabase/updates/
-- schola-update-5.sql once (it holds this file).

alter table public.app_users add column catalog_limits jsonb;
alter table public.offerings add column topics jsonb;
alter table public.offerings add column minimum integer;
alter table public.settings add column days_off jsonb;

create table public.catalogs (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  term_id uuid,
  name text collate "C",
  status text collate "C",
  look jsonb,
  sections jsonb,
  cover jsonb,
  printed jsonb,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.catalogs is 'Schola: the catalog of each term: its sections, its cover and the copy that was printed.';
create index catalogs_term_idx on public.catalogs (term_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- Limits of a catalog editor (src/core/catalog/limits.ts; the same rules)
-- ─────────────────────────────────────────────────────────────────────────────

-- The caller's limits for a permission; null = none. They count only while the
-- catalog editor's role is the one that gives the permission.
create or replace function public.schola_catalog_limits(p text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when jsonb_typeof(u.catalog_limits) is distinct from 'object' then null
    when exists (
      select 1 from public.schola_role_permissions rp
      join public.schola_roles r on r.role = rp.role
      where jsonb_typeof(u.roles) = 'array' and u.roles ? rp.role and rp.role <> 'catalog-editor'
        and r.scope is null and rp.permission = p) then null
    else u.catalog_limits
  end
  from public.app_users u
  where u.auth_user_id = auth.uid() and u.active is true
  limit 1
$$;

-- Is this value (an offering kind, a section) in that list of the limits? No limits = yes.
create or replace function public.schola_within_limits(limits jsonb, list text, value text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select limits is null or (jsonb_typeof(limits -> list) = 'array' and limits -> list ? value)
$$;

create or replace function public.schola_guard_catalogs()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  f text;
  editor boolean;
  limits jsonb;
  a jsonb;
  b jsonb;
  k text;
begin
  if not public.schola_is_end_user() or public.schola_raw_write() then
    return new;
  end if;
  editor := public.schola_has_permission('catalog.edit');
  limits := public.schola_catalog_limits('catalog.edit');

  if tg_op = 'INSERT' then
    if new.cover is not null and new.cover <> 'null'::jsonb and not public.schola_has_permission('catalog.cover.edit') then
      raise exception 'Your account may not make the cover of the catalog. Nothing was saved.' using errcode = '42501';
    end if;
    if (not editor or limits is not null) and (coalesce(new.sections, '[]'::jsonb) <> '[]'::jsonb or new.printed is not null and new.printed <> 'null'::jsonb) then
      raise exception 'Your account may not begin the catalog of a term. Nothing was saved.' using errcode = '42501';
    end if;
    return new;
  end if;

  foreach f in array public.schola_changed_fields(to_jsonb(old), to_jsonb(new)) loop
    if f = 'cover' then
      if public.schola_has_permission('catalog.cover.edit') then
        continue;
      end if;
      raise exception 'Your account may not change the cover of the catalog. Nothing was saved.' using errcode = '42501';
    end if;
    if editor and limits is null then
      continue;
    end if;
    if not editor then
      raise exception 'Your account may change only the cover of the catalog (not %). Nothing was saved.', f using errcode = '42501';
    end if;
    if f <> 'sections' then
      raise exception 'Your account may change only some sections of the catalog (not %). Nothing was saved.', f using errcode = '42501';
    end if;
    if jsonb_typeof(old.sections) is distinct from 'array' or jsonb_typeof(new.sections) is distinct from 'array'
       or jsonb_array_length(old.sections) <> jsonb_array_length(new.sections) then
      raise exception 'Your account may not add or remove sections of the catalog. Nothing was saved.' using errcode = '42501';
    end if;
    for i in 0 .. jsonb_array_length(new.sections) - 1 loop
      a := old.sections -> i;
      b := new.sections -> i;
      if a is not distinct from b then
        continue;
      end if;
      foreach k in array array['id', 'key', 'type', 'include', 'newPage', 'kinds', 'policyId'] loop
        if (a -> k) is distinct from (b -> k) then
          raise exception 'Your account may change the words of its sections, not how the catalog is put together. Nothing was saved.' using errcode = '42501';
        end if;
      end loop;
      if not public.schola_within_limits(limits, 'sections', a ->> 'key') then
        raise exception 'The section “%” is not among the parts of the catalog your account may change. Nothing was saved.', coalesce(nullif(a ->> 'heading', ''), a ->> 'key')
          using errcode = '42501';
      end if;
    end loop;
  end loop;
  return new;
end;
$$;

-- An editor with limits corrects what the catalog says about the presenters of their own offerings.
create or replace function public.schola_guard_presenters()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  f text;
  limits jsonb;
begin
  if not public.schola_is_end_user() or public.schola_raw_write() then
    return coalesce(new, old);
  end if;
  limits := public.schola_catalog_limits('presenters.edit');
  if limits is null then
    return coalesce(new, old);
  end if;
  if tg_op <> 'UPDATE' then
    raise exception 'Your account may change only some parts of the catalog, and cannot add or remove presenters. Nothing was saved.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.offerings o
    where jsonb_typeof(o.presenter_ids) = 'array' and o.presenter_ids ? old.id::text and public.schola_within_limits(limits, 'kinds', o.kind)
  ) then
    raise exception 'This presenter is not in the parts of the catalog your account may change. Nothing was saved.' using errcode = '42501';
  end if;
  foreach f in array public.schola_changed_fields(to_jsonb(old), to_jsonb(new)) loop
    if f not in ('name', 'sort_name', 'bio', 'photo_url', 'photo_attachment_id', 'website') then
      raise exception 'Your account may change only what the catalog says about a presenter (not %). Nothing was saved.', f using errcode = '42501';
    end if;
  end loop;
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['catalogs'] loop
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
create trigger schola_50_guard before insert or update on public.catalogs
  for each row execute function public.schola_guard_catalogs();
create trigger schola_50_guard before insert or update or delete on public.presenters
  for each row execute function public.schola_guard_presenters();

create policy "offerings.view reads catalogs" on public.catalogs for select to authenticated
  using ((select public.schola_has_permission('offerings.view')));
create policy "catalog.edit or catalog.cover.edit begins a catalog" on public.catalogs for insert to authenticated
  with check ((select public.schola_has_permission('catalog.edit')) or (select public.schola_has_permission('catalog.cover.edit')));
create policy "catalog.edit or catalog.cover.edit changes catalogs" on public.catalogs for update to authenticated
  using ((select public.schola_has_permission('catalog.edit')) or (select public.schola_has_permission('catalog.cover.edit')));
create policy "catalog.edit without limits removes catalogs" on public.catalogs for delete to authenticated
  using ((select public.schola_has_permission('catalog.edit')) and (select public.schola_catalog_limits('catalog.edit')) is null);

-- ─────────────────────────────────────────────────────────────────────────────
-- Settings: the policy pages are not among the parts an editor can be limited
-- to; days off belong to whoever looks after the terms.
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
      when f = 'policies' then public.schola_has_permission('catalog.edit') and public.schola_catalog_limits('catalog.edit') is null
      when f = 'communications' then public.schola_has_permission('communications.send') or public.schola_has_permission('publicity.edit')
      when f in ('current_term_id', 'term_system', 'days_off') then public.schola_has_permission('terms.edit')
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
-- Offerings: the subjects of the meetings are catalog text, the fewest people
-- one of the details; an editor with limits changes only the kinds they have.
-- ─────────────────────────────────────────────────────────────────────────────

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
    if texts and not public.schola_within_limits(public.schola_catalog_limits('catalog.edit'), 'kinds', old.kind) then
      raise exception 'This offering is not in the parts of the catalog your account may change. Nothing was saved.' using errcode = '42501';
    end if;
    if texts and f in (
      'title', 'subtitle', 'description', 'catalog_blurb', 'image_url', 'image_attachment_id', 'image_credit',
      'catalog_order', 'featured', 'topics'
    ) then
      continue;
    end if;
    if details and f in (
      'number', 'schedule', 'capacity', 'minimum', 'fee_cents', 'member_fee_cents', 'door_price_cents'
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
-- What visitors may open without signing in
-- ─────────────────────────────────────────────────────────────────────────────

-- Finished catalogs that were put on the website (src/core/catalog/publicFiles.ts; the same rules).
create or replace function public.schola_public_catalogs()
returns table (attachment_id text, name text, term_id uuid, term_name text, printed_on text)
language sql
stable
security definer
set search_path = ''
as $$
  select c.printed ->> 'attachmentId', c.name, c.term_id, t.name, c.printed ->> 'on'
  from public.catalogs c
  left join public.terms t on t.id = c.term_id
  where c.status = 'final' and jsonb_typeof(c.printed) = 'object'
    and c.printed -> 'onWebsite' = 'true'::jsonb and c.printed ->> 'attachmentId' is not null
    and t.status is distinct from 'archived'
$$;

-- May anybody open the file with this name in the bucket "attachments"?
create or replace function public.schola_is_public_file(file_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.attachments a
    where a.blob_key = file_name and (
      exists (
        select 1 from public.offerings o
        left join public.terms t on t.id = o.term_id
        where o.status = 'published' and t.status is distinct from 'archived' and (
          o.image_attachment_id = a.id
          or exists (select 1 from public.presenters p
                     where p.photo_attachment_id = a.id and jsonb_typeof(o.presenter_ids) = 'array' and o.presenter_ids ? p.id::text)))
      or exists (select 1 from public.settings s where s.org ->> 'logoAttachmentId' = a.id::text)
      or exists (select 1 from public.schola_public_catalogs() c where c.attachment_id = a.id::text)
    )
  )
$$;

drop policy if exists "Schola: visitors open published pictures and catalogs" on storage.objects;
create policy "Schola: visitors open published pictures and catalogs" on storage.objects for select to anon, authenticated
  using (bucket_id = 'attachments' and public.schola_is_public_file(name));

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
            'imageKey', (select a.blob_key from public.attachments a where a.id = o.image_attachment_id),
            'topics', case when jsonb_typeof(o.topics) = 'array' then o.topics end,
            'featured', o.featured, 'catalogOrder', o.catalog_order))
          || (public.schola_offering_window_shape(o) - 'status' - 'schedule'),
        'term', case when t.id is null then null else jsonb_build_object(
            'id', t.id, 'name', t.name, 'sequence', t.sequence, 'status', t.status,
            'registrationOpens', to_char(t.registration_opens, 'YYYY-MM-DD'),
            'registrationCloses', to_char(t.registration_closes, 'YYYY-MM-DD')) end,
        'presenters', coalesce((
          select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name', p.name, 'bio', p.bio, 'photoUrl', nullif(p.photo_url, ''),
                             'photoKey', (select a.blob_key from public.attachments a where a.id = p.photo_attachment_id)))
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
    'timezone', s.timezone,
    'directory', case when public.schola_js_truthy(s.directory -> 'enabled')
      then s.directory - 'enabled' - 'studentNumberPattern' end,
    'logoKey', (select a.blob_key from public.attachments a where a.id::text = s.org ->> 'logoAttachmentId'),
    'catalogs', (
      select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'termId', c.term_id, 'termName', c.term_name, 'key', a.blob_key, 'fileName', a.name, 'size', a.size)
                                order by c.printed_on desc, c.name), '[]'::jsonb)
      from public.schola_public_catalogs() c
      join public.attachments a on a.id::text = c.attachment_id
    )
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
    'schemaVersion', 5,
    'hasSettings', exists (select 1 from public.settings),
    'hasAdmin', exists (
      select 1 from public.app_users u
      where u.active is true and jsonb_typeof(u.roles) = 'array' and u.roles ? 'admin' and u.auth_user_id is not null)
  )
$$;

revoke execute on function
  public.schola_catalog_limits(text), public.schola_within_limits(jsonb, text, text),
  public.schola_guard_catalogs(), public.schola_guard_presenters(), public.schola_public_catalogs()
from public, anon;
grant execute on function public.schola_catalog_limits(text), public.schola_within_limits(jsonb, text, text) to authenticated, service_role;
revoke execute on function public.schola_is_public_file(text) from public;
grant execute on function public.schola_is_public_file(text) to anon, authenticated, service_role;
