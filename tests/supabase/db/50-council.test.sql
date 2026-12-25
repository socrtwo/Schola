-- The council's work and the website: bookings, room setups, posters, meetings
-- called off, records, awards, funds, thank-yous, accounts, and what the public
-- sees of it. Everything is rolled back at the end. Fictional names only.
\set ON_ERROR_STOP 1
\o /dev/null
begin;

select schola_test.seed_settings();
select schola_test.make_offering('Watercolor', 10, 8500, null, '{"kind": "single", "date": "2099-03-02", "start": "10:00", "end": "12:00"}') as o1 \gset
select schola_test.make_offering('Plan', 10, 8500, null, null, null, '[]', 'draft') as o2 \gset
select schola_test.make_person('Ann', 'Alpha', 'ann@example.org', '555-0100') as pa \gset
select schola_test.make_user('admin@example.org', '["admin"]') as admin \gset
select schola_test.make_user('info@example.org', '["information-manager"]') as info \gset
select schola_test.make_user('president@example.org', '["president"]') as president \gset
select schola_test.make_user('secretary@example.org', '["secretary"]') as secretary \gset
select schola_test.make_user('treasurer@example.org', '["treasurer"]') as treasurer \gset
select schola_test.make_user('chair@example.org', '["program-chair"]') as chair \gset
select schola_test.make_user('member@example.org', '["curriculum"]') as member \gset
select schola_test.make_user('member2@example.org', '["curriculum"]') as member2 \gset
select schola_test.make_user('rooms@example.org', '["room-setup"]') as rooms \gset
select schola_test.make_user('publicity@example.org', '["publicity"]') as publicity \gset
select schola_test.make_user('awards@example.org', '["awards"]') as awards \gset
select schola_test.make_user('registrar@example.org', '["registrar"]') as registrar \gset
insert into public.payments (id, person_id, kind, method, amount_cents, received_on)
values ('00000000-0000-4000-8000-0000000000d1', :'pa', 'donation', 'check', 5000, '2026-01-05');

-- ── Bookings ───────────────────────────────────────────────────────────────
select schola_test.login(:'member');
insert into public.bookings (id, title, kind, presenter_name, status, booking_date, start_time, honorarium_cents, booked_by_user_id)
values ('00000000-0000-4000-8000-0000000000b1', 'Lighthouses', 'lecture', 'Walter Finch', 'proposed', '2099-04-01', '14:00', 5000, schola_test.app_user_id(:'member'));
select schola_test.ok(true, 'a curriculum committee member proposes a booking');
select schola_test.fails(format($sql$insert into public.bookings (title, status, booked_by_user_id) values ('X', 'accepted', %L)$sql$, schola_test.app_user_id(:'member')),
  '42501', 'a member cannot add an accepted booking');
select schola_test.fails(format($sql$insert into public.bookings (title, status, booked_by_user_id) values ('X', 'proposed', %L)$sql$, schola_test.app_user_id(:'member2')),
  '42501', 'a member cannot add a booking in someone else''s name');
select schola_test.fails($sql$update public.bookings set status = 'tentative'$sql$, '42501', 'a member cannot reserve a date');
select schola_test.fails($sql$update public.bookings set honorarium_authorized_on = '2026-12-25', honorarium_authorized_by = 'Me'$sql$, '42501', 'a member cannot authorize presenter pay');
select schola_test.ok(schola_test.affected($sql$update public.bookings set abstract = 'Who kept the lights burning.'$sql$) = 1, 'a member completes their own booking');
select schola_test.login(:'member2');
select schola_test.ok(schola_test.count_rows('select * from public.bookings') = 1
  and schola_test.affected($sql$update public.bookings set title = 'Mine now'$sql$) = 0, 'other members read the booking grid but cannot change each other''s bookings');
select schola_test.login(:'chair');
select schola_test.ok(schola_test.affected($sql$update public.bookings set status = 'tentative', decided_on = '2026-12-25', decided_by = 'Chair',
  honorarium_authorized_on = '2026-12-25', honorarium_authorized_by = 'Chair'$sql$) = 1, 'the program chair reserves the date and authorizes the pay');
select schola_test.login(:'member');
select schola_test.fails('update public.bookings set honorarium_cents = 50000', '42501', 'authorized pay cannot be raised without a new authorization');
select schola_test.fails($sql$update public.bookings set booking_date = '2099-04-02'$sql$, '42501', 'a reserved date cannot be moved without reserving again');
select schola_test.ok(schola_test.affected($sql$update public.bookings set honorarium_cents = 7500, honorarium_authorized_on = null, honorarium_authorized_by = null,
  booking_date = '2099-04-02', status = 'proposed'$sql$) = 1, 'a member may ask again with a new date and pay');
select schola_test.login(:'chair');
select schola_test.ok(schola_test.affected($sql$update public.bookings set status = 'accepted'$sql$) = 1, 'the program chair accepts a booking');
select schola_test.login(:'member');
select schola_test.fails($sql$update public.bookings set title = 'Other'$sql$, '42501', 'an accepted booking is the program chair''s');
select schola_test.login(:'registrar');
select schola_test.ok(schola_test.affected('delete from public.bookings') = 0, 'only the program chair removes bookings');

-- ── Room setups and posters ────────────────────────────────────────────────
select schola_test.login(:'rooms');
select schola_test.ok(schola_test.affected(format($sql$update public.offerings set setup = '{"layout": "rows", "status": "asked"}' where id = %L$sql$, :'o1')) = 1,
  'room setup notes what a room needs');
select schola_test.fails(format($sql$update public.offerings set title = 'Other' where id = %L$sql$, :'o1'), '42501', 'room setup changes nothing else of an offering');
select schola_test.fails(format($sql$update public.offerings set poster = '{"status": "approved"}' where id = %L$sql$, :'o1'), '42501', 'room setup cannot approve a poster');
select schola_test.login(:'publicity');
select schola_test.ok(schola_test.affected(format($sql$update public.offerings set poster = '{"status": "asked"}' where id = %L$sql$, :'o1')) = 1, 'publicity asks for a poster''s approval');
select schola_test.fails(format($sql$update public.offerings set poster = '{"status": "approved"}' where id = %L$sql$, :'o1'), '42501', 'publicity cannot approve its own poster');
select schola_test.login(:'chair');
select schola_test.ok(schola_test.affected(format($sql$update public.offerings set poster = '{"status": "approved"}' where id = %L$sql$, :'o1')) = 1, 'the program chair approves a poster');

-- ── Meetings called off ────────────────────────────────────────────────────
select schola_test.login(:'president');
insert into public.sessions (id, offering_id, session_date, held, walk_in_count, called_off_reason)
values ('00000000-0000-4000-8000-0000000000e1', :'o1', '2099-03-02', false, 0, 'Snow');
select schola_test.ok(true, 'the president calls a meeting off');
select schola_test.fails(format($sql$insert into public.sessions (offering_id, session_date, held, walk_in_count) values (%L, '2099-03-09', true, 4)$sql$, :'o1'),
  '42501', 'the president does not record attendance');
select schola_test.fails('update public.sessions set walk_in_count = 9', '42501', 'calling off changes nothing else of a meeting');
select schola_test.login(:'publicity');
select schola_test.ok(schola_test.count_rows('select * from public.sessions') = 1, 'publicity sees what is called off');
select schola_test.fails(format($sql$insert into public.sessions (offering_id, session_date, held, walk_in_count) values (%L, '2099-03-09', false, 0)$sql$, :'o1'),
  '42501', 'publicity cannot call a meeting off');

-- ── Records, awards, recordings ────────────────────────────────────────────
select schola_test.login(:'secretary');
insert into public.documents (title, kind, document_date, body, status) values ('Minutes', 'minutes', '2026-12-01', '# Decided', 'draft');
select schola_test.ok(true, 'the secretary adds minutes');
insert into public.videos (id, title, url, recorded_on, permission_on_file, published)
values ('00000000-0000-4000-8000-0000000000f1', 'Bridges', 'https://example.org/v/1', '2026-01-02', true, true),
       ('00000000-0000-4000-8000-0000000000f2', 'Not yet', 'https://example.org/v/2', '2026-01-03', false, false);
select schola_test.ok(schola_test.count_rows('select * from public.awards') = 0, 'the secretary does not see award applications');
select schola_test.login(:'treasurer');
insert into public.documents (title, kind, document_date, body, status) values ('Treasurer''s report', 'report', '2026-12-01', '…', 'final');
select schola_test.fails($sql$insert into public.documents (title, kind, status) values ('Fake minutes', 'minutes', 'final')$sql$, '42501', 'the treasurer files reports, not minutes');
select schola_test.ok(schola_test.affected($sql$update public.documents set title = 'X'$sql$) = 0, 'the treasurer cannot change the records');
select schola_test.login(:'registrar');
select schola_test.ok(schola_test.count_rows('select * from public.awards') = 0
  and schola_test.affected('delete from public.documents') = 0, 'a registrar neither reads award applications nor removes records');
select schola_test.login(:'awards');
insert into public.awards (award_year, applicant_name, college, status) values (2099, 'Nora Ellery', 'Lakeside College', 'applied');
select schola_test.ok(schola_test.count_rows('select * from public.awards') = 1, 'the awards committee keeps the applications');

-- ── Settings: each part to its editor ──────────────────────────────────────
select schola_test.login(:'info');
select schola_test.ok(schola_test.affected($sql$update public.settings set
  site_pages = '[{"slug": "home", "title": "Welcome", "body": "Hello", "inMenu": false, "published": true, "order": 1},
                 {"slug": "secret", "title": "Not yet", "body": "Draft", "inMenu": true, "published": false, "order": 2}]',
  positions = '[{"title": "President", "group": "officer", "duties": "Leads", "holder": "", "published": true, "order": 1},
                {"title": "Internal", "group": "committee", "duties": "-", "holder": "Someone", "published": false, "order": 2}]'$sql$) = 1,
  'the information manager edits the website');
select schola_test.fails($sql$update public.settings set finance = '{}'$sql$, '42501', 'the information manager cannot change funds and the budget');
select schola_test.login(:'treasurer');
select schola_test.ok(schola_test.affected($sql$update public.settings set finance = '{"fiscalYearStartMonth": 1}'$sql$) = 1, 'the treasurer sets up funds and the budget');
select schola_test.fails($sql$update public.settings set site_pages = '[]'$sql$, '42501', 'the treasurer cannot change the website');
select schola_test.login(:'awards');
select schola_test.ok(schola_test.affected($sql$update public.settings set awards_program = '{"name": "Awards", "published": true}'$sql$) = 1, 'the awards committee describes its program');
select schola_test.fails($sql$update public.settings set org = '{"name": "Mine"}'$sql$, '42501', 'the awards committee cannot rename the school');

-- ── Thanking donors ────────────────────────────────────────────────────────
select schola_test.login(:'president');
select schola_test.ok(schola_test.affected($sql$update public.payments set thanked_on = '2026-12-25', thanked_by = 'President'$sql$) = 1, 'the president notes that a donor was thanked');
select schola_test.fails('update public.payments set amount_cents = 1', '42501', 'the president cannot change a payment');
select schola_test.fails(format($sql$insert into public.payments (person_id, kind, method, amount_cents, received_on) values (%L, 'donation', 'cash', 1, '2026-12-25')$sql$, :'pa'),
  '42501', 'the president does not record payments');

-- ── Accounts: approval, and no way up for an account manager ───────────────
select schola_test.ok(schola_test.count_rows('select * from public.app_users') = 12, 'the president sees who can sign in');
select schola_test.ok(schola_test.affected(format($sql$update public.app_users set access_approval = '{"on": "2026-12-25"}' where auth_user_id = %L$sql$, :'registrar')) = 1,
  'the president approves an account');
select schola_test.fails(format($sql$update public.app_users set roles = '["admin"]' where auth_user_id = %L$sql$, :'president'), '42501', 'the president cannot change roles');
select schola_test.login(:'info');
select schola_test.ok(schola_test.affected(format($sql$update public.app_users set roles = '["registrar", "publicity"]' where auth_user_id = %L$sql$, :'registrar')) = 1,
  'the information manager changes someone''s roles');
select schola_test.fails(format($sql$update public.app_users set access_approval = '{"on": "2026-12-26"}' where auth_user_id = %L$sql$, :'registrar'), '42501',
  'the information manager cannot approve accounts');
select schola_test.fails(format($sql$update public.app_users set roles = '["admin"]' where auth_user_id = %L$sql$, :'info'), '42501', 'the information manager cannot become an administrator');
select schola_test.fails(format($sql$update public.app_users set roles = '["information-manager", "treasurer"]' where auth_user_id = %L$sql$, :'info'), '42501',
  'the information manager cannot change their own roles');
select schola_test.fails(format($sql$update public.app_users set roles = '["registrar", "admin"]' where auth_user_id = %L$sql$, :'registrar'), '42501',
  'the information manager cannot make someone else an administrator');
select schola_test.fails($sql$insert into public.app_users (email, display_name, roles, active) values ('x@example.org', 'X', '["admin"]', true)$sql$, '42501',
  'the information manager cannot add an administrator');
select schola_test.fails(format($sql$update public.app_users set active = false where auth_user_id = %L$sql$, :'admin'), '42501', 'the information manager cannot turn an administrator off');
select schola_test.fails(format($sql$update public.app_users set email = 'x@example.org' where auth_user_id = %L$sql$, :'admin'), '42501', 'the information manager cannot change an administrator''s account');
select schola_test.ok(schola_test.affected(format('delete from public.app_users where auth_user_id = %L', :'admin')) = 0, 'the information manager cannot remove an administrator');
select schola_test.raw_header(true);
select schola_test.fails(format($sql$update public.app_users set roles = '["admin"]' where auth_user_id = %L$sql$, :'info'), '42501', 'the restore path is no way round it');
select schola_test.raw_header(false);
select schola_test.login(:'admin');
select schola_test.ok(schola_test.affected(format($sql$update public.app_users set roles = '["admin"]' where auth_user_id = %L$sql$, :'info')) = 1, 'an administrator makes another administrator');

-- ── What the public sees ───────────────────────────────────────────────────
select schola_test.owner();
insert into public.venues (name, room, street, city, state, zip, directions, active)
values ('Example Hall', 'Room 2', '1 Example Way', 'Springfield', 'ST', '00000', 'Park behind it.', true), ('Old Hall', '', '2 Example Way', '', '', '', 'Closed.', false);
insert into public.sessions (offering_id, session_date, held, walk_in_count, called_off_reason, notes) values
  (:'o1', '2001-01-01', false, 0, 'Long ago', ''), (:'o2', '2099-03-02', false, 0, 'Draft', 'internal');
select schola_test.anon();
select schola_test.ok(public.public_site() -> 'pages' = '[{"slug": "home", "title": "Welcome", "body": "Hello", "inMenu": false}]'::jsonb, 'the public sees published pages only');
select schola_test.ok(public.public_site() -> 'positions' = '[{"title": "President", "group": "officer", "duties": "Leads"}]'::jsonb, 'the public sees published positions only, and no empty names');
select schola_test.ok(jsonb_array_length(public.public_site() -> 'venues') = 1 and public.public_site() -> 'venues' -> 0 ->> 'address' = '1 Example Way, Springfield, ST 00000',
  'the public sees where the places in use are');
select schola_test.ok(jsonb_array_length(public.public_site() -> 'videos') = 1 and not (public.public_site() -> 'videos' -> 0 ? 'permissionOnFile'), 'the public sees published recordings only');
select schola_test.ok(jsonb_array_length(public.public_site() -> 'calledOff') = 1 and public.public_site() -> 'calledOff' -> 0 ->> 'reason' = 'Snow',
  'the public sees coming meetings called off, of published offerings only');
select schola_test.ok(public.public_site() -> 'awards' ->> 'name' = 'Awards' and public.public_site()::text !~ 'Nora|fiscalYear|internal', 'nothing about applicants, funds or staff notes is public');
select schola_test.fails('select * from public.bookings', '42501', 'the public cannot read bookings');
select schola_test.fails('select * from public.documents', '42501', 'the public cannot read the council''s records');
select schola_test.fails('select * from public.awards', '42501', 'the public cannot read award applications');
select schola_test.fails('select * from public.videos', '42501', 'the public cannot read the recordings table itself');

rollback;
