-- Row-level security: what each role can see and change, enforced by the
-- database. Everything is rolled back at the end. Fictional names only.
\set ON_ERROR_STOP 1
\o /dev/null
begin;

-- ── Fixtures (as the database owner) ───────────────────────────────────────
select schola_test.seed_settings('{}', '[
  {"key": "medical", "label": "Medical notes", "entity": "person", "type": "text", "sensitive": true},
  {"key": "tshirt", "label": "T-shirt size", "entity": "person", "type": "text"}]');
insert into public.presenters (id, name, bio, default_fee_cents, tax_form_on_file, active, custom) values
  ('00000000-0000-4000-8000-00000000a001', 'Presenter One', 'Teaches watercolor.', 0, false, true, '{}'),
  ('00000000-0000-4000-8000-00000000a002', 'Presenter Two', 'Teaches history.', 0, false, true, '{}');
select schola_test.make_offering('Watercolor', 10, 8500, null, null, null, '["00000000-0000-4000-8000-00000000a001"]') as o1 \gset
select schola_test.make_offering('History', 10, 8500, null, null, null, '["00000000-0000-4000-8000-00000000a002"]') as o2 \gset
select schola_test.make_person('Ann', 'Alpha', 'ann@example.org', '555-0100') as pa \gset
select schola_test.make_person('Ben', 'Beta', 'ben@example.org', '555-0101') as pb \gset
select schola_test.make_person('Cal', 'Gamma', 'cal@example.org', '555-0102') as pc \gset
update public.people set custom = '{"medical": "Uses a cane", "tshirt": "L"}', street = '1 Example Way',
       extra = '{"birth_date": "not a date", "+favorite": "tea"}'
  where id = :'pa';
insert into public.enrollments (person_id, offering_id, price_cents, status, waitlist_position, custom)
values (:'pa', :'o1', 8500, 'enrolled', null, '{}'), (:'pb', :'o2', 8500, 'enrolled', null, '{}');
insert into public.expenses (kind, payee, amount_cents) values ('venue', 'Example Hall', 10000);

select schola_test.make_user('admin@example.org', '["admin"]') as admin \gset
select schola_test.make_user('registrar@example.org', '["registrar"]') as registrar \gset
select schola_test.make_user('assistant@example.org', '["assistant-registrar"]') as assistant \gset
select schola_test.make_user('treasurer@example.org', '["treasurer"]') as treasurer \gset
select schola_test.make_user('chair@example.org', '["program-chair"]') as chair \gset
select schola_test.make_user('catalog@example.org', '["catalog-editor"]') as catalog \gset
select schola_test.make_user('catalogplus@example.org', '["catalog-editor", "catalog-details"]') as catalogplus \gset
select schola_test.make_user('addononly@example.org', '["catalog-details", "executive"]') as addononly \gset
select schola_test.make_user('publicity@example.org', '["publicity"]') as publicity \gset
select schola_test.make_user('presenter@example.org', '["presenter"]', '00000000-0000-4000-8000-00000000a001') as presenter \gset
select schola_test.make_user('door@example.org', '["door-volunteer"]') as door \gset
select schola_test.make_user('exec@example.org', '["executive"]') as exec \gset
select schola_test.make_user('former@example.org', '["admin"]', null, false) as former \gset
insert into auth.users (id, email) values ('00000000-0000-4000-8000-00000000f00d', 'stranger@example.org');
insert into public.payments (person_id, kind, method, amount_cents, received_on, recorded_by_user_id)
values (:'pa', 'registration', 'check', 8500, '2026-01-05', schola_test.app_user_id(:'treasurer'));

-- ── The public (anon key, not signed in) ───────────────────────────────────
select schola_test.anon();
select schola_test.fails('select * from public.people', '42501', 'the public cannot read people');
select schola_test.fails('select * from public.people_visible', '42501', 'the public cannot read people_visible');
select schola_test.fails('select * from public.offerings', '42501', 'the public cannot read offerings directly');
select schola_test.fails('select * from public.app_users', '42501', 'the public cannot read accounts');
select schola_test.fails('select * from public.payments', '42501', 'the public cannot read payments');
select schola_test.fails($sql$insert into public.people (first_name) values ('Mallory')$sql$, '42501', 'the public cannot add people directly');
select schola_test.fails($sql$select public.schola_has_permission('people.view')$sql$, '42501', 'the public cannot call the internal helpers');
select schola_test.fails($sql$select public.claim_first_admin('Me')$sql$, '42501', 'the public cannot claim the first administrator');
select schola_test.ok(jsonb_array_length(public.public_list_offerings() -> 'offerings') = 2, 'the public can list the published catalog');

-- ── Signed in, but no account or a turned-off account: nothing ─────────────
select schola_test.login('00000000-0000-4000-8000-00000000f00d');
select schola_test.ok(schola_test.count_rows('select * from public.settings') = 0
  and schola_test.count_rows('select * from public.offerings') = 0
  and schola_test.count_rows('select * from public.people_visible') = 0,
  'a sign-in login without a Schola account sees nothing');
select schola_test.login(:'former');
select schola_test.ok(schola_test.count_rows('select * from public.settings') = 0
  and schola_test.count_rows('select * from public.app_users') = 1
  and schola_test.count_rows('select * from public.people_visible') = 0,
  'a turned-off administrator sees only their own account row');
select schola_test.fails($sql$insert into public.hosts (name) values ('Example Library')$sql$, '42501',
  'a turned-off administrator cannot change anything');

-- ── Administrator: everything ─────────────────────────────────────────────
select schola_test.login(:'admin');
select schola_test.ok(schola_test.count_rows('select * from public.people') = 3
  and schola_test.count_rows('select * from public.payments') = 1
  and schola_test.count_rows('select * from public.expenses') = 1
  and schola_test.count_rows('select * from public.app_users') = 13,
  'an administrator reads everything');
select schola_test.ok((select email = 'ann@example.org' and custom ? 'medical' and extra ? '+favorite'
                       from public.people_visible where id = :'pa'),
  'an administrator sees contact details and sensitive fields');
insert into public.hosts (name) values ('Example Library');
select schola_test.ok(true, 'an administrator adds a host');
select schola_test.ok((select count(*) = 50 from public.schola_my_permissions()), 'an administrator holds all 50 permissions');

-- ── Registrar ─────────────────────────────────────────────────────────────
select schola_test.login(:'registrar');
select schola_test.ok((select email = 'ann@example.org' from public.people_visible where id = :'pa'),
  'a registrar sees contact details (people.viewContact)');
select schola_test.ok(schola_test.affected(format('update public.people set phone = %L where id = %L', '555-0199', :'pb')) = 1,
  'a registrar changes a person');
select schola_test.ok(schola_test.count_rows('select * from public.expenses') = 0, 'a registrar does not see expenses');
-- Importing people from a CSV file (people.import): ordinary inserts and updates, no restore header.
select schola_test.ok(exists (select 1 from public.schola_my_permissions() where permission = 'people.import'),
  'a registrar holds people.import');
insert into public.people (first_name, last_name, email, member_status, contact_prefs, custom)
values ('Imported', 'Person', 'imported@example.org', 'non-member', '{"email": true, "sms": false, "mail": true}', '{}');
select schola_test.ok(schola_test.affected(format('update public.people set city = %L where id = %L and city is null', 'Springfield', :'pc')) = 1
  and schola_test.affected($sql$delete from public.people where email = 'imported@example.org'$sql$) = 1,
  'a registrar adds people, fills in missing details and can take an addition back (what the CSV import and its undo do)');
select schola_test.raw_header(true);
select schola_test.fails(format($sql$insert into public.people (id, first_name, last_name) values (%L, 'Raw', 'Copy')$sql$,
  '00000000-0000-4000-8000-00000000b0b0'), '42501', 'a registrar still cannot restore-style write people (administrators only)');
select schola_test.raw_header(false);
select schola_test.fails($sql$insert into public.hosts (name) values ('Elsewhere')$sql$, '42501', 'a registrar cannot add hosts');
select schola_test.fails(format('update public.settings set registration = registration || %L', '{"lateFeeCents": 1}'), '42501',
  'a registrar cannot change the registration rules');
select schola_test.ok(schola_test.count_rows('select * from public.app_users') = 1, 'a registrar sees only their own account');
select schola_test.ok(schola_test.affected(format('update public.app_users set display_name = %L where auth_user_id = %L', 'Reg', :'registrar')) = 1,
  'a registrar changes their own display name');
select schola_test.fails(format('update public.app_users set roles = %L where auth_user_id = %L', '["admin"]', :'registrar'), '42501',
  'a registrar cannot give themselves more roles');
select schola_test.fails(format('update public.app_users set auth_user_id = %L where auth_user_id = %L', :'admin', :'registrar'), '42501',
  'nobody can relink their account to another login');
-- Audit trail: entries about yourself only, never changed or removed.
insert into public.audit (at, user_id, action, summary) values (now(), schola_test.app_user_id(:'registrar'), 'update', 'Changed a person.');
select schola_test.ok(true, 'a registrar adds an audit entry about themselves');
select schola_test.fails(format($sql$insert into public.audit (at, user_id, action, summary) values (now(), %L, 'delete', 'Fake.')$sql$,
  schola_test.app_user_id(:'admin')), '42501', 'nobody can add audit entries in someone else''s name');
select schola_test.ok(schola_test.affected('update public.audit set summary = ''Edited''') = 0
  and schola_test.affected('delete from public.audit') = 0,
  'audit entries cannot be changed or removed');
select schola_test.ok(schola_test.count_rows('select * from public.audit') = 1, 'a registrar reads only their own audit entries');

-- ── Treasurer: people without contact details ─────────────────────────────
select schola_test.login(:'treasurer');
select schola_test.ok(schola_test.count_rows('select * from public.people') = 0, 'a treasurer cannot read the people table itself');
select schola_test.ok(schola_test.count_rows('select * from public.people_visible') = 3, 'a treasurer reads every person through people_visible');
select schola_test.ok((select email is null and phone is null and street is null and birth_date is null and notes is null
                              and first_name = 'Ann' and custom = '{"tshirt": "L"}'::jsonb and extra = '{}'::jsonb
                       from public.people_visible where id = :'pa'),
  'contact details, sensitive custom fields and details kept aside are hidden without people.viewContact');
select schola_test.ok(schola_test.count_rows('select * from public.payments') = 1
  and schola_test.count_rows('select * from public.expenses') = 1, 'a treasurer reads payments and expenses');
select schola_test.ok(schola_test.affected(format('update public.people set first_name = %L', 'Z')) = 0,
  'a treasurer cannot change people');
insert into public.batches (label, prepared_by_name, prepared_at, deposited_on, counted_cents) values ('Deposit 1', 'Treasurer', now(), null, 8500);
select schola_test.ok(true, 'a treasurer adds a deposit batch');

-- ── Program chair ─────────────────────────────────────────────────────────
select schola_test.login(:'chair');
select schola_test.ok(schola_test.affected(format('update public.offerings set capacity = 12 where id = %L', :'o1')) = 1,
  'a program chair changes an offering''s capacity');
select schola_test.ok(schola_test.count_rows('select * from public.people_visible') = 2
  and (select bool_and(email is null) from public.people_visible),
  'a program chair (rosters.view) sees only people with a place, without contact details');
select schola_test.ok(schola_test.affected('update public.settings set current_term_id = null') = 1,
  'a program chair sets the current term');
select schola_test.fails(format('update public.settings set policies = %L', '[]'), '42501',
  'a program chair cannot change the policy pages');

-- ── Catalog editor ────────────────────────────────────────────────────────
select schola_test.login(:'catalog');
select schola_test.ok(schola_test.affected(format('update public.offerings set description = %L, featured = true where id = %L',
  'Paint with water.', :'o1')) = 1, 'a catalog editor changes catalog text');
select schola_test.fails(format('update public.offerings set fee_cents = 1 where id = %L', :'o1'), '42501',
  'a catalog editor cannot change prices');
select schola_test.ok(schola_test.affected(format('update public.settings set policies = %L', '[]')) = 1,
  'a catalog editor changes the policy pages');
select schola_test.fails(format('update public.settings set registration = registration || %L', '{"publicFormEnabled": false}'), '42501',
  'a catalog editor cannot change the registration rules');
select schola_test.ok(schola_test.count_rows('select * from public.people_visible') = 0, 'a catalog editor sees no people');
select schola_test.ok(schola_test.affected(format(
  'update public.offerings set title = %L, subtitle = %L, catalog_blurb = %L, image_url = %L, image_credit = %L, catalog_order = 2 where id = %L',
  'Watercolour for Everyone', 'Corrected', 'Paint along.', 'https://example.org/paint.jpg', 'Photo: A. Example', :'o1')) = 1,
  'a catalog editor corrects an offering''s title, text and picture');
select schola_test.ok((select title = 'Watercolour for Everyone' and image_credit = 'Photo: A. Example' from public.offerings where id = :'o1'),
  'the corrected title is saved');
select schola_test.fails(format('update public.offerings set capacity = 99 where id = %L', :'o1'), '42501',
  'a catalog editor cannot change the number of places');
select schola_test.fails(format($sql$update public.offerings set schedule = jsonb_set(schedule, '{date}', '"2030-01-01"') where id = %L$sql$, :'o1'), '42501',
  'a catalog editor cannot change the dates');
select schola_test.fails(format('update public.offerings set member_fee_cents = 1, presenter_fee_cents = 1 where id = %L', :'o1'), '42501',
  'a catalog editor cannot change fees or presenter pay');
select schola_test.fails(format($sql$update public.offerings set number = '999', status = 'cancelled' where id = %L$sql$, :'o1'), '42501',
  'a catalog editor cannot change the number or the status');
select schola_test.fails(format('update public.offerings set venue_id = gen_random_uuid() where id = %L', :'o1'), '42501',
  'a catalog editor cannot change the venue');
select schola_test.fails(format($sql$update public.offerings set title = 'X', capacity = 1 where id = %L$sql$, :'o1'), '42501',
  'a catalog change that also touches the places is refused as a whole');
select schola_test.ok((select title = 'Watercolour for Everyone' and capacity = 12 from public.offerings where id = :'o1'),
  'nothing of a refused change was kept');

-- ── Catalog editor allowed to change prices and dates (catalog-details) ───
select fee_cents as fee0, coalesce(member_fee_cents::text, 'null') as member0, coalesce(door_price_cents::text, 'null') as door0,
  number as number0, schedule::text as schedule0, capacity as capacity0 from public.offerings where id = :'o1' \gset
select schola_test.login(:'catalogplus');
select schola_test.ok(schola_test.affected(format(
  $sql$update public.offerings set title = 'Watercolour, Part 1', number = '777', capacity = 15, fee_cents = 9100, member_fee_cents = 8100,
    door_price_cents = 1000, schedule = '{"kind": "single", "date": "2030-01-08", "start": "10:00", "end": null}' where id = %L$sql$, :'o1')) = 1,
  'a catalog editor who is allowed to changes the number, class size, dates and prices');
select schola_test.ok((select title = 'Watercolour, Part 1' and number = '777' and capacity = 15 and fee_cents = 9100 and member_fee_cents = 8100
    and door_price_cents = 1000 and schedule ->> 'date' = '2030-01-08' from public.offerings where id = :'o1'),
  'those changes are saved');
select schola_test.fails(format('update public.offerings set presenter_fee_cents = 1 where id = %L', :'o1'), '42501',
  'even then, a catalog editor cannot change presenter pay');
select schola_test.fails(format('update public.offerings set other_cost_cents = 1 where id = %L', :'o1'), '42501',
  'even then, a catalog editor cannot change other costs');
select schola_test.fails(format($sql$update public.offerings set status = 'cancelled' where id = %L$sql$, :'o1'), '42501',
  'even then, a catalog editor cannot change the status');
select schola_test.fails(format('update public.offerings set venue_id = gen_random_uuid(), fee_cents = 1 where id = %L', :'o1'), '42501',
  'even then, a change that also touches the venue is refused as a whole');
select schola_test.fails(format($sql$update public.offerings set registration_closes = '2030-01-01' where id = %L$sql$, :'o1'), '42501',
  'even then, a catalog editor cannot change the registration deadline');
select schola_test.fails(format('update public.settings set registration = registration || %L', '{"publicFormEnabled": false}'), '42501',
  'even then, a catalog editor cannot change the registration rules');
select schola_test.ok((select fee_cents = 9100 and status <> 'cancelled' from public.offerings where id = :'o1'),
  'nothing of those refused changes was kept');
select schola_test.login(:'addononly');
select schola_test.ok(schola_test.affected(format('update public.offerings set fee_cents = 1 where id = %L', :'o1')) = 0,
  'the add-on role does nothing without the catalog editor role');
select schola_test.login(:'catalogplus');
select schola_test.ok(schola_test.affected(format(
  'update public.offerings set title = %L, number = %L, schedule = %L, capacity = %L, fee_cents = %L, member_fee_cents = %s, door_price_cents = %s where id = %L',
  'Watercolour for Everyone', :'number0', :'schedule0', :'capacity0', :'fee0', :'member0', :'door0', :'o1')) = 1,
  'a catalog editor who is allowed to puts the details back');

-- ── Publicity ─────────────────────────────────────────────────────────────
select schola_test.login(:'publicity');
select schola_test.ok(schola_test.affected(format('update public.settings set communications = communications || %L',
  '{"weeklyEmailEnabled": true}')) = 1, 'publicity changes the weekly email settings');
select schola_test.ok((select email = 'ann@example.org' from public.people_visible where id = :'pa')
  and (select bool_and(email is not null) from public.people_visible),
  'publicity sees email addresses (people.viewEmail)');
select schola_test.ok((select phone is null and street is null and city is null and birth_date is null and notes is null
                              and emergency_contact_name is null and accessibility_needs is null
                              and custom = '{"tshirt": "L"}'::jsonb and extra = '{}'::jsonb
                       from public.people_visible where id = :'pa')
  and (select bool_and(phone is null) from public.people_visible),
  'publicity does not see phone numbers, addresses, birth dates, notes or sensitive fields');
select schola_test.ok(schola_test.count_rows('select * from public.people') = 0, 'publicity cannot read the people table itself');
select schola_test.ok(schola_test.affected(format('update public.people set email = %L', 'x@example.org')) = 0,
  'publicity cannot change people');

-- ── Assistant registrar: no CSV import ────────────────────────────────────
select schola_test.login(:'assistant');
select schola_test.ok(not exists (select 1 from public.schola_my_permissions() where permission in ('people.import', 'data.import')),
  'an assistant registrar may not import people or restore data');

-- ── Presenter: their own offerings only ───────────────────────────────────
select schola_test.login(:'presenter');
select schola_test.ok(schola_test.count_rows('select * from public.offerings') = 1
  and (select id = :'o1' from public.offerings), 'a presenter sees only their own offerings');
select schola_test.ok(schola_test.count_rows('select * from public.presenters') = 1, 'a presenter sees only their own presenter record');
select schola_test.ok(schola_test.count_rows('select * from public.enrollments') = 1
  and (select person_id = :'pa' from public.enrollments), 'a presenter sees the roster of their own offerings only');
select schola_test.ok(schola_test.count_rows('select * from public.people_visible') = 1
  and (select first_name = 'Ann' and email is null from public.people_visible),
  'a presenter sees only their own students, without contact details');
insert into public.attendance (offering_id, session_date, person_id, present) values (:'o1', '2026-03-02', :'pa', true);
select schola_test.ok(true, 'a presenter takes attendance in their own offering');
select schola_test.fails(format($sql$insert into public.attendance (offering_id, session_date, person_id, present)
                                    values (%L, '2026-03-02', %L, true)$sql$, :'o2', :'pb'), '42501',
  'a presenter cannot take attendance in someone else''s offering');
select schola_test.ok(schola_test.count_rows('select * from public.payments') = 0
  and schola_test.count_rows('select * from public.registrations') = 0, 'a presenter sees no money and no registrations');

-- ── Door volunteer ────────────────────────────────────────────────────────
select schola_test.login(:'door');
insert into public.payments (person_id, kind, method, amount_cents, received_on) values (:'pb', 'door', 'cash', 1000, '2026-03-02');
select schola_test.ok(schola_test.count_rows('select * from public.payments') = 1
  and (select recorded_by_user_id = schola_test.app_user_id(:'door') from public.payments),
  'a door volunteer records a payment and sees only the payments they recorded');
select schola_test.fails(format($sql$insert into public.payments (kind, method, amount_cents, received_on, recorded_by_user_id)
                                    values ('door', 'cash', 1, '2026-03-02', %L)$sql$, schola_test.app_user_id(:'treasurer')), '42501',
  'a door volunteer cannot record a payment in someone else''s name');
select schola_test.ok(schola_test.affected('update public.payments set amount_cents = 1') = 0,
  'a door volunteer cannot change payments afterwards');
select schola_test.ok(schola_test.count_rows('select * from public.people_visible') = 2
  and (select bool_and(phone is null) from public.people_visible), 'a door volunteer sees enrolled people without contact details');

-- ── Executive (read-only) ─────────────────────────────────────────────────
select schola_test.login(:'exec');
select schola_test.ok(schola_test.count_rows('select * from public.offerings') = 2, 'an executive reads offerings');
select schola_test.ok(schola_test.count_rows('select * from public.people_visible') = 0, 'an executive sees no people');
select schola_test.ok(schola_test.affected('update public.offerings set capacity = 1') = 0
  and schola_test.affected('delete from public.offerings') = 0, 'an executive changes nothing');
select schola_test.fails($sql$insert into public.terms (name, code, sequence, status) values ('Fall', 'F', 1, 'planning')$sql$, '42501',
  'an executive cannot add terms');

-- ── Accounts: only users.manage changes roles; sign-in links are protected ─
select schola_test.login(:'admin');
select schola_test.ok(schola_test.affected(format('update public.app_users set roles = %L where auth_user_id = %L', '["registrar", "treasurer"]', :'exec')) = 1,
  'an administrator changes someone''s roles');
select schola_test.fails($sql$insert into public.app_users (email, display_name, roles, active, auth_user_id)
                              values ('x@example.org', 'X', '["admin"]', true, '00000000-0000-4000-8000-00000000f00d')$sql$, '42501',
  'even an administrator cannot link an account to a login directly (only the invitation function can)');

rollback;
