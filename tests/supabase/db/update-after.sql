-- After supabase/updates/schola-update-2.sql, -3.sql, -4.sql, -5.sql, -6.sql and -7.sql: nothing the school entered is lost.
create function pg_temp.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAILED: %', label; end if;
  raise notice 'ok - %', label;
end;
$$;
select pg_temp.ok((public.schola_status() ->> 'schemaVersion')::int = 7 and (public.schola_status() ->> 'hasAdmin')::boolean, 'the updates set version 7 and keep the administrator');
select pg_temp.ok((select count(*) from public.people) = 1 and (select count(*) from public.offerings) = 1
  and (select amount_cents = 5000 and fund is null and thanked_on is null from public.payments)
  and (select held and walk_in_count = 3 from public.sessions)
  and (select org ->> 'name' = 'Example Lifelong Learning' and site_pages is null and home is null and directory is null from public.settings), 'the update keeps every record');
select pg_temp.ok(jsonb_array_length(public.public_site() -> 'pages') = 0 and public.public_site() -> 'awards' = 'null'::jsonb, 'the public website starts empty');
select pg_temp.ok(public.public_school_info() -> 'directory' = 'null'::jsonb and public.public_find_people('{"firstName": "Ann", "lastName": "Alpha"}') ->> 'code' = 'lookup-off',
  'nobody can be looked up until the school turns it on');
