-- Schola 2 on Supabase: reports that people make and keep (December 2026).
--
-- New table: saved_reports. It holds what a report asks for (fields,
-- conditions, grouping), never the figures: those are worked out each time
-- from the records the reader's own account may see.
--
-- A project set up before this file existed: run supabase/updates/
-- schola-update-4.sql once (it holds this file and the next one).

create table public.saved_reports (
  id uuid primary key default gen_random_uuid(),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name text collate "C",
  description text collate "C",
  parts jsonb,
  owner_user_id uuid,
  owner_name text collate "C",
  shared boolean,
  extra jsonb not null default '{}'::jsonb
);
comment on table public.saved_reports is 'Schola: reports people have made and kept (what they ask for, not the figures).';
create index saved_reports_owner_idx on public.saved_reports (owner_user_id);

do $$
declare
  t text;
begin
  foreach t in array array['saved_reports'] loop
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

-- People who see reports read the shared ones and their own, and keep their
-- own. An administrator (storage.manage) looks after all of them; audit.view
-- reads all, as a full backup needs.
create policy "reports.view reads shared reports and one's own" on public.saved_reports for select to authenticated
  using ((select public.schola_has_permission('storage.manage')) or (select public.schola_has_permission('audit.view'))
      or ((select public.schola_has_permission('reports.view')) and (shared is true or owner_user_id = (select public.schola_current_user_id()))));
create policy "reports.view keeps reports of one's own" on public.saved_reports for insert to authenticated
  with check ((select public.schola_has_permission('storage.manage'))
      or ((select public.schola_has_permission('reports.view')) and owner_user_id = (select public.schola_current_user_id())));
create policy "reports.view changes one's own reports" on public.saved_reports for update to authenticated
  using ((select public.schola_has_permission('storage.manage'))
      or ((select public.schola_has_permission('reports.view')) and owner_user_id = (select public.schola_current_user_id())))
  with check ((select public.schola_has_permission('storage.manage'))
      or ((select public.schola_has_permission('reports.view')) and owner_user_id = (select public.schola_current_user_id())));
create policy "reports.view removes one's own reports" on public.saved_reports for delete to authenticated
  using ((select public.schola_has_permission('storage.manage'))
      or ((select public.schola_has_permission('reports.view')) and owner_user_id = (select public.schola_current_user_id())));

-- The public pages also learn the school's time zone, for calendar files with the right times.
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
      then s.directory - 'enabled' - 'studentNumberPattern' end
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
    'schemaVersion', 4,
    'hasSettings', exists (select 1 from public.settings),
    'hasAdmin', exists (
      select 1 from public.app_users u
      where u.active is true and jsonb_typeof(u.roles) = 'array' and u.roles ? 'admin' and u.auth_user_id is not null)
  )
$$;
