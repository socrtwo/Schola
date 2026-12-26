-- The public registration functions: every registration rule, as the public
-- (anon key) calls them. Rolled back at the end. Fictional names only.
\set ON_ERROR_STOP 1
\o /dev/null
begin;

-- ── Before the school is set up ────────────────────────────────────────────
delete from public.settings;
select schola_test.anon();
select schola_test.ok(public.submit_public_registration(schola_test.form('Ann', 'Alpha', 'ann@example.org', null, '["x"]')) ->> 'code' = 'not-set-up',
  'before setup, registering is refused (not-set-up)');
select schola_test.ok(public.public_school_info() is null and public.public_list_offerings() is null,
  'before setup, the public functions return nothing');

-- ── Fixtures ───────────────────────────────────────────────────────────────
select schola_test.owner();
select schola_test.seed_settings('{"lateFeeCents": 1500}', '[
  {"key": "tshirt", "label": "T-shirt size", "entity": "person", "type": "text", "onRegistrationForm": true, "order": 2},
  {"key": "lunch", "label": "Lunch choice", "entity": "registration", "type": "text", "onRegistrationForm": true, "required": true, "order": 1},
  {"key": "internal", "label": "Internal", "entity": "person", "type": "text", "order": 3}]');
insert into public.terms (id, name, code, sequence, start_date, end_date, registration_opens, registration_closes, status) values
  ('00000000-0000-4000-8000-0000000000e1', 'Next year', 'NY', 2, null, null, current_date + 30, null, 'planning'),
  ('00000000-0000-4000-8000-0000000000e2', 'Long ago', 'LA', 1, null, null, null, null, 'archived');
select schola_test.make_offering('Painting', 1, 8500, 7000) as o_one \gset
select schola_test.make_offering('Poetry', null, 5000) as o_open \gset
select schola_test.make_offering('Members', null, 8000, 6000) as o_member \gset
select schola_test.make_offering('Draft', 10, 100, null, null, null, '[]', 'draft') as o_draft \gset
select schola_test.make_offering('Called off', 10, 100, null, null, null, '[]', 'cancelled') as o_cancelled \gset
select schola_test.make_offering('Last month', 10, 100, null,
  jsonb_build_object('kind', 'single', 'date', to_char(current_date - 30, 'YYYY-MM-DD'))) as o_past \gset
select schola_test.make_offering('Next year class', 10, 100, null, null, '00000000-0000-4000-8000-0000000000e1') as o_next \gset
select schola_test.make_offering('Archived class', 10, 100, null, null, '00000000-0000-4000-8000-0000000000e2') as o_archived \gset
select schola_test.make_offering('Late one', null, 3000) as o_late1 \gset
select schola_test.make_offering('Late two', null, 2000) as o_late2 \gset
select schola_test.make_offering('Late and full', 0, 4000) as o_late_full \gset
update public.offerings set registration_closes = current_date - 3 where id in (:'o_late1', :'o_late2', :'o_late_full');
\set lunch '{"custom": {"lunch": "Soup"}}'

-- ── The catalog ────────────────────────────────────────────────────────────
select schola_test.anon();
select (select jsonb_agg(x -> 'offering' ->> 'title' order by x -> 'offering' ->> 'title') from jsonb_array_elements(public.public_list_offerings() -> 'offerings') x) as listed \gset
select schola_test.ok(:'listed'::jsonb = '["Late and full", "Late one", "Late two", "Members", "Next year class", "Painting", "Poetry"]'::jsonb,
  'the catalog leaves out drafts, cancelled and ended offerings and archived terms (and keeps not-yet-open and late ones)');
select schola_test.ok((select x -> 'offering' ->> 'registrationCloses' = to_char(current_date - 3, 'YYYY-MM-DD')
                              and (x -> 'offering') ? 'subtitle' = false and x -> 'enrolled' = '0'
                       from jsonb_array_elements(public.public_list_offerings() -> 'offerings') x where x -> 'offering' ->> 'id' = :'o_late1'),
  'catalog entries carry the registration deadline and the number enrolled, and leave out empty optional fields');
select schola_test.ok((select jsonb_array_length(i -> 'policies') = 1 and i -> 'policies' -> 0 ->> 'title' = 'Refunds'
                              and i ->> 'membershipLabel' = 'Membership'
                              and (select jsonb_agg(f ->> 'key') from jsonb_array_elements(i -> 'formFields') f) = '["lunch", "tshirt"]'::jsonb
                       from public.public_school_info() i),
  'school info shows catalog policies only and the form questions in order');

-- ── Validation (validateRegistrationInput) ─────────────────────────────────
select schola_test.ok((select r ->> 'kind' = 'validation' and r -> 'fields' ? 'firstName' and r -> 'fields' ? 'lastName'
                       from public.submit_public_registration(schola_test.form('  ', '', 'ann@example.org', null, '["x"]', :'lunch')) r),
  'first and last names are required');
select schola_test.ok((select r -> 'fields' ->> 'contact' like 'Please give an email address or a phone number%'
                       from public.submit_public_registration(schola_test.form('Ann', 'Alpha', null, null, '["x"]', :'lunch')) r),
  'an email address or a phone number is required');
select schola_test.ok((select r -> 'fields' ? 'email' from public.submit_public_registration(schola_test.form('Ann', 'Alpha', 'ann@example', null, '["x"]', :'lunch')) r),
  'a malformed email address is refused');
select schola_test.ok((select r -> 'fields' ? 'phone' from public.submit_public_registration(schola_test.form('Ann', 'Alpha', null, '555-01', '["x"]', :'lunch')) r),
  'a phone number with fewer than 7 digits is refused');
select schola_test.ok((select r -> 'fields' ? 'offeringIds' from public.submit_public_registration(schola_test.form('Ann', 'Alpha', 'ann@example.org', null, '[]', :'lunch')) r),
  'at least one offering must be chosen');
select schola_test.ok((select r -> 'fields' ->> 'offeringIds' = 'Please choose at most 100 at a time.'
                       from public.submit_public_registration(schola_test.form('Ann', 'Alpha', 'ann@example.org', null,
                              (select jsonb_agg(gen_random_uuid()) from generate_series(1, 101)), :'lunch')) r),
  'at most 100 offerings at a time');
select schola_test.ok((select r -> 'fields' ->> 'firstName' like 'Please shorten this to 100 characters%'
                       from public.submit_public_registration(schola_test.form(repeat('A', 101), 'Alpha', 'ann@example.org', null, '["x"]', :'lunch')) r),
  'overlong answers are refused');
select schola_test.ok((select r -> 'fields' ->> 'email' = 'Please check this answer.'
                       from public.submit_public_registration(schola_test.form('Ann', 'Alpha', null, '555-0100', '["x"]', '{"email": 12, "custom": {"lunch": "Soup"}}')) r),
  'answers of the wrong type are refused');
select schola_test.ok((select r -> 'fields' ? 'form' from public.submit_public_registration('[1, 2]'::jsonb) r)
                  and (select r -> 'fields' ? 'form' from public.submit_public_registration(
                         schola_test.form('Ann', 'Alpha', 'ann@example.org', null, '["x"]', jsonb_build_object('notes', repeat('x', 40000)))) r),
  'empty and oversized forms are refused');
select schola_test.ok((select r -> 'fields' ? 'custom.lunch' from public.submit_public_registration(schola_test.form('Ann', 'Alpha', 'ann@example.org', null, '["x"]')) r),
  'required questions must be answered');
select schola_test.ok((select r -> 'fields' ? 'zip' and r -> 'fields' ->> 'birthDate' = 'The date of birth must be in the past.'
                       from public.submit_public_registration(schola_test.form('Ann', 'Alpha', 'ann@example.org', null, '["x"]',
                              jsonb_build_object('zip', '1234', 'birthDate', to_char(current_date + 1, 'YYYY-MM-DD'), 'custom', '{"lunch": "Soup"}'::jsonb))) r),
  'ZIP codes and birth dates are checked');
select schola_test.ok((select r -> 'fields' ->> 'birthDate' like 'That date does not exist%'
                       from public.submit_public_registration(schola_test.form('Ann', 'Alpha', 'ann@example.org', null, '["x"]',
                              '{"birthDate": "1950-02-30", "custom": {"lunch": "Soup"}}')) r),
  'impossible dates are refused');
select schola_test.owner();
update public.settings set registration = registration || '{"requireAddress": true, "requireBirthDate": true}';
select schola_test.anon();
select schola_test.ok((select r -> 'fields' ?& array['street', 'city', 'state', 'zip', 'birthDate']
                       from public.submit_public_registration(schola_test.form('Ann', 'Alpha', 'ann@example.org', null, '["x"]', :'lunch')) r),
  'the school can require an address and a date of birth');
select schola_test.owner();
update public.settings set registration = registration || '{"requireAddress": false, "requireBirthDate": false, "publicFormEnabled": false}';
select schola_test.anon();
select schola_test.ok(public.submit_public_registration(schola_test.form('Ann', 'Alpha', 'ann@example.org', null, jsonb_build_array(:'o_open'), :'lunch')) ->> 'code' = 'online-off',
  'when the school turns the online form off, registering is refused (online-off)');
select schola_test.owner();
update public.settings set registration = registration || '{"publicFormEnabled": true}';

-- ── A plain registration ───────────────────────────────────────────────────
select schola_test.anon();
select public.submit_public_registration(schola_test.form('Ann', 'Alpha', 'ann@example.org', null, jsonb_build_array(:'o_open'),
  '{"custom": {"lunch": "Soup", "tshirt": "M", "internal": "sneaky"}, "street": "1 Example Way"}')) as r \gset
select schola_test.owner();
select schola_test.ok((:'r'::jsonb ->> 'ok')::boolean and :'r'::jsonb ->> 'confirmationCode' ~ '^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$'
                       and :'r'::jsonb -> 'totalCents' = '5000' and :'r'::jsonb -> 'lateFeeCents' = '0'
                       and :'r'::jsonb -> 'outcomes' = jsonb_build_array(jsonb_build_object('offeringId', :'o_open', 'result', 'enrolled', 'priceCents', 5000)),
  'a registration returns a confirmation code, the outcome for each offering and the total');
select schola_test.ok((select status = 'submitted' and source = 'online' and total_cents = 5000 and entered_by_user_id is null
                              and custom = '{"lunch": "Soup"}'::jsonb and confirmation_code = :'r'::jsonb ->> 'confirmationCode'
                       from public.registrations where id = (:'r'::jsonb ->> 'registrationId')::uuid),
  'online registrations are stored as ''submitted'' (staff confirm them)');
select schola_test.ok((select member_status = 'non-member' and street = '1 Example Way' and custom = '{"tshirt": "M"}'::jsonb
                              and contact_prefs = '{"email": true, "sms": false, "mail": true}'::jsonb
                       from public.people where last_name = 'Alpha'),
  'a new person is added with what they gave (and only the questions on the form)');
select schola_test.ok((select count(*) = 2 from public.audit where user_id is null and summary like '%Ann Alpha%'),
  'the audit trail records the new person and the registration');

-- ── Same person, double enrollment ─────────────────────────────────────────
select schola_test.anon();
select public.submit_public_registration(schola_test.form(' ann ', 'ALPHA', 'Ann@Example.org', null, jsonb_build_array(:'o_open'), :'lunch')) as r \gset
select schola_test.owner();
select schola_test.ok(:'r'::jsonb ->> 'code' = 'nothing-registered'
                      and :'r'::jsonb -> 'details' -> 0 ->> 'code' = 'already-enrolled'
                      and :'r'::jsonb ->> 'message' = 'Nothing was registered. Already registered for this offering.',
  'the same person (same name and email) cannot take two places in one offering');
select schola_test.ok((select count(*) = 1 from public.people where last_name = 'Alpha'), 'and no second person record was made');

-- ── Same name, different contact details: a different person ───────────────
select schola_test.anon();
select public.submit_public_registration(schola_test.form('Ann', 'Alpha', 'another.ann@example.org', null, jsonb_build_array(:'o_open'), :'lunch')) as r \gset
select schola_test.owner();
select schola_test.ok((:'r'::jsonb ->> 'ok')::boolean and (select count(*) = 2 from public.people where last_name = 'Alpha'),
  'two people with the same name but different contact details stay two people');

-- Same name and the same phone number written differently: the same person.
select schola_test.make_person('Eve', 'Delta', null, '(555) 010-0200') as eve \gset
select schola_test.anon();
select public.submit_public_registration(schola_test.form('Eve', 'Delta', null, '+1 555.010.0200', jsonb_build_array(:'o_open'),
  '{"street": "9 New Road", "isMember": true, "custom": {"lunch": "Soup"}}')) as r \gset
select schola_test.owner();
select schola_test.ok((select person_id = :'eve' from public.registrations where id = (:'r'::jsonb ->> 'registrationId')::uuid)
                      and (select count(*) = 1 from public.people where last_name = 'Delta'),
  'same name and the same phone number (any format) is the same person');
select schola_test.ok((select street is null and member_status = 'non-member' from public.people where id = :'eve'),
  'a public form never changes an existing person''s record');
select schola_test.ok((select notes like '%differ from the person''s record: Street: 9 New Road; Says they are a member.%'
                              and notes like '%Answers given: tshirt%' = false
                       from public.registrations where id = (:'r'::jsonb ->> 'registrationId')::uuid),
  'differences from the record are noted on the registration for staff (the same phone number with a leading 1 is not a difference)');

-- ── Capacity and the waitlist ──────────────────────────────────────────────
select schola_test.anon();
select schola_test.ok(public.submit_public_registration(schola_test.form('Ben', 'Beta', 'ben@example.org', null, jsonb_build_array(:'o_one'), :'lunch'))
                        -> 'outcomes' -> 0 ->> 'result' = 'enrolled', 'the first person takes the only place');
select schola_test.ok((select o -> 'result' = '"waitlisted"' and o -> 'position' = '1'
                       from jsonb_array_elements(public.submit_public_registration(schola_test.form('Cal', 'Gamma', 'cal@example.org', null, jsonb_build_array(:'o_one'), :'lunch')) -> 'outcomes') o),
  'when full, the next person goes on the waitlist (position 1)');
select schola_test.ok((select o -> 'position' = '2'
                       from jsonb_array_elements(public.submit_public_registration(schola_test.form('Dee', 'Gamma', 'dee@example.org', null, jsonb_build_array(:'o_one'), :'lunch')) -> 'outcomes') o),
  'and the next at position 2');
select public.submit_public_registration(schola_test.form('Fin', 'Gamma', 'fin@example.org', null, jsonb_build_array(:'o_one'),
  '{"acceptWaitlist": false, "custom": {"lunch": "Soup"}}')) as r \gset
select schola_test.ok(:'r'::jsonb -> 'details' -> 0 ->> 'code' = 'full-waitlist-declined', 'nobody is waitlisted without agreeing to it');
select schola_test.ok(public.submit_public_registration(schola_test.form('Cal', 'Gamma', 'cal@example.org', null, jsonb_build_array(:'o_one'), :'lunch'))
                        -> 'details' -> 0 ->> 'code' = 'already-waitlisted', 'someone on the waitlist cannot join it twice');
select schola_test.owner();
update public.settings set registration = registration || '{"waitlistEnabled": false}';
select schola_test.anon();
select schola_test.ok(public.submit_public_registration(schola_test.form('Gil', 'Gamma', 'gil@example.org', null, jsonb_build_array(:'o_one'), :'lunch'))
                        -> 'details' -> 0 ->> 'code' = 'full', 'without a waitlist, a full offering is refused');
select schola_test.owner();
update public.settings set registration = registration || '{"waitlistEnabled": true}';
select schola_test.ok((select count(*) = 1 from public.enrollments where offering_id = :'o_one' and status = 'enrolled'),
  'capacity is never exceeded');
select schola_test.ok((select x -> 'enrolled' = '1' from jsonb_array_elements(public.public_list_offerings() -> 'offerings') x where x -> 'offering' ->> 'id' = :'o_one'),
  'the catalog counts enrolled places only');

-- ── Member prices ──────────────────────────────────────────────────────────
select schola_test.anon();
select schola_test.ok(public.submit_public_registration(schola_test.form('Hal', 'Eta', 'hal@example.org', null, jsonb_build_array(:'o_member'),
                        '{"isMember": true, "custom": {"lunch": "Soup"}}')) -> 'totalCents' = '6000',
  'someone who says they are a member pays the member price');
select schola_test.ok(public.submit_public_registration(schola_test.form('Ida', 'Eta', 'ida@example.org', null, jsonb_build_array(:'o_member'), :'lunch'))
                        -> 'totalCents' = '8000', 'everyone else pays the full price');
select schola_test.owner();
select schola_test.ok((select member_status = 'member' from public.people where first_name = 'Hal')
                      and (select member_status = 'non-member' from public.people where first_name = 'Ida'),
  'a new person''s member status is what they said');
select schola_test.make_person('Jo', 'Theta', 'jo@example.org') as jo \gset
update public.people set member_status = 'honorary' where id = :'jo';
select schola_test.anon();
select schola_test.ok(public.submit_public_registration(schola_test.form('Jo', 'Theta', 'jo@example.org', null, jsonb_build_array(:'o_member'), :'lunch'))
                        -> 'totalCents' = '6000', 'a known member (or honorary member) pays the member price without saying so');

-- ── Deadlines and the late fee ─────────────────────────────────────────────
select public.submit_public_registration(schola_test.form('Kai', 'Iota', 'kai@example.org', null,
  jsonb_build_array(:'o_late1', :'o_late2', :'o_open'), :'lunch')) as r \gset
select schola_test.ok(:'r'::jsonb -> 'lateFeeCents' = '1500' and :'r'::jsonb -> 'totalCents' = '11500',
  'the late fee is charged once per registration, however many offerings are late');
select schola_test.owner();
select schola_test.ok((select total_cents = 11500 and notes = 'Includes a late registration fee of $15.00.'
                       from public.registrations where id = (:'r'::jsonb ->> 'registrationId')::uuid),
  'the total stored includes the late fee, and the notes say so');
select schola_test.anon();
select public.submit_public_registration(schola_test.form('Lou', 'Iota', 'lou@example.org', null,
  jsonb_build_array(:'o_late_full', :'o_open'), :'lunch')) as r \gset
select schola_test.ok(:'r'::jsonb -> 'lateFeeCents' = '0' and :'r'::jsonb -> 'totalCents' = '5000'
                      and :'r'::jsonb -> 'outcomes' -> 0 ->> 'result' = 'waitlisted',
  'no late fee when the only late offering is waitlisted; waitlisted places are not in the total');
select schola_test.owner();
update public.settings set registration = registration || '{"allowLateRegistration": false}';
select schola_test.anon();
select public.submit_public_registration(schola_test.form('Max', 'Kappa', 'max@example.org', null, jsonb_build_array(:'o_late1'), :'lunch')) as r \gset
select schola_test.ok(:'r'::jsonb -> 'details' -> 0 ->> 'code' = 'closed'
                      and :'r'::jsonb ->> 'message' like 'Nothing was registered. Registration closed on %',
  'after the deadline, without late registration, the offering is refused');

-- ── Offerings that cannot be registered for ────────────────────────────────
select public.submit_public_registration(schola_test.form('Ned', 'Lambda', 'ned@example.org', null,
  jsonb_build_array(:'o_open', :'o_next', :'o_past', :'o_draft', :'o_cancelled', '00000000-0000-4000-8000-000000000bad'), :'lunch')) as r \gset
select schola_test.owner();
select schola_test.ok((:'r'::jsonb ->> 'ok')::boolean
                      and (select jsonb_agg(coalesce(o ->> 'reason', o ->> 'result') order by i) from jsonb_array_elements(:'r'::jsonb -> 'outcomes') with ordinality as x(o, i))
                          = jsonb_build_array('enrolled', 'Registration opens ' || public.schola_short_date(to_char(current_date + 30, 'YYYY-MM-DD')) || '.',
                                              'This offering has already taken place.', 'This offering is not open for registration.',
                                              'This offering has been cancelled.', 'This offering is no longer available.'),
  'not-yet-open, ended, draft, cancelled and unknown offerings are refused with a reason, the rest is registered');

-- ── Too many submissions with the same contact details ─────────────────────
select schola_test.make_person('Oz', 'Mu', 'busy@example.org') as oz \gset
insert into public.registrations (person_id, term_id, source, status, confirmation_code, submitted_at, total_cents, confirmation, custom)
select :'oz', null, 'online', 'submitted', 'ZZZ-' || lpad(g::text, 3, '0'), now(), 0, '{}', '{}' from generate_series(1, 20) g;
select schola_test.anon();
select schola_test.ok(public.submit_public_registration(schola_test.form('Someone', 'Else', 'BUSY@example.org', null, jsonb_build_array(:'o_open'), :'lunch'))
                        ->> 'code' = 'too-many', 'more than 20 online registrations an hour with one email address are refused');

rollback;
