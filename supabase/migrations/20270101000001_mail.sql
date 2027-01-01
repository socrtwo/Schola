-- Schola 2 on Supabase: sending the school's emails (January 2027).
--
--   * Four tables that only the server uses: whether sending is on
--     (schola_mail_state), the emails (schola_mailings), who each one goes to
--     (schola_deliveries), and the links with which people leave the mailing
--     list (schola_mail_links). They are not part of a backup, so restoring
--     one never sends anything again, and it switches sending off.
--   * What the function school-mail calls (schola_mail_...), what staff see
--     (mail_...), and leaving the mailing list (public_leave_list).
--   * A clock: every minute the database looks whether something is due and
--     then wakes school-mail (pg_cron and pg_net, both part of Supabase).
--
-- Nothing is sent by running this: an administrator switches sending on in
-- Schola, under Settings -> Email, after installing school-mail.
--
-- A project set up before this file existed: run supabase/updates/
-- schola-update-6.sql once (it holds this file).

create table public.schola_mail_state (
  id boolean primary key default true check (id),
  is_on boolean not null default false,
  -- Registrations from before this moment are not confirmed by themselves.
  since timestamptz,
  site_url text,
  function_url text,
  mail_from text,
  -- With this the function knows the clock.
  clock_key text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  busy_until timestamptz,
  last_run_at timestamptz,
  problem text
);
comment on table public.schola_mail_state is 'Schola: whether the server sends the school''s emails. Changed by Schola''s functions only.';
insert into public.schola_mail_state (id) values (true);

create table public.schola_mailings (
  -- The entry in public.messages has the same id.
  id uuid primary key,
  created_at timestamptz not null default now(),
  key text not null unique,
  kind text not null,
  priority integer not null,
  news boolean not null default false,
  content jsonb not null,
  expires_at timestamptz
);
comment on table public.schola_mailings is 'Schola: the emails the server sends or sent, kept for a year.';

create table public.schola_deliveries (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  mailing_id uuid not null references public.schola_mailings (id) on delete cascade,
  person_id uuid,
  registration_id uuid,
  name text not null,
  email text not null,
  status text not null default 'waiting' check (status in ('waiting', 'sending', 'sent', 'failed', 'stopped')),
  attempts integer not null default 0,
  next_try_at timestamptz not null default now(),
  taken_at timestamptz,
  sent_at timestamptz,
  error text
);
comment on table public.schola_deliveries is 'Schola: to whom each email goes, and whether it went.';
create index schola_deliveries_mailing_idx on public.schola_deliveries (mailing_id);
create index schola_deliveries_open_idx on public.schola_deliveries (next_try_at) where status in ('waiting', 'sending');
create index schola_deliveries_sent_idx on public.schola_deliveries (sent_at) where sent_at is not null;

create table public.schola_mail_links (
  person_id uuid primary key,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
comment on table public.schola_mail_links is 'Schola: the secret part of each person''s link for leaving the mailing list.';

-- Nobody reads or changes them directly, not even signed-in staff.
do $$
declare
  t text;
begin
  foreach t in array array['schola_mail_state', 'schola_mailings', 'schola_deliveries', 'schola_mail_links'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated', t);
    execute format('grant all on table public.%I to service_role', t);
  end loop;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- For the function school-mail only (src/server/supabaseQueue.ts; the same
-- rules as MemoryQueue in src/core/mail/queue.ts)
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.schola_mail_get_state()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('on', is_on, 'since', since, 'siteUrl', site_url, 'clockKey', clock_key) from public.schola_mail_state
$$;

-- One run at a time. false = another one is still working.
create or replace function public.schola_mail_begin()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.schola_mail_state set busy_until = now() + interval '100 seconds' where busy_until is null or busy_until < now();
  return found;
end;
$$;

create or replace function public.schola_mail_report(run_problem text)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.schola_mail_state set busy_until = null, last_run_at = now(), problem = nullif(run_problem, '') where id;
  delete from public.schola_mailings m where m.created_at < now() - interval '1 year'
    and not exists (select 1 from public.schola_deliveries d where d.mailing_id = m.id and d.status in ('waiting', 'sending'));
$$;

-- Puts a mailing in the queue and in the history. false = it was there before under this key.
create or replace function public.schola_mail_add(mailing jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_id uuid := gen_random_uuid();
begin
  insert into public.schola_mailings (id, key, kind, priority, news, content, expires_at)
  values (new_id, mailing ->> 'key', mailing ->> 'kind', (mailing ->> 'priority')::integer, (mailing ->> 'news')::boolean,
          mailing -> 'content', (mailing ->> 'expiresAt')::timestamptz)
  on conflict (key) do nothing;
  if not found then
    return false;
  end if;
  insert into public.messages (id, channel, purpose, subject, recipient_count, term_id, offering_ids, status, sent_by_user_id)
  values (new_id, 'email', mailing ->> 'purpose', mailing #>> '{content,subject}', jsonb_array_length(mailing -> 'to'),
          (mailing ->> 'termId')::uuid, mailing -> 'offeringIds', 'scheduled', (mailing ->> 'userId')::uuid);
  insert into public.schola_deliveries (mailing_id, person_id, registration_id, name, email)
  select new_id, (r ->> 'personId')::uuid, (r ->> 'registrationId')::uuid, r ->> 'name', r ->> 'email'
  from jsonb_array_elements(mailing -> 'to') with ordinality as x(r, i)
  order by i;
  return true;
end;
$$;

create or replace function public.schola_mail_known(keys text[])
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(m.key), '{}') from public.schola_mailings m where m.key = any (keys)
$$;

-- When nothing of a mailing is on its way any more, its entry in the history says how it ended.
create or replace function public.schola_mail_finish(mailing uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  n record;
begin
  select count(*) as total, count(*) filter (where d.status in ('waiting', 'sending')) as open,
         count(*) filter (where d.status in ('failed', 'stopped')) as failed, max(d.sent_at) as last, max(d.error) as error
    into n
  from public.schola_deliveries d where d.mailing_id = mailing;
  if n.total = 0 or n.open > 0 then
    return;
  end if;
  update public.messages m set
    status = case when n.failed = n.total then 'failed' else 'sent' end,
    sent_at = n.last,
    error = case when n.failed = 0 then null when n.total = 1 then n.error else format('%s of %s could not be delivered.', n.failed, n.total) end
  where m.id = mailing;
end;
$$;

create or replace function public.schola_mail_settle(delivery uuid, outcome jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  mailing uuid;
begin
  select d.mailing_id into mailing from public.schola_deliveries d where d.id = delivery;
  if mailing is null then
    return;
  end if;
  -- The last two of a mailing may be settled at the same moment: one after the other, so that one of them sees that it was the last.
  perform 1 from public.schola_mailings m where m.id = mailing for update;
  update public.schola_deliveries d set
    status = outcome ->> 'status',
    taken_at = null,
    error = outcome ->> 'error',
    sent_at = case when outcome ->> 'status' = 'sent' then now() else d.sent_at end,
    next_try_at = coalesce((outcome ->> 'nextTryAt')::timestamptz, d.next_try_at),
    attempts = d.attempts + case when (outcome ->> 'counted')::boolean then 1 else 0 end
  where d.id = delivery;
  perform public.schola_mail_finish(mailing);
end;
$$;

-- The next emails to send; whoever asks at the same time gets others.
create or replace function public.schola_mail_claim(how_many integer, news_too boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  d record;
  taken uuid[];
begin
  for d in
    select x.id, x.status from public.schola_deliveries x join public.schola_mailings m on m.id = x.mailing_id
    where x.status = 'sending' and x.taken_at < now() - interval '10 minutes'
       or x.status = 'waiting' and m.expires_at < now()
  loop
    perform public.schola_mail_settle(d.id, jsonb_build_object('status', 'failed', 'error', case d.status
      when 'sending' then 'The connection broke off while this email was being sent. It may or may not have arrived.'
      else 'Not sent in time. The most likely reasons are the daily limit and a mail account that did not work.' end));
  end loop;

  select array_agg(c.id) into taken from (
    select x.id from public.schola_deliveries x join public.schola_mailings m on m.id = x.mailing_id
    where x.status = 'waiting' and x.next_try_at <= now() and (news_too or not m.news)
    order by m.priority, x.seq
    limit how_many
    for update of x skip locked
  ) c;
  update public.schola_deliveries x set status = 'sending', taken_at = now() where x.id = any (taken);
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', x.id, 'mailingId', m.id, 'kind', m.kind, 'news', m.news, 'content', m.content, 'personId', x.person_id,
        'registrationId', x.registration_id, 'name', x.name, 'email', x.email, 'attempts', x.attempts) order by m.priority, x.seq), '[]'::jsonb)
    from public.schola_deliveries x join public.schola_mailings m on m.id = x.mailing_id
    where x.id = any (taken));
end;
$$;

create or replace function public.schola_mail_sent_since(at timestamptz)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.schola_deliveries d where d.sent_at >= at
$$;

create or replace function public.schola_mail_token(person uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  found_token text;
begin
  insert into public.schola_mail_links (person_id) values (person) on conflict (person_id) do nothing;
  select l.token into found_token from public.schola_mail_links l where l.person_id = person;
  return found_token;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- The clock
-- ─────────────────────────────────────────────────────────────────────────────

-- Every minute, while sending is on: wakes school-mail when something is due, and otherwise every five minutes
-- (for the weekly email and the reminders, which school-mail works out by itself).
create or replace function public.schola_mail_tick()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.schola_mail_state;
  due boolean;
begin
  select * into s from public.schola_mail_state;
  if not s.is_on or s.function_url is null or s.busy_until > now() then
    return;
  end if;
  due := s.last_run_at is null or s.last_run_at < now() - interval '290 seconds'
    or exists (select 1 from public.schola_deliveries d where d.status = 'waiting' and d.next_try_at <= now())
    or exists (
      select 1 from public.registrations r join public.people p on p.id = r.person_id
      where r.created_at >= greatest(s.since, now() - interval '14 days') and r.created_at <= now() - interval '2 minutes'
        and r.status <> 'cancelled' and r.source <> 'import' and r.confirmation ->> 'emailedAt' is null
        and p.email like '%@%' and p.contact_prefs ->> 'email' is distinct from 'false'
        and not exists (select 1 from public.schola_mailings m where m.key = 'confirmation:' || r.id));
  if due then
    execute 'select net.http_post(url := $1, headers := $2, body := $3, timeout_milliseconds := 5000)'
      using s.function_url, jsonb_build_object('Content-Type', 'application/json', 'x-schola-clock', s.clock_key), '{"action": "run"}'::jsonb;
  end if;
end;
$$;

-- Is the clock there and set?
create or replace function public.schola_mail_has_clock()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  is_set boolean;
begin
  if to_regnamespace('net') is null or to_regclass('cron.job') is null then
    return false;
  end if;
  execute 'select exists (select 1 from cron.job where jobname = ''schola-mail'')' into is_set;
  return is_set;
exception when insufficient_privilege then
  return false;
end;
$$;

-- Sets the clock or takes it away. false = pg_cron or pg_net is not installed.
create or replace function public.schola_mail_set_clock(wanted boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if to_regclass('cron.job') is null then
    return false;
  end if;
  if public.schola_mail_has_clock() then
    execute 'select cron.unschedule(''schola-mail'')';
  end if;
  if wanted then
    execute 'select cron.schedule(''schola-mail'', ''* * * * *'', ''select public.schola_mail_tick()'')';
    -- The list of past runs would grow by 1,440 lines a day.
    execute 'select cron.schedule(''schola-mail-tidy'', ''17 4 * * *'', ''delete from cron.job_run_details where end_time < now() - interval ''''3 days'''''')';
  end if;
  return public.schola_mail_has_clock();
end;
$$;

-- Supabase has both, but a new project does not use them yet.
do $$
begin
  create extension if not exists pg_net with schema extensions;
exception when others then
  raise notice 'pg_net could not be switched on here (%). Schola''s guide says how to do it by hand.', sqlerrm;
end;
$$;
do $$
begin
  create extension if not exists pg_cron;
exception when others then
  raise notice 'pg_cron could not be switched on here (%). Schola''s guide says how to do it by hand.', sqlerrm;
end;
$$;

-- For school-mail, which asks the caller for the permission settings.manage first.
create or replace function public.schola_mail_switch_on(site text, function_address text, sender text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.schola_mail_state set
    since = case when is_on then since else now() end,
    is_on = true, site_url = site, function_url = function_address, mail_from = sender, problem = null, busy_until = null
  where id;
  perform public.schola_mail_set_clock(true);
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- For signed-in staff (src/storage/supabase/mail.ts)
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.schola_mail_require(wanted text[])
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from unnest(wanted) as w(p) where public.schola_has_permission(w.p)) then
    raise exception 'Your account may not do this with the school''s emails. Nothing was changed.' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.mail_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.app_users u where u.auth_user_id = auth.uid() and u.active is true) then
    raise exception 'Please sign in first.' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'on', s.is_on, 'since', s.since, 'from', s.mail_from, 'problem', s.problem, 'lastRunAt', s.last_run_at, 'siteUrl', s.site_url,
      'clock', public.schola_mail_has_clock(),
      'waiting', (select count(*) from public.schola_deliveries d where d.status in ('waiting', 'sending')),
      'failed', (select count(*) from public.schola_deliveries d join public.schola_mailings m on m.id = d.mailing_id
                 where d.status = 'failed' and m.created_at > now() - interval '30 days'),
      'sentLastDay', public.schola_mail_sent_since(now() - interval '1 day'))
    from public.schola_mail_state s);
end;
$$;

create or replace function public.mail_off()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.schola_mail_require(array['settings.manage']);
  update public.schola_mail_state set is_on = false, problem = null, busy_until = null where id;
  perform public.schola_mail_set_clock(false);
end;
$$;

create or replace function public.mail_deliveries(message uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform public.schola_mail_require(array['communications.send', 'registrations.edit', 'registrations.enter']);
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'email', d.email, 'status', d.status, 'sentAt', d.sent_at, 'error', d.error) order by d.seq), '[]'::jsonb)
    from public.schola_deliveries d where d.mailing_id = message);
end;
$$;

-- What an email said. Those about one person's registration only for people who see registrations.
create or replace function public.mail_content(message uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  m public.schola_mailings;
begin
  perform public.schola_mail_require(array['communications.send', 'registrations.edit', 'registrations.enter']);
  select * into m from public.schola_mailings x where x.id = message;
  if m.kind in ('confirmation', 'cancelled', 'place') then
    perform public.schola_mail_require(array['registrations.view']);
  end if;
  return m.content;
end;
$$;

-- Tries the ones that failed or were stopped again. Returns how many.
create or replace function public.mail_retry(message uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
  m public.schola_mailings;
begin
  perform public.schola_mail_require(array['communications.send', 'registrations.edit']);
  select * into m from public.schola_mailings x where x.id = message for update;
  if m.id is null then
    return 0;
  end if;
  if m.expires_at < now() + interval '1 day' then
    if m.kind in ('called-off', 'reminder') and m.expires_at < now() then
      raise exception 'It is too late for this email: the day it is about is over. Nothing was changed.' using errcode = 'P0001';
    elsif m.kind not in ('called-off', 'reminder') then
      update public.schola_mailings x set expires_at = now() + interval '2 days' where x.id = message;
    end if;
  end if;
  update public.schola_deliveries d set status = 'waiting', attempts = 0, next_try_at = now(), error = null
  where d.mailing_id = message and d.status in ('failed', 'stopped');
  get diagnostics n = row_count;
  if n > 0 then
    update public.messages x set status = 'scheduled', error = null where x.id = message;
  end if;
  return n;
end;
$$;

-- Stops the ones that are still waiting. Returns how many.
create or replace function public.mail_stop(message uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  perform public.schola_mail_require(array['communications.send', 'registrations.edit']);
  perform 1 from public.schola_mailings x where x.id = message for update;
  update public.schola_deliveries d set status = 'stopped', error = 'Stopped by staff.' where d.mailing_id = message and d.status = 'waiting';
  get diagnostics n = row_count;
  perform public.schola_mail_finish(message);
  return n;
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Leaving the mailing list, with the link in an email
-- ─────────────────────────────────────────────────────────────────────────────

-- Everybody with the same address leaves with them: they all get that one copy. Confirmations still come.
-- null = the link is not known.
create or replace function public.public_leave_list(token text, leave boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  who public.people;
  changed integer;
begin
  select p.* into who from public.schola_mail_links l join public.people p on p.id = l.person_id where l.token = public_leave_list.token;
  if who.id is null or coalesce(who.email, '') = '' then
    return null;
  end if;
  update public.people p set contact_prefs = coalesce(p.contact_prefs, '{}'::jsonb) || jsonb_build_object('weekly', not leave)
  where lower(btrim(p.email)) = lower(btrim(who.email)) and p.contact_prefs ->> 'weekly' is distinct from (not leave)::text
    and (leave or p.contact_prefs ->> 'weekly' is not null);
  get diagnostics changed = row_count;
  if changed > 0 then
    insert into public.audit (at, user_name, action, collection, record_id, summary)
    values (now(), 'From an email', 'update', 'people', who.id::text, case when leave then 'Left the mailing list' else 'Joined the mailing list again' end);
  end if;
  return jsonb_build_object('left', leave, 'email', public.schola_mask_email(who.email));
end;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- A restored backup never sends: an administrator looks at it first
-- ─────────────────────────────────────────────────────────────────────────────

create or replace function public.schola_mail_after_restore()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.schola_raw_write() then
    update public.schola_mail_state set is_on = false, busy_until = null,
      problem = 'Sending was switched off because a backup was restored. Check the records, then switch it on again.'
    where is_on;
    if found then
      update public.schola_deliveries d set status = 'stopped', error = 'Stopped because a backup was restored.' where d.status = 'waiting';
      perform public.schola_mail_set_clock(false);
    end if;
  end if;
  return null;
end;
$$;
create trigger schola_mail_after_restore after insert or update or delete on public.settings
for each statement execute function public.schola_mail_after_restore();

-- Visitors who register are told that an email comes, when it does.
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
    ),
    'emailsConfirmations', coalesce((select m.is_on from public.schola_mail_state m), false)
      and s.communications ->> 'confirmations' is distinct from 'false'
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
    'schemaVersion', 6,
    'hasSettings', exists (select 1 from public.settings),
    'hasAdmin', exists (
      select 1 from public.app_users u
      where u.active is true and jsonb_typeof(u.roles) = 'array' and u.roles ? 'admin' and u.auth_user_id is not null)
  )
$$;

revoke execute on function
  public.schola_mail_get_state(), public.schola_mail_begin(), public.schola_mail_report(text), public.schola_mail_add(jsonb),
  public.schola_mail_known(text[]), public.schola_mail_finish(uuid), public.schola_mail_settle(uuid, jsonb),
  public.schola_mail_claim(integer, boolean), public.schola_mail_sent_since(timestamptz), public.schola_mail_token(uuid),
  public.schola_mail_tick(), public.schola_mail_has_clock(), public.schola_mail_set_clock(boolean),
  public.schola_mail_switch_on(text, text, text), public.schola_mail_require(text[]), public.schola_mail_after_restore()
from public, anon, authenticated;
grant execute on function
  public.schola_mail_get_state(), public.schola_mail_begin(), public.schola_mail_report(text), public.schola_mail_add(jsonb),
  public.schola_mail_known(text[]), public.schola_mail_settle(uuid, jsonb), public.schola_mail_claim(integer, boolean),
  public.schola_mail_sent_since(timestamptz), public.schola_mail_token(uuid), public.schola_mail_switch_on(text, text, text)
to service_role;

revoke execute on function
  public.mail_status(), public.mail_off(), public.mail_deliveries(uuid), public.mail_content(uuid), public.mail_retry(uuid), public.mail_stop(uuid)
from public, anon;
grant execute on function
  public.mail_status(), public.mail_off(), public.mail_deliveries(uuid), public.mail_content(uuid), public.mail_retry(uuid), public.mail_stop(uuid)
to authenticated, service_role;
revoke execute on function public.public_leave_list(text, boolean) from public;
grant execute on function public.public_leave_list(text, boolean) to anon, authenticated, service_role;
