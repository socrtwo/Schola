-- Schola 2 on Supabase, part 5 of 5: live updates and file storage.

-- ─────────────────────────────────────────────────────────────────────────────
-- Realtime: changes made on one computer show up on the others without
-- reloading. Supabase Realtime still applies the row-level security above:
-- each person only hears about rows they may read.
-- ─────────────────────────────────────────────────────────────────────────────

do $$
declare
  t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  if (select puballtables from pg_publication where pubname = 'supabase_realtime') then
    return;  -- the publication already covers every table
  end if;
  foreach t in array array[
    'settings', 'app_users', 'terms', 'series', 'presenters', 'hosts', 'venues', 'attachments',
    'offerings', 'people', 'registrations', 'enrollments', 'batches', 'payments', 'expenses',
    'sessions', 'attendance', 'messages', 'audit'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Storage: pictures and files go in the private bucket "attachments". Staff
-- who see offerings can read them; editors can add, replace and remove them.
-- ─────────────────────────────────────────────────────────────────────────────

insert into storage.buckets (id, name, public)
values ('attachments', 'attachments', false)
on conflict (id) do nothing;

create policy "Schola: staff read attachments" on storage.objects for select to authenticated
  using (bucket_id = 'attachments'
    and ((select public.schola_has_permission('offerings.view')) or (select public.schola_has_scoped_permission('offerings.view'))));

create policy "Schola: editors add attachments" on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments' and (select public.schola_can_edit_attachments()));

create policy "Schola: editors replace attachments" on storage.objects for update to authenticated
  using (bucket_id = 'attachments' and (select public.schola_can_edit_attachments()))
  with check (bucket_id = 'attachments' and (select public.schola_can_edit_attachments()));

create policy "Schola: editors remove attachments" on storage.objects for delete to authenticated
  using (bucket_id = 'attachments' and (select public.schola_can_edit_attachments()));
