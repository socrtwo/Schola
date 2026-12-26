-- Finding yourself in the school's list, and registering that way, as the
-- public (anon key). Rolled back at the end. Fictional names only.
\set ON_ERROR_STOP 1
\o /dev/null
begin;

select schola_test.seed_settings('{"requireAddress": true, "requireBirthDate": true}', '[
  {"key": "tshirt", "label": "T-shirt size", "entity": "person", "type": "text", "onRegistrationForm": true, "required": true, "order": 2},
  {"key": "lunch", "label": "Lunch choice", "entity": "registration", "type": "text", "onRegistrationForm": true, "required": true, "order": 1}]');
insert into public.people (id, first_name, last_name, student_number, email, phone, cell_phone, building, unit, member_status) values
  ('00000000-0000-4000-8000-0000000000a1', 'Ada', 'Alder', 'S0001', 'ada@example.org', '(555) 555-0101', null, 'Garden House', '12', 'member'),
  ('00000000-0000-4000-8000-0000000000a2', 'Ben', 'Alder', 'S0002', null, null, '555-555-0202', 'Garden House', '12', 'non-member'),
  ('00000000-0000-4000-8000-0000000000a3', 'Cora', 'Birch', null, null, null, null, 'Lake House', '3', 'non-member'),
  ('00000000-0000-4000-8000-0000000000a4', 'Ada', 'Alder', 'S0004', 'other@sample.example.net', null, null, null, null, 'non-member');
insert into public.people (first_name, last_name, building, unit, merged_into_id) values
  ('Ada', 'Alder', 'Garden House', '12', '00000000-0000-4000-8000-0000000000a1');
insert into public.terms (id, name, code, sequence, status) values
  ('00000000-0000-4000-8000-0000000000e1', 'Now', 'N', 2, 'open'), ('00000000-0000-4000-8000-0000000000e2', 'Long ago', 'LA', 1, 'archived');
select schola_test.make_offering('Lecture', null, 1000, null, null, '00000000-0000-4000-8000-0000000000e1') as o_lecture \gset
select schola_test.make_offering('Members', null, 8000, 6000, null, '00000000-0000-4000-8000-0000000000e1') as o_member \gset
select schola_test.make_offering('Full one', 0, 500, null, null, '00000000-0000-4000-8000-0000000000e1') as o_full \gset
select schola_test.make_offering('Old', null, 500, null, null, '00000000-0000-4000-8000-0000000000e2') as o_old \gset
insert into public.enrollments (person_id, offering_id, price_cents, status, waitlist_position, custom) values
  ('00000000-0000-4000-8000-0000000000a1', :'o_lecture', 1000, 'enrolled', null, '{}'),
  ('00000000-0000-4000-8000-0000000000a1', :'o_full', 500, 'waitlisted', 1, '{}'),
  ('00000000-0000-4000-8000-0000000000a1', :'o_member', 6000, 'cancelled', null, '{}'),
  ('00000000-0000-4000-8000-0000000000a1', :'o_old', 500, 'enrolled', null, '{}');
\set ada 00000000-0000-4000-8000-0000000000a1
\set ben 00000000-0000-4000-8000-0000000000a2
\set cora 00000000-0000-4000-8000-0000000000a3

-- ── Off until the school turns it on ───────────────────────────────────────
select schola_test.anon();
select schola_test.ok(public.public_find_people('{"firstName": "Ada", "lastName": "Alder"}') ->> 'code' = 'lookup-off'
                      and public.public_person_places(:'ada') ->> 'code' = 'lookup-off'
                      and public.submit_public_registration(jsonb_build_object('personId', :'ada', 'offeringIds', jsonb_build_array(:'o_member'), 'custom', '{"lunch": "Soup"}'::jsonb)) ->> 'code' = 'lookup-off',
  'nobody can be looked up or registered from the list while it is off');
select schola_test.owner();
update public.settings set directory = '{"enabled": true, "allowNew": true, "personLabel": "Resident", "buildings": ["Garden House", "Lake House"],
  "phoneCheck": false, "studentNumberPattern": "S{n:0000}", "passes": []}';
select schola_test.anon();
select schola_test.ok((select i ->> 'personLabel' = 'Resident' and not i ? 'studentNumberPattern' and not i ? 'enabled' from (select public.public_school_info() -> 'directory' as i) x),
  'the public pages learn the buildings and wording, not how student IDs are made');

-- ── Searching ──────────────────────────────────────────────────────────────
select schola_test.ok((select r -> 'fields' ? 'query' from public.public_find_people('{}') r)
                      and (select r -> 'fields' = '{"lastName": "Enter the last name too."}' from public.public_find_people('{"firstName": "Ada"}') r)
                      and (select r -> 'fields' = '{"unit": "Enter the unit too."}' from public.public_find_people('{"building": "Garden House"}') r),
  'a first name alone or a building alone is not enough');
select public.public_find_people('{"firstName": " ada ", "lastName": "ALDER"}') as r \gset
select schola_test.ok(jsonb_array_length(:'r'::jsonb -> 'people') = 2, 'two people with one name are both shown, and never treated as one; merged records are left out');
select schola_test.ok(:'r'::jsonb -> 'people' -> 0 = '{"personId": "00000000-0000-4000-8000-0000000000a1", "name": "Ada Alder", "studentNumber": "S0001",
    "email": "a•••@e•••.org", "phone": "•••-•••-••01", "cellPhone": null, "building": "Garden House", "unit": "•2"}'::jsonb,
  'contact details and the unit are partly hidden from someone who knows only the name');
select schola_test.ok(position('ada@' in :'r') = 0 and position('0101' in :'r') = 0 and position('sample.example' in :'r') = 0,
  'no email address or phone number leaves the database whole');
select public.public_find_people('{"building": "garden house", "unit": "12"}') as r \gset
select schola_test.ok((select jsonb_agg(p ->> 'name' || ' ' || (p ->> 'unit') order by i) from jsonb_array_elements(:'r'::jsonb -> 'people') with ordinality x(p, i)) = '["Ada Alder 12", "Ben Alder 12"]',
  'building and unit find everybody who lives there, by name');
select schola_test.ok(public.public_find_people('{"firstName": "Ada", "lastName": "Ald"}') -> 'people' = '[]', 'part of a name finds nobody');
select schola_test.ok(public.public_find_people('{"firstName": "%", "lastName": "%"}') -> 'people' = '[]', 'wildcards find nobody');

-- ── What they are registered for ───────────────────────────────────────────
select public.public_person_places(:'ada') as r \gset
select schola_test.ok((:'r'::jsonb ->> 'isMember')::boolean
    and (select jsonb_agg(p ->> 'title' || ' ' || (p ->> 'status') || coalesce(' ' || (p ->> 'position'), '') order by p ->> 'title') from jsonb_array_elements(:'r'::jsonb -> 'places') p) = '["Full one waitlisted 1", "Lecture enrolled"]',
  'places in this term, without cancelled ones and archived terms');
select schola_test.ok(public.public_person_places('00000000-0000-4000-8000-0000000000ff') ->> 'code' = 'person-not-found'
                      and public.public_person_places('nonsense') ->> 'code' = 'person-not-found', 'an unknown person is refused');

-- ── Registering ────────────────────────────────────────────────────────────
select schola_test.ok((select r -> 'fields' = '{"custom.lunch": "Please answer “Lunch choice”."}' from public.submit_public_registration(
    jsonb_build_object('personId', :'cora', 'offeringIds', jsonb_build_array(:'o_member'), 'acceptWaitlist', false)) r),
  'only questions about the registration are asked: the address, birth date and T-shirt size are on record or for the office');
select public.submit_public_registration(jsonb_build_object('personId', :'ada', 'firstName', 'Someone', 'lastName', 'Else', 'email', 'x@example.org', 'street', '1 Elsewhere',
  'offeringIds', jsonb_build_array(:'o_member', :'o_lecture'), 'acceptWaitlist', false, 'custom', '{"lunch": "Soup", "tshirt": "XL"}'::jsonb)) as r \gset
select schola_test.ok((:'r'::jsonb ->> 'ok')::boolean and (:'r'::jsonb ->> 'totalCents')::int = 6000
    and :'r'::jsonb -> 'outcomes' -> 1 ->> 'reason' = 'Already registered for this offering.',
  'a member found in the list pays the members'' price and is not registered twice');
select schola_test.ok((select (r ->> 'ok')::boolean from public.submit_public_registration(
    jsonb_build_object('personId', :'cora', 'offeringIds', jsonb_build_array(:'o_lecture'), 'custom', '{"lunch": "Soup"}'::jsonb)) r),
  'someone without an email address or phone number can register');
select schola_test.owner();
select schola_test.ok((select r.person_id = :'ada'::uuid and r.source = 'online' and r.notes is null and r.custom = '{"lunch": "Soup"}'
    from public.registrations r where r.confirmation_code = :'r'::jsonb ->> 'confirmationCode'),
  'the registration belongs to the person chosen, whatever name was sent along');
select schola_test.ok((select count(*) = 5 from public.people) and (select email = 'ada@example.org' and street is null and coalesce(custom, '{}') = '{}' from public.people where id = :'ada'),
  'nobody was added and nobody''s details changed');

-- ── The question about the phone ───────────────────────────────────────────
update public.settings set directory = directory || '{"phoneCheck": true}';
select schola_test.anon();
select schola_test.ok(public.public_find_people('{"firstName": "Ada", "lastName": "Alder"}') -> 'people' -> 0 ->> 'phone' = 'on file',
  'with the question on, the search gives no digit away');
select schola_test.ok(public.public_person_places(:'ada') ->> 'code' = 'phone-check' and public.public_person_places(:'ada', '0102') ->> 'code' = 'phone-check'
    and public.public_person_places(:'cora', '') ->> 'code' = 'phone-check', 'places are shown only after the right four digits');
select schola_test.ok((public.public_person_places(:'ada', '01-01') ->> 'ok')::boolean and (public.public_person_places(:'ben', '0202') ->> 'ok')::boolean,
  'the last digits of the phone or of the cell phone open them');
select schola_test.ok(public.submit_public_registration(jsonb_build_object('personId', :'ben', 'offeringIds', jsonb_build_array(:'o_lecture'), 'custom', '{"lunch": "Soup"}'::jsonb)) ->> 'code' = 'phone-check'
    and (public.submit_public_registration(jsonb_build_object('personId', :'ben', 'phoneCheck', '0202', 'offeringIds', jsonb_build_array(:'o_lecture'), 'custom', '{"lunch": "Soup"}'::jsonb)) ->> 'ok')::boolean,
  'registering asks for them again');
do $$ begin for i in 1..10 loop perform public.public_person_places('00000000-0000-4000-8000-0000000000a1', '9999'); end loop; end $$;
select schola_test.ok(public.public_person_places(:'ada', '0101') ->> 'code' = 'too-many', 'after ten wrong answers in an hour not even the right one helps');

-- ── Nobody reads through the whole list ────────────────────────────────────
do $$ begin
  perform set_config('request.headers', '{"x-forwarded-for": "192.0.2.7, 10.0.0.1"}', true);
  for i in 1..120 loop perform public.public_find_people(jsonb_build_object('building', 'Garden House', 'unit', i::text)); end loop;
end $$;
select schola_test.ok(public.public_find_people('{"building": "Garden House", "unit": "12"}') ->> 'code' = 'too-many', 'after 120 searches in ten minutes one visitor has to wait');
select set_config('request.headers', '{"x-forwarded-for": "192.0.2.8"}', true);
select schola_test.ok((public.public_find_people('{"building": "Garden House", "unit": "12"}') ->> 'ok')::boolean, 'others can go on');
select schola_test.fails('select * from public.lookups', '42501', 'the public cannot read who searched');
select schola_test.fails('select public.schola_person_problem(s, ''x'', null) from public.settings s', '42501', 'the public cannot call the inner functions');
select schola_test.owner();
select schola_test.ok((select count(*) > 0 and bool_and(caller ~ '^[0-9a-f]{32}$' and caller not in (md5('192.0.2.7'), md5('192.0.2.8'))) from public.lookups where kind = 'find'), 'no network address is kept');

-- ── Somebody who asked to be left out ──────────────────────────────────────
update public.settings set directory = directory || '{"phoneCheck": false}';
delete from public.lookups;
update public.people set unlisted = true where id = :'cora';
select schola_test.anon();
select schola_test.ok(public.public_find_people('{"firstName": "Cora", "lastName": "Birch"}') -> 'people' = '[]' and public.public_find_people('{"building": "Lake House", "unit": "3"}') -> 'people' = '[]',
  'whoever asked to be left out is not found');
select schola_test.ok(public.public_person_places(:'cora') ->> 'code' = 'person-not-found'
    and public.submit_public_registration(jsonb_build_object('personId', :'cora', 'offeringIds', jsonb_build_array(:'o_member'), 'custom', '{"lunch": "Soup"}'::jsonb)) ->> 'code' = 'person-not-found',
  'and cannot be looked at or registered by somebody who knows the record');
select schola_test.owner();

-- ── Who may change and see what ────────────────────────────────────────────
select schola_test.make_user('info@example.org', '["secretary"]') as u_info \gset
select schola_test.make_user('money@example.org', '["treasurer"]') as u_money \gset
select schola_test.login(:'u_info');
select schola_test.ok(schola_test.affected($$update public.settings set home = '{"showTerm": true, "news": [{"id": "1", "text": "Open day on Friday", "published": true, "order": 2}, {"id": "2", "text": "Draft", "published": false, "order": 1}]}'$$) = 1,
  'the secretary writes the first page of the website');
select schola_test.fails($$update public.settings set directory = '{"enabled": false}'$$, '42501', 'but does not decide how people register');
select schola_test.login(:'u_money');
select schola_test.ok((select student_number = 'S0001' and building is null and unit is null and cell_phone is null from public.people_visible where id = :'ada'),
  'staff who may not see contact details see the student ID, not where someone lives');
select schola_test.anon();
select schola_test.ok(public.public_site() -> 'home' -> 'news' = '["Open day on Friday"]', 'visitors read the published news only');
rollback;
