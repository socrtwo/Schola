-- What a school entered with version 1 of the tables, before it runs the update script.
-- Fictional names only.
insert into public.settings (id, org, term_system, policies) values ('settings', '{"name": "Example Lifelong Learning"}', 'semesters-2', '[]');
insert into auth.users (id, email) values ('00000000-0000-4000-8000-00000000d001', 'admin@example.org');
insert into public.app_users (email, display_name, roles, active, auth_user_id)
values ('admin@example.org', 'Admin', '["admin"]', true, '00000000-0000-4000-8000-00000000d001');
insert into public.people (id, first_name, last_name, email) values ('00000000-0000-4000-8000-00000000d002', 'Ann', 'Alpha', 'ann@example.org');
insert into public.offerings (id, number, title, kind, status) values ('00000000-0000-4000-8000-00000000d003', '101', 'Watercolor', 'course', 'published');
insert into public.payments (person_id, kind, method, amount_cents, received_on) values ('00000000-0000-4000-8000-00000000d002', 'donation', 'check', 5000, '2026-12-01');
insert into public.sessions (offering_id, session_date, held, walk_in_count) values ('00000000-0000-4000-8000-00000000d003', '2026-12-02', true, 3);
