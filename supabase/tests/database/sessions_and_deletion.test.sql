begin;
select plan(49);

-- ---------- fixtures (as postgres) ----------
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','admin@test.local'),
  ('00000000-0000-0000-0000-0000000000b2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','user@test.local');
insert into public.admin_users (user_id) values ('00000000-0000-0000-0000-0000000000a1');

-- Toronto "today" and the dates used by the tests, exposed through GUCs so every role can read them
select set_config('t.today', ((now() at time zone 'America/Toronto')::date)::text, true);
select set_config('t.f1',  ((now() at time zone 'America/Toronto')::date + 14)::text, true); -- future, mixed
select set_config('t.f2',  ((now() at time zone 'America/Toronto')::date + 21)::text, true); -- future, empty
select set_config('t.f3',  ((now() at time zone 'America/Toronto')::date + 28)::text, true); -- future, nothing yet
select set_config('t.f4',  ((now() at time zone 'America/Toronto')::date + 35)::text, true); -- future, open registration
select set_config('t.p1',  ((now() at time zone 'America/Toronto')::date - 14)::text, true); -- past, with attendance

-- Helper: build a schedule payload. Arguments: date, three start/end pairs (HH:MM, Toronto), session numbers.
create function public.t_payload(d date, a text, b text, c text, e text, f text, g text, nums int[] default '{1,2,3}')
returns jsonb language sql as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'session_number', nums[i],
    'start_time', ((d + (array[a,c,f])[i]::time) at time zone 'America/Toronto'),
    'end_time',   ((d + (array[b,e,g])[i]::time) at time zone 'America/Toronto'))), '[]'::jsonb)
  from generate_subscripts(nums, 1) i;
$$;
grant execute on function public.t_payload(date,text,text,text,text,text,text,int[]) to authenticated;

create function public.t_ts(d date, t text) returns timestamptz language sql as
$$ select (d + t::time) at time zone 'America/Toronto' $$;
grant execute on function public.t_ts(date,text) to authenticated;

-- f1: session 1 empty, session 2 has attendance, session 3 empty
insert into public.sessions (id, session_date, session_number, start_time, end_time, registration_open) values
  ('22222222-0000-0000-0000-000000000001', current_setting('t.f1')::date, 1, public.t_ts(current_setting('t.f1')::date,'12:00'), public.t_ts(current_setting('t.f1')::date,'13:00'), false),
  ('22222222-0000-0000-0000-000000000002', current_setting('t.f1')::date, 2, public.t_ts(current_setting('t.f1')::date,'13:15'), public.t_ts(current_setting('t.f1')::date,'14:15'), false),
  ('22222222-0000-0000-0000-000000000003', current_setting('t.f1')::date, 3, public.t_ts(current_setting('t.f1')::date,'14:30'), public.t_ts(current_setting('t.f1')::date,'15:30'), false),
-- f2: two empty sessions
  ('22222222-0000-0000-0000-000000000004', current_setting('t.f2')::date, 1, public.t_ts(current_setting('t.f2')::date,'12:00'), public.t_ts(current_setting('t.f2')::date,'13:00'), false),
  ('22222222-0000-0000-0000-000000000005', current_setting('t.f2')::date, 2, public.t_ts(current_setting('t.f2')::date,'13:15'), public.t_ts(current_setting('t.f2')::date,'14:15'), false),
-- f4: one open session (open registration is allowed by direct insert, as postgres)
  ('22222222-0000-0000-0000-000000000006', current_setting('t.f4')::date, 1, public.t_ts(current_setting('t.f4')::date,'12:00'), public.t_ts(current_setting('t.f4')::date,'13:00'), true),
-- p1: past, with attendance
  ('22222222-0000-0000-0000-000000000007', current_setting('t.p1')::date, 1, public.t_ts(current_setting('t.p1')::date,'12:00'), public.t_ts(current_setting('t.p1')::date,'13:00'), false),
-- p1 session 2: past, WITHOUT attendance
  ('22222222-0000-0000-0000-000000000008', current_setting('t.p1')::date, 2, public.t_ts(current_setting('t.p1')::date,'13:15'), public.t_ts(current_setting('t.p1')::date,'14:15'), false);
insert into public.attendance (session_id, anonymous_token) values
  ('22222222-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000001'),
  ('22222222-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000002'),
  ('22222222-0000-0000-0000-000000000007','aaaaaaaa-0000-0000-0000-000000000003');

-- ---------- database-level protection (postgres itself) ----------
select throws_ok($$delete from public.sessions where id = '22222222-0000-0000-0000-000000000002'$$, '23503', null,
  'FK RESTRICT: even a superuser DELETE of a session with attendance is refused');
select is((select count(*)::int from public.attendance), 3, 'attendance untouched after the refused delete');

-- ---------- anon ----------
set local role anon;
select throws_ok($$select public.delete_session('22222222-0000-0000-0000-000000000004')$$, '42501', null, 'anon cannot call delete_session');
select throws_ok($$select public.delete_jumua_date(current_setting('t.f2')::date)$$, '42501', null, 'anon cannot call delete_jumua_date');
select throws_ok($$select public.update_session_schedule('22222222-0000-0000-0000-000000000001', current_setting('t.f1')::date, public.t_ts(current_setting('t.f1')::date,'12:00'), public.t_ts(current_setting('t.f1')::date,'12:30'))$$, '42501', null, 'anon cannot call update_session_schedule');
select throws_ok($$select public.save_jumua_schedule(current_setting('t.f3')::date, '[]')$$, '42501', null, 'anon cannot call save_jumua_schedule');

-- ---------- non-admin authenticated ----------
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select public.delete_session('22222222-0000-0000-0000-000000000004')$$, 'P0001', 'Unauthorized', 'non-admin cannot delete a session');
select throws_ok($$select public.delete_jumua_date(current_setting('t.f2')::date)$$, 'P0001', 'Unauthorized', 'non-admin cannot delete a date');
select throws_ok($$select public.update_session_schedule('22222222-0000-0000-0000-000000000001', current_setting('t.f1')::date, public.t_ts(current_setting('t.f1')::date,'12:00'), public.t_ts(current_setting('t.f1')::date,'12:30'))$$, 'P0001', 'Unauthorized', 'non-admin cannot update a schedule');

-- ---------- admin: deletion ----------
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;

select lives_ok($$select public.delete_session('22222222-0000-0000-0000-000000000001')$$, 'admin deletes a session without attendance');
select is((select count(*)::int from public.sessions where id='22222222-0000-0000-0000-000000000001'), 0, 'that session is gone');
select throws_ok($$select public.delete_session('22222222-0000-0000-0000-000000000002')$$, 'P0001', 'This session has attendance records and cannot be deleted.', 'admin cannot delete a session with attendance');
select throws_ok($$select public.delete_session('22222222-0000-0000-0000-000000000099')$$, 'P0001', 'Session not found', 'deleting an unknown session fails cleanly');
select throws_ok($$select public.delete_jumua_date(current_setting('t.f1')::date)$$, 'P0001', 'This Jumu''a has attendance records and cannot be deleted.', 'admin cannot delete a date containing attendance');
select throws_ok($$select public.delete_jumua_date(current_setting('t.p1')::date)$$, 'P0001', null, 'admin cannot delete a past date with attendance');
select throws_ok($$select public.delete_jumua_date(current_setting('t.f4')::date)$$, 'P0001', 'Close registration before deleting this schedule.', 'cannot delete a date with an open session');
select throws_ok($$select public.delete_jumua_date(null)$$, 'P0001', 'Invalid date', 'null date rejected');
select lives_ok($$select public.delete_jumua_date(current_setting('t.f2')::date)$$, 'admin deletes an entire empty date');
select is((select count(*)::int from public.sessions where session_date = current_setting('t.f2')::date), 0, 'all sessions of that date are gone');
select throws_ok($$delete from public.attendance$$, '42501', null, 'admin has no raw DELETE on attendance');
select throws_ok($$delete from public.sessions$$, '42501', null, 'admin has no raw DELETE on sessions');

-- attendance fully preserved by every refused operation above
reset role;
select is((select count(*)::int from public.attendance), 3, 'all 3 attendance rows preserved after all deletion attempts');

-- ---------- admin: update_session_schedule ----------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;

select lives_ok($$select public.update_session_schedule('22222222-0000-0000-0000-000000000003', current_setting('t.f1')::date, public.t_ts(current_setting('t.f1')::date,'14:45'), public.t_ts(current_setting('t.f1')::date,'15:45'))$$, 'session without attendance can be re-timed');
select throws_ok($$select public.update_session_schedule('22222222-0000-0000-0000-000000000002', current_setting('t.f3')::date, public.t_ts(current_setting('t.f3')::date,'13:15'), public.t_ts(current_setting('t.f3')::date,'14:15'))$$, 'P0001', 'Sessions with attendance records cannot be modified.', 'session with attendance: date cannot be changed');
select throws_ok($$select public.update_session_schedule('22222222-0000-0000-0000-000000000007', current_setting('t.p1')::date, public.t_ts(current_setting('t.p1')::date,'12:00'), public.t_ts(current_setting('t.p1')::date,'12:30'))$$, 'P0001', 'Past sessions cannot be modified', 'past session with attendance cannot be modified');
select throws_ok($$select public.update_session_schedule('22222222-0000-0000-0000-000000000002', current_setting('t.f1')::date, public.t_ts(current_setting('t.f1')::date,'13:00'), public.t_ts(current_setting('t.f1')::date,'14:15'))$$, 'P0001', 'Sessions with attendance records cannot be modified.', 'session with attendance: start time cannot be changed');
select throws_ok($$select public.update_session_schedule('22222222-0000-0000-0000-000000000002', current_setting('t.f1')::date, public.t_ts(current_setting('t.f1')::date,'13:15'), public.t_ts(current_setting('t.f1')::date,'14:30'))$$, 'P0001', 'Sessions with attendance records cannot be modified.', 'session with attendance: end time cannot be changed');
select lives_ok($$select public.update_session_schedule('22222222-0000-0000-0000-000000000002', current_setting('t.f1')::date, public.t_ts(current_setting('t.f1')::date,'13:15'), public.t_ts(current_setting('t.f1')::date,'14:15'))$$, 'resubmitting identical values for a session with attendance is a harmless no-op');
select throws_ok($$select public.update_session_schedule('22222222-0000-0000-0000-000000000008', current_setting('t.f3')::date, public.t_ts(current_setting('t.f3')::date,'12:00'), public.t_ts(current_setting('t.f3')::date,'13:00'))$$, 'P0001', 'Past sessions cannot be modified', 'past session WITHOUT attendance cannot be moved to a future date');
select throws_ok($$select public.update_session_schedule('22222222-0000-0000-0000-000000000008', current_setting('t.p1')::date, public.t_ts(current_setting('t.p1')::date,'15:00'), public.t_ts(current_setting('t.p1')::date,'16:00'))$$, 'P0001', 'Past sessions cannot be modified', 'past session WITHOUT attendance cannot be re-timed');
select throws_ok($$select public.update_session_schedule('22222222-0000-0000-0000-000000000003', current_setting('t.f1')::date, public.t_ts(current_setting('t.f1')::date,'13:30'), public.t_ts(current_setting('t.f1')::date,'14:30'))$$, 'P0001', 'This time overlaps with another session.', 'overlap with another session rejected');
select throws_ok($$select public.update_session_schedule('22222222-0000-0000-0000-000000000003', current_setting('t.f1')::date, public.t_ts(current_setting('t.f1')::date,'15:00'), public.t_ts(current_setting('t.f1')::date,'14:00'))$$, 'P0001', 'End time must be later than start time', 'end before start rejected');
select throws_ok($$select public.update_session_schedule('22222222-0000-0000-0000-000000000003', current_setting('t.f1')::date, public.t_ts(current_setting('t.f1')::date + 1,'15:00'), public.t_ts(current_setting('t.f1')::date + 1,'16:00'))$$, 'P0001', 'Session timestamps do not match the scheduled date', 'timestamps on a different date rejected');

-- ---------- admin: save_jumua_schedule ----------
select lives_ok($$select public.save_jumua_schedule(current_setting('t.f3')::date, public.t_payload(current_setting('t.f3')::date,'12:00','13:00','13:15','14:15','14:30','15:30'))$$, 'valid three-session schedule saved');
select throws_ok($$select public.save_jumua_schedule(current_setting('t.f3')::date, public.t_payload(current_setting('t.f3')::date,'12:00','13:30','13:15','14:15','14:30','15:30'))$$, 'P0001', 'Sessions cannot overlap', 'overlapping schedule rejected');
select throws_ok($$select public.save_jumua_schedule(current_setting('t.p1')::date, public.t_payload(current_setting('t.p1')::date,'12:00','13:00','13:15','14:15','14:30','15:30'))$$, 'P0001', 'Past schedules cannot be modified', 'past-date schedule rejected');

select throws_ok($$select public.save_jumua_schedule(current_setting('t.f3')::date, public.t_payload(current_setting('t.f3')::date,'12:00','13:00','13:15','14:15','14:30','15:30','{1,2}'))$$, 'P0001', 'Exactly three sessions are required', 'two sessions rejected');
select throws_ok($$select public.save_jumua_schedule(current_setting('t.f3')::date, public.t_payload(current_setting('t.f3')::date,'12:00','13:00','13:15','14:15','14:30','15:30','{1,1,3}'))$$, 'P0001', 'Duplicate session numbers are not allowed', 'duplicate session numbers rejected');
select throws_ok($$select public.save_jumua_schedule(current_setting('t.f4')::date, public.t_payload(current_setting('t.f4')::date,'12:00','13:00','13:15','14:15','14:30','15:30'))$$, 'P0001', 'Close registration before modifying this schedule.', 'schedule with open registration cannot be saved');
-- f1 now: session 1 deleted earlier, session 2 (attendance) 13:15-14:15, session 3 (no attendance) 14:45-15:45
select throws_ok($$select public.save_jumua_schedule(current_setting('t.f1')::date, public.t_payload(current_setting('t.f1')::date,'12:00','13:00','13:20','14:20','14:30','15:30'))$$, 'P0001', 'Sessions with attendance records cannot be modified.', 'weekly schedule that re-times a session with attendance is rejected');
reset role;
select is((select count(*)::int from public.sessions where session_date=current_setting('t.f1')::date), 2, 'rejected weekly save is atomic: no session was created');
select is((select to_char(start_time at time zone 'America/Toronto','HH24:MI') from public.sessions where id='22222222-0000-0000-0000-000000000003'), '14:45', 'rejected weekly save is atomic: session without attendance was not re-timed');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$select public.save_jumua_schedule(current_setting('t.f1')::date, public.t_payload(current_setting('t.f1')::date,'12:00','13:00','13:15','14:15','14:30','15:30'))$$, 'weekly schedule that keeps the attendance session unchanged is accepted (other sessions may change)');
reset role;
select is((select to_char(start_time at time zone 'America/Toronto','HH24:MI') from public.sessions where id='22222222-0000-0000-0000-000000000003'), '14:30', 'normal future session without attendance was re-timed');
select is((select count(*)::int from public.sessions where session_date=current_setting('t.f1')::date), 3, 'missing session was re-created by the accepted weekly save');
select is((select id::text from public.sessions where session_date=current_setting('t.f1')::date and session_number=2), '22222222-0000-0000-0000-000000000002', 'session with attendance kept the same id');
select is((select to_char(start_time at time zone 'America/Toronto','HH24:MI') || '-' || to_char(end_time at time zone 'America/Toronto','HH24:MI') from public.sessions where id='22222222-0000-0000-0000-000000000002'), '13:15-14:15', 'session with attendance kept its exact times');
select is((select count(*)::int from public.attendance), 3, 'all 3 attendance rows unchanged at the end');
select is((select count(*)::int from public.attendance where session_id='22222222-0000-0000-0000-000000000002'), 2, 'frozen session still has both of its attendance rows');

select * from finish();
rollback;
