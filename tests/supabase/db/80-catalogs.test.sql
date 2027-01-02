-- The catalog and its cover, editors who may change only some parts of it, and
-- the files anybody may open. Everything is rolled back at the end. Fictional names only.
\set ON_ERROR_STOP 1
\o /dev/null
begin;

select schola_test.seed_settings();
select schola_test.make_user('admin@example.org', '["admin"]') as admin \gset
select schola_test.make_user('editor@example.org', '["catalog-editor"]') as editor \gset
select schola_test.make_user('some@example.org', '["catalog-editor", "catalog-details"]') as some \gset
select schola_test.make_user('chair@example.org', '["catalog-editor", "program-chair"]') as chair \gset
select schola_test.make_user('info@example.org', '["information-manager"]') as info \gset
select schola_test.make_user('cover@example.org', '["cover-editor"]') as cover \gset
select schola_test.make_user('registrar@example.org', '["registrar"]') as registrar \gset
select schola_test.make_user('secretary@example.org', '["secretary"]') as secretary \gset
select schola_test.make_user('awards@example.org', '["awards"]') as awards \gset

insert into public.terms (id, name, sequence, status) values ('00000000-0000-4000-8000-0000000000a1', 'Spring 2027', 2, 'open');
insert into public.presenters (id, name, bio, active, photo_attachment_id) values
  ('00000000-0000-4000-8000-0000000000b1', 'Ana Rivera', 'Teaches.', true, '00000000-0000-4000-8000-0000000000f3'),
  ('00000000-0000-4000-8000-0000000000b2', 'Ben Lee', 'Sings.', true, null);
insert into public.offerings (id, term_id, number, title, description, kind, category, status, presenter_ids, schedule, fee_cents, image_attachment_id) values
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000a1', '251', 'Memoirs', 'Write.', 'course', 'Writing', 'published', '["00000000-0000-4000-8000-0000000000b1"]', '{"kind": "single", "date": "2099-02-01", "start": "10:00", "end": null}', 100, '00000000-0000-4000-8000-0000000000f1'),
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000a1', '201', 'Harp', 'Listen.', 'lecture', 'Music', 'draft', '["00000000-0000-4000-8000-0000000000b2"]', '{"kind": "tba"}', 800, '00000000-0000-4000-8000-0000000000f2');
insert into public.attachments (id, name, mime_type, size, purpose, blob_key) values
  ('00000000-0000-4000-8000-0000000000f1', 'memoirs.jpg', 'image/jpeg', 10, 'image', 'key-published'),
  ('00000000-0000-4000-8000-0000000000f2', 'harp.jpg', 'image/jpeg', 10, 'image', 'key-draft'),
  ('00000000-0000-4000-8000-0000000000f3', 'ana.jpg', 'image/jpeg', 10, 'image', 'key-presenter'),
  ('00000000-0000-4000-8000-0000000000f4', 'catalog.pdf', 'application/pdf', 10, 'catalog', 'key-catalog'),
  ('00000000-0000-4000-8000-0000000000f5', 'other.jpg', 'image/jpeg', 10, 'other', 'key-other');
insert into storage.objects (bucket_id, name) values
  ('attachments', 'key-published'), ('attachments', 'key-draft'), ('attachments', 'key-presenter'), ('attachments', 'key-catalog'), ('attachments', 'key-other');

-- ── Who begins, reads and changes a catalog ────────────────────────────────
select schola_test.login(:'editor');
insert into public.catalogs (id, term_id, name, status, look, sections) values
  ('00000000-0000-4000-8000-0000000000d1', '00000000-0000-4000-8000-0000000000a1', 'Spring 2027 catalog', 'draft', '{"size": 11}',
   '[{"id": "1", "key": "directions", "type": "directions", "heading": "Directions", "include": true}, {"id": "2", "key": "welcome", "type": "text", "heading": "Welcome", "body": "Hello", "include": true}]');
select schola_test.ok(schola_test.affected($sql$update public.catalogs set name = 'Our catalog', look = '{"size": 12}'$sql$) = 1, 'a catalog editor puts the catalog together');
select schola_test.fails($sql$update public.catalogs set cover = '{"front": {}}'$sql$, '42501', 'and leaves the cover to the cover editor');
select schola_test.fails($sql$insert into public.catalogs (name, sections, cover) values ('X', '[]', '{"front": {}}')$sql$, '42501', 'also when beginning a catalog');

select schola_test.login(:'cover');
select schola_test.ok(schola_test.affected($sql$update public.catalogs set cover = '{"front": {"background": "#ffffff", "items": []}}'$sql$) = 1, 'the cover editor changes the cover');
select schola_test.fails($sql$update public.catalogs set sections = '[]'$sql$, '42501', 'and nothing else');
select schola_test.fails($sql$update public.catalogs set status = 'final'$sql$, '42501', 'nor finishes the catalog');
select schola_test.ok(schola_test.affected($sql$insert into public.catalogs (name, status, sections, cover) values ('Fall', 'draft', '[]', '{"front": {}}')$sql$) = 1, 'a cover can be begun before the catalog');
select schola_test.fails($sql$insert into public.catalogs (name, sections) values ('Fall', '[{"id": "1", "key": "x"}]')$sql$, '42501', 'without its sections');
select schola_test.ok(schola_test.affected('delete from public.catalogs') = 0, 'the cover editor cannot delete a catalog');

select schola_test.login(:'registrar');
select schola_test.ok(schola_test.count_rows('select * from public.catalogs') = 2, 'everybody who sees offerings reads the catalogs');
select schola_test.ok(schola_test.affected($sql$update public.catalogs set name = 'Mine'$sql$) = 0, 'and does not change them');
select schola_test.anon();
select schola_test.fails('select * from public.catalogs', '42501', 'the public cannot read them');

-- ── Limits ─────────────────────────────────────────────────────────────────
select schola_test.login(:'some');
select schola_test.fails($sql$update public.app_users set catalog_limits = '{"kinds": [], "sections": []}' where email = 'some@example.org'$sql$, '42501', 'nobody sets their own limits');
select schola_test.login(:'info');
select schola_test.ok(schola_test.affected($sql$update public.app_users set catalog_limits = '{"kinds": ["course"], "sections": ["directions"]}' where email in ('some@example.org', 'chair@example.org')$sql$) = 2,
  'whoever manages the accounts limits a catalog editor');

select schola_test.login(:'some');
select schola_test.ok(schola_test.affected($sql$update public.offerings set title = 'Writing memoirs', topics = '[{"date": "2099-02-01", "title": "Beginnings"}]', minimum = 5 where number = '251'$sql$) = 1, 'an editor limited to courses changes a course');
select schola_test.fails($sql$update public.offerings set title = 'Harps' where number = '201'$sql$, '42501', 'and not a lecture');
select schola_test.fails($sql$update public.offerings set fee_cents = 1 where number = '201'$sql$, '42501', 'nor its price');
select schola_test.ok(schola_test.affected($sql$update public.catalogs set sections = jsonb_set(sections, '{0,onlyUsed}', 'true') where name = 'Our catalog'$sql$) = 1, 'the words of an allowed section can be changed');
select schola_test.fails($sql$update public.catalogs set sections = jsonb_set(sections, '{1,body}', '"Goodbye"') where name = 'Our catalog'$sql$, '42501', 'another section cannot');
select schola_test.fails($sql$update public.catalogs set sections = jsonb_set(sections, '{0,include}', 'false') where name = 'Our catalog'$sql$, '42501', 'nor can a section be left out');
select schola_test.fails($sql$update public.catalogs set sections = sections - 1 where name = 'Our catalog'$sql$, '42501', 'nor removed');
select schola_test.fails($sql$update public.catalogs set sections = jsonb_build_array(sections -> 1, sections -> 0) where name = 'Our catalog'$sql$, '42501', 'nor moved');
select schola_test.fails($sql$update public.catalogs set look = '{}' where name = 'Our catalog'$sql$, '42501', 'nor the look changed');
select schola_test.fails($sql$insert into public.catalogs (name, sections) values ('X', '[{"id": "1", "key": "directions"}]')$sql$, '42501', 'nor another catalog begun');
select schola_test.ok(schola_test.affected('delete from public.catalogs') = 0, 'nor one deleted');
select schola_test.ok(schola_test.affected($sql$update public.presenters set bio = 'Teaches writing.' where name = 'Ana Rivera'$sql$) = 1, 'a presenter of one''s own courses can be corrected');
select schola_test.fails($sql$update public.presenters set phone = '555-0100' where name = 'Ana Rivera'$sql$, '42501', 'but not their phone number');
select schola_test.fails($sql$update public.presenters set bio = 'x' where name = 'Ben Lee'$sql$, '42501', 'nor another presenter');
select schola_test.fails($sql$insert into public.presenters (name) values ('New')$sql$, '42501', 'nor can one be added');
select schola_test.fails($sql$delete from public.presenters where name = 'Ana Rivera'$sql$, '42501', 'or removed');
select schola_test.fails($sql$update public.settings set policies = '[]'$sql$, '42501', 'the policy pages are not part of it');

select schola_test.login(:'chair');
select schola_test.ok(schola_test.affected($sql$update public.offerings set title = 'Harps' where number = '201'$sql$) = 1
  and schola_test.affected($sql$update public.presenters set bio = 'Sings well.' where name = 'Ben Lee'$sql$) = 1, 'limits do not take away what another role allows');
select schola_test.fails($sql$update public.catalogs set look = '{}' where name = 'Our catalog'$sql$, '42501', 'and count where only the catalog editor''s role allows it');
select schola_test.login(:'editor');
select schola_test.ok(schola_test.affected($sql$update public.presenters set bio = 'Sings.' where name = 'Ben Lee'$sql$) = 1
  and schola_test.affected($sql$insert into public.presenters (name) values ('New')$sql$) = 1, 'without limits nothing has changed');
select schola_test.fails($sql$update public.offerings set minimum = 6 where number = '251'$sql$, '42501', 'the fewest people is one of the details');

-- ── Days off ───────────────────────────────────────────────────────────────
select schola_test.login(:'chair');
select schola_test.ok(schola_test.affected($sql$update public.settings set days_off = '[{"id": "1", "name": "Founders day", "from": "2027-03-01", "to": null}]'$sql$) = 1, 'whoever looks after the terms keeps the days off');
select schola_test.login(:'registrar');
select schola_test.fails($sql$update public.settings set days_off = '[]'$sql$, '42501', 'others do not');

-- ── Files anybody may open ─────────────────────────────────────────────────
select schola_test.anon();
select schola_test.ok((select array_agg(name order by name) from storage.objects) = array['key-presenter', 'key-published'],
  'visitors open the pictures of published offerings and their presenters, and no other file');
select schola_test.ok(public.public_list_offerings() -> 'offerings' -> 0 -> 'offering' ->> 'imageKey' = 'key-published'
  and public.public_list_offerings() -> 'offerings' -> 0 -> 'presenters' -> 0 ->> 'photoKey' = 'key-presenter'
  and public.public_list_offerings() -> 'offerings' -> 0 -> 'offering' -> 'topics' -> 0 ->> 'title' = 'Beginnings', 'the class list names them, and the subjects');
select schola_test.ok(public.public_school_info() -> 'catalogs' = '[]'::jsonb, 'no catalog is offered yet');
select schola_test.fails($sql$select * from public.schola_public_catalogs()$sql$, '42501', 'the list behind it is not open');

select schola_test.login(:'editor');
update public.catalogs set status = 'final', printed = '{"on": "2027-01-05", "attachmentId": "00000000-0000-4000-8000-0000000000f4", "onWebsite": false}' where name = 'Our catalog';
select schola_test.anon();
select schola_test.ok(schola_test.count_rows($sql$select * from storage.objects where name = 'key-catalog'$sql$) = 0, 'a finished catalog is not open by itself');
select schola_test.login(:'editor');
update public.catalogs set printed = printed || '{"onWebsite": true}' where name = 'Our catalog';
select schola_test.anon();
select schola_test.ok(schola_test.count_rows($sql$select * from storage.objects where name = 'key-catalog'$sql$) = 1
  and public.public_school_info() -> 'catalogs' -> 0 ->> 'key' = 'key-catalog' and public.public_school_info() -> 'catalogs' -> 0 ->> 'termName' = 'Spring 2027',
  'put on the website, it can be downloaded');
select schola_test.owner();
update public.settings set org = org || '{"logoAttachmentId": "00000000-0000-4000-8000-0000000000f5"}';
select schola_test.anon();
select schola_test.ok(schola_test.count_rows($sql$select * from storage.objects where name = 'key-other'$sql$) = 1, 'so can the school''s logo');
select schola_test.ok(public.public_site() -> 'home' -> 'picture' is null or public.public_site() -> 'home' -> 'picture' = 'null'::jsonb, 'the website has no large picture yet');
select schola_test.owner();
update public.settings set home = '{"showTerm": true, "pictureAttachmentId": "00000000-0000-4000-8000-0000000000f2", "pictureAlt": "The cover", "colors": "plum"}';
select schola_test.anon();
select schola_test.ok(schola_test.count_rows($sql$select * from storage.objects where name = 'key-draft'$sql$) = 1
  and public.public_site() -> 'home' -> 'picture' ->> 'key' = 'key-draft' and public.public_site() -> 'home' -> 'picture' ->> 'alt' = 'The cover'
  and public.public_site() -> 'home' ->> 'colors' = 'plum', 'the large picture of the website is open to everybody, with its colors');
select schola_test.login(:'secretary');
select schola_test.ok(schola_test.affected($sql$insert into storage.objects (bucket_id, name) values ('attachments', 'key-home')$sql$) = 1, 'who looks after the website adds its picture');
select schola_test.login(:'awards');
select schola_test.fails($sql$insert into storage.objects (bucket_id, name) values ('attachments', 'x')$sql$, '42501', 'who does not edit adds no files');

rollback;
