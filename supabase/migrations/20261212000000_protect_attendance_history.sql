-- Protect historical attendance records.
-- 1. Sessions that have attendance can no longer be removed (RESTRICT instead of CASCADE).
-- 2. Admins no longer get raw DELETE on sessions/attendance; they use guarded RPCs.
-- 3. Sessions with attendance are frozen: date and start/end times cannot change
--    (update_session_schedule and save_jumua_schedule).
-- 4. Sessions whose existing date is already past cannot be edited or moved.

ALTER TABLE public.attendance
  DROP CONSTRAINT attendance_session_id_fkey,
  ADD CONSTRAINT attendance_session_id_fkey
    FOREIGN KEY (session_id) REFERENCES public.sessions(id) ON DELETE RESTRICT;

DROP POLICY IF EXISTS "Admins can delete attendance" ON public.attendance;
DROP POLICY IF EXISTS "Admins can delete sessions" ON public.sessions;
REVOKE DELETE ON TABLE public.attendance FROM authenticated;
REVOKE DELETE ON TABLE public.sessions FROM authenticated;

-- Delete a single session that has no attendance and is not open.
CREATE OR REPLACE FUNCTION public.delete_session(p_session_id uuid)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
AS $function$
DECLARE
  v_session public.sessions%ROWTYPE;
BEGIN
  IF NOT (SELECT public.is_admin()) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  PERFORM pg_advisory_xact_lock(741852963);

  SELECT * INTO v_session FROM public.sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session not found';
  END IF;

  IF v_session.registration_open THEN
    RAISE EXCEPTION 'Close registration before deleting this session.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.attendance WHERE session_id = p_session_id) THEN
    RAISE EXCEPTION 'This session has attendance records and cannot be deleted.';
  END IF;

  DELETE FROM public.sessions WHERE id = p_session_id;
END;
$function$;

-- Delete every session of a date, only if none has attendance and none is open.
CREATE OR REPLACE FUNCTION public.delete_jumua_date(p_session_date date)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
AS $function$
BEGIN
  IF NOT (SELECT public.is_admin()) THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF p_session_date IS NULL THEN
    RAISE EXCEPTION 'Invalid date';
  END IF;

  PERFORM pg_advisory_xact_lock(741852963);

  PERFORM 1 FROM public.sessions WHERE session_date = p_session_date FOR UPDATE;

  IF EXISTS (SELECT 1 FROM public.sessions
             WHERE session_date = p_session_date AND registration_open) THEN
    RAISE EXCEPTION 'Close registration before deleting this schedule.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.attendance a
             JOIN public.sessions s ON s.id = a.session_id
             WHERE s.session_date = p_session_date) THEN
    RAISE EXCEPTION 'This Jumu''a has attendance records and cannot be deleted.';
  END IF;

  DELETE FROM public.sessions WHERE session_date = p_session_date;
END;
$function$;

REVOKE ALL ON FUNCTION public.delete_session(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_jumua_date(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_session(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_jumua_date(date) TO authenticated;

-- update_session_schedule: freeze sessions with attendance and past sessions.
CREATE OR REPLACE FUNCTION public.update_session_schedule (
  p_session_id   uuid,
  p_session_date date,
  p_start_time   timestamp with time zone,
  p_end_time     timestamp with time zone
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
AS $function$
DECLARE
  v_session public.sessions%ROWTYPE;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  PERFORM pg_advisory_xact_lock(741852963);

  IF p_session_id IS NULL OR p_session_date IS NULL
     OR p_start_time IS NULL OR p_end_time IS NULL THEN
    RAISE EXCEPTION 'Invalid session information';
  END IF;

  IF p_end_time <= p_start_time THEN
    RAISE EXCEPTION 'End time must be later than start time';
  END IF;

  IF (p_start_time AT TIME ZONE 'America/Toronto')::date <> p_session_date
     OR (p_end_time AT TIME ZONE 'America/Toronto')::date <> p_session_date THEN
    RAISE EXCEPTION 'Session timestamps do not match the scheduled date';
  END IF;

  IF p_session_date < (NOW() AT TIME ZONE 'America/Toronto')::date THEN
    RAISE EXCEPTION 'Past sessions cannot be modified';
  END IF;

  SELECT * INTO v_session FROM public.sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session not found';
  END IF;

  IF v_session.registration_open THEN
    RAISE EXCEPTION 'Close registration before modifying this session.';
  END IF;

  -- The session as it exists today must not already be in the past (Toronto time),
  -- so a past session can never be edited or moved to a future date.
  IF v_session.session_date < (NOW() AT TIME ZONE 'America/Toronto')::date THEN
    RAISE EXCEPTION 'Past sessions cannot be modified';
  END IF;

  -- Freeze sessions that already hold attendance (date, start and end).
  IF EXISTS (SELECT 1 FROM public.attendance WHERE session_id = p_session_id)
     AND (v_session.session_date <> p_session_date
          OR v_session.start_time <> p_start_time
          OR v_session.end_time <> p_end_time) THEN
    RAISE EXCEPTION 'Sessions with attendance records cannot be modified.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.sessions
    WHERE session_date = p_session_date AND id <> p_session_id
      AND start_time < p_end_time AND end_time > p_start_time
  ) THEN
    RAISE EXCEPTION 'This time overlaps with another session.';
  END IF;

  UPDATE public.sessions
  SET session_date = p_session_date, start_time = p_start_time, end_time = p_end_time
  WHERE id = p_session_id;
END;
$function$;

-- save_jumua_schedule: same behaviour as before, plus a freeze on sessions that already
-- have attendance (their start/end times may not change; session ids are never replaced).
CREATE OR REPLACE FUNCTION public.save_jumua_schedule (
  p_session_date date,
  p_sessions     jsonb
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
AS $function$
DECLARE
  v_session RECORD;
  v_count integer;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  PERFORM pg_advisory_xact_lock(741852963);

  IF p_session_date IS NULL
     OR p_sessions IS NULL
     OR jsonb_typeof(p_sessions) <> 'array' THEN
    RAISE EXCEPTION 'Invalid schedule information';
  END IF;

  IF p_session_date < (NOW() AT TIME ZONE 'America/Toronto')::date THEN
    RAISE EXCEPTION 'Past schedules cannot be modified';
  END IF;

  SELECT COUNT(*) INTO v_count
  FROM jsonb_to_recordset(p_sessions)
    AS x(session_number integer, start_time timestamptz, end_time timestamptz);

  IF v_count <> 3 THEN
    RAISE EXCEPTION 'Exactly three sessions are required';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_sessions)
      AS x(session_number integer, start_time timestamptz, end_time timestamptz)
    WHERE session_number NOT IN (1, 2, 3)
       OR start_time IS NULL
       OR end_time IS NULL
       OR end_time <= start_time
       OR (start_time AT TIME ZONE 'America/Toronto')::date <> p_session_date
       OR (end_time AT TIME ZONE 'America/Toronto')::date <> p_session_date
  ) THEN
    RAISE EXCEPTION 'Invalid session number, date or time';
  END IF;

  IF (
    SELECT COUNT(DISTINCT session_number)
    FROM jsonb_to_recordset(p_sessions)
      AS x(session_number integer, start_time timestamptz, end_time timestamptz)
  ) <> 3 THEN
    RAISE EXCEPTION 'Duplicate session numbers are not allowed';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_sessions)
      AS a(session_number integer, start_time timestamptz, end_time timestamptz)
    JOIN jsonb_to_recordset(p_sessions)
      AS b(session_number integer, start_time timestamptz, end_time timestamptz)
      ON a.session_number < b.session_number
     AND a.start_time < b.end_time
     AND a.end_time > b.start_time
  ) THEN
    RAISE EXCEPTION 'Sessions cannot overlap';
  END IF;

  PERFORM id FROM public.sessions WHERE session_date = p_session_date FOR UPDATE;

  IF EXISTS (
    SELECT 1 FROM public.sessions
    WHERE session_date = p_session_date AND registration_open = TRUE
  ) THEN
    RAISE EXCEPTION 'Close registration before modifying this schedule.';
  END IF;

  -- Freeze: a session with attendance must keep its exact start and end time.
  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_sessions)
      AS x(session_number integer, start_time timestamptz, end_time timestamptz)
    JOIN public.sessions s
      ON s.session_date = p_session_date
     AND s.session_number = x.session_number
    WHERE (s.start_time <> x.start_time OR s.end_time <> x.end_time)
      AND EXISTS (SELECT 1 FROM public.attendance a WHERE a.session_id = s.id)
  ) THEN
    RAISE EXCEPTION 'Sessions with attendance records cannot be modified.';
  END IF;

  FOR v_session IN
    SELECT * FROM jsonb_to_recordset(p_sessions)
      AS x(session_number integer, start_time timestamptz, end_time timestamptz)
  LOOP
    INSERT INTO public.sessions (
      session_date, session_number, start_time, end_time, registration_open, status
    )
    VALUES (
      p_session_date, v_session.session_number, v_session.start_time,
      v_session.end_time, FALSE, 'scheduled'
    )
    ON CONFLICT (session_date, session_number)
    DO UPDATE SET
      start_time = EXCLUDED.start_time,
      end_time = EXCLUDED.end_time;
  END LOOP;
END;
$function$;
