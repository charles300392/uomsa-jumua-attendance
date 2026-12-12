begin;
select plan(23);

-- Fixtures
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','admin@test.local'),
  ('00000000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','user@test.local');
insert into public.admin_users (user_id) values ('00000000-0000-0000-0000-0000000000a1');

-- Active session (now), a future session and a past session
insert into public.sessions (id, session_date, session_number, start_time, end_time, registration_open) values
  ('11111111-0000-0000-0000-000000000001', (now() at time zone 'America/Toronto')::date, 1, now() - interval '5 minutes', now() + interval '5 minutes', true),
  ('11111111-0000-0000-0000-000000000002', current_date + 30, 1, now() + interval '30 days', now() + interval '30 days 1 hour', false),
  ('11111111-0000-0000-0000-000000000003', current_date - 30, 1, now() - interval '30 days', now() - interval '30 days' + interval '1 hour', false);

-- ===== Anonymous =====
set local role anon;
select throws_ok($$select * from public.sessions$$, '42501', null, 'anon cannot read sessions');
select throws_ok($$select * from public.attendance$$, '42501', null, 'anon cannot read attendance');
select throws_ok($$select * from public.admin_users$$, '42501', null, 'anon cannot read admin_users');
select throws_ok($$select public.is_admin()$$, '42501', null, 'anon cannot call is_admin');
select throws_ok($$select public.set_session_registration('11111111-0000-0000-0000-000000000001', false)$$, '42501', null, 'anon cannot toggle registration');
select throws_ok($$select public.delete_session('11111111-0000-0000-0000-000000000002')$$, '42501', null, 'anon cannot delete sessions');

select is((select already_registered from public.register_attendance('aaaaaaaa-0000-0000-0000-000000000001')), false, 'anon registers successfully');
select is((select already_registered from public.register_attendance('aaaaaaaa-0000-0000-0000-000000000001')), true, 'same token is reported as already registered');
select throws_ok($$select * from public.register_attendance(null)$$, 'P0001', 'Invalid attendance token', 'null token rejected');

-- ===== Non-admin authenticated user =====
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.sessions), 0, 'non-admin sees no sessions (RLS)');
select is((select count(*)::int from public.attendance), 0, 'non-admin sees no attendance (RLS)');
select throws_ok($$select public.set_session_registration('11111111-0000-0000-0000-000000000001', false)$$, 'P0001', 'Unauthorized', 'non-admin cannot toggle registration');
select throws_ok($$select public.save_jumua_schedule(current_date + 7, '[]'::jsonb)$$, 'P0001', 'Unauthorized', 'non-admin cannot save schedule');
select throws_ok($$delete from public.sessions$$, '42501', null, 'non-admin has no DELETE on sessions');

-- ===== Admin =====
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.sessions), 3, 'admin sees sessions');
select is((select count(*)::int from public.attendance), 1, 'admin sees attendance');
select throws_ok($$delete from public.attendance$$, '42501', null, 'admin cannot raw-delete attendance');
select throws_ok($$select public.delete_session('11111111-0000-0000-0000-000000000001')$$, 'P0001', 'Close registration before deleting this session.', 'cannot delete an open session');

select lives_ok($$select public.set_session_registration('11111111-0000-0000-0000-000000000001', false)$$, 'admin closes registration');
select throws_ok($$select public.delete_session('11111111-0000-0000-0000-000000000001')$$, 'P0001', 'This session has attendance records and cannot be deleted.', 'session with attendance cannot be deleted');
select throws_ok($$select public.update_session_schedule('11111111-0000-0000-0000-000000000001', current_date + 7, now() + interval '7 days', now() + interval '7 days 1 hour')$$, 'P0001', null, 'session with attendance cannot move date');
select lives_ok($$select public.delete_session('11111111-0000-0000-0000-000000000002')$$, 'empty future session can be deleted');

-- Registration closed -> anon rejected
reset role; set local role anon;
select throws_ok($$select * from public.register_attendance('aaaaaaaa-0000-0000-0000-000000000002')$$, 'P0001', 'No active Jumu''a session', 'registration rejected when closed');

select * from finish();
rollback;
