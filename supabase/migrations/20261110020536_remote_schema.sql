SET local check_function_bodies = off;

CREATE TABLE "public"."admin_users" (
  "user_id"    uuid                     NOT NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "admin_users_pkey" PRIMARY KEY (user_id)
);

ALTER TABLE "public"."admin_users"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."admin_users" FROM "anon";

CREATE TABLE "public"."attendance" (
  "id"              uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "session_id"      uuid                     NOT NULL,
  "anonymous_token" uuid                     NOT NULL,
  "created_at"      timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "attendance_pkey" PRIMARY KEY (id),
  CONSTRAINT "unique_attendance" UNIQUE (session_id, anonymous_token)
);

ALTER TABLE "public"."attendance"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."attendance" FROM "anon";

CREATE TABLE "public"."sessions" (
  "id"                uuid                     NOT NULL DEFAULT gen_random_uuid(),
  "session_date"      date                     NOT NULL,
  "session_number"    integer                  NOT NULL,
  "start_time"        timestamp with time zone NOT NULL,
  "end_time"          timestamp with time zone NOT NULL,
  "registration_open" boolean                  NOT NULL DEFAULT true,
  "status"            text                     NOT NULL DEFAULT 'scheduled'::text,
  "created_at"        timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "sessions_pkey" PRIMARY KEY (id),
  CONSTRAINT "sessions_session_number_check" CHECK (((session_number >= 1) AND (session_number <= 3))),
  CONSTRAINT "sessions_status_check" CHECK ((status = ANY (ARRAY['scheduled'::text, 'open'::text, 'closed'::text]))),
  CONSTRAINT "unique_session" UNIQUE (session_date, session_number),
  CONSTRAINT "valid_session_time" CHECK ((end_time > start_time))
);

ALTER TABLE "public"."sessions"
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE "public"."sessions" FROM "anon";

CREATE OR REPLACE FUNCTION public.is_admin()
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
    SELECT EXISTS (
        SELECT 1
        FROM public.admin_users
        WHERE user_id = (SELECT auth.uid())
    );
$function$;

REVOKE ALL ON FUNCTION "public"."is_admin"() FROM PUBLIC, "anon";

CREATE OR REPLACE FUNCTION public.register_attendance (
  p_anonymous_token uuid
)
  RETURNS TABLE (
    session_number     integer,
    session_date       date,
    already_registered boolean
  )
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
DECLARE
    v_session public.sessions%ROWTYPE;
    v_inserted BOOLEAN;
BEGIN

    -- 1. Validate anonymous token
    IF p_anonymous_token IS NULL THEN
        RAISE EXCEPTION 'Invalid attendance token';
    END IF;

    -- 2. Find the active session using server time
    SELECT *
    INTO v_session
    FROM public.sessions
    WHERE start_time <= NOW()
      AND end_time > NOW()
      AND registration_open = TRUE
      AND status <> 'closed'
    ORDER BY start_time DESC
    LIMIT 1;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'No active Jumu''a session';
    END IF;

    -- 3. Register attendance
    INSERT INTO public.attendance (
        session_id,
        anonymous_token
    )
    VALUES (
        v_session.id,
        p_anonymous_token
    )
    ON CONFLICT (session_id, anonymous_token)
    DO NOTHING
    RETURNING TRUE INTO v_inserted;

    -- 4. Return confirmation
    RETURN QUERY
    SELECT
        v_session.session_number,
        v_session.session_date,
        NOT COALESCE(v_inserted, FALSE);

END;
$function$;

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
    -- Verify administrator permissions
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;

    -- Serialize schedule modifications
    PERFORM pg_advisory_xact_lock(741852963);

    -- Validate input
    IF p_session_date IS NULL
       OR p_sessions IS NULL
       OR jsonb_typeof(p_sessions) <> 'array' THEN
        RAISE EXCEPTION 'Invalid schedule information';
    END IF;

    -- Prevent scheduling in the past
    IF p_session_date <
       (NOW() AT TIME ZONE 'America/Toronto')::date THEN
        RAISE EXCEPTION 'Past schedules cannot be modified';
    END IF;

    -- Require exactly three sessions
    SELECT COUNT(*)
    INTO v_count
    FROM jsonb_to_recordset(p_sessions)
        AS x(
            session_number integer,
            start_time timestamptz,
            end_time timestamptz
        );

    IF v_count <> 3 THEN
        RAISE EXCEPTION 'Exactly three sessions are required';
    END IF;

    -- Validate session numbers, timestamps and dates
    IF EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(p_sessions)
            AS x(
                session_number integer,
                start_time timestamptz,
                end_time timestamptz
            )
        WHERE session_number NOT IN (1, 2, 3)
           OR start_time IS NULL
           OR end_time IS NULL
           OR end_time <= start_time
           OR (start_time AT TIME ZONE 'America/Toronto')::date
                <> p_session_date
           OR (end_time AT TIME ZONE 'America/Toronto')::date
                <> p_session_date
    ) THEN
        RAISE EXCEPTION 'Invalid session number, date or time';
    END IF;

    -- Require each session number exactly once
    IF (
        SELECT COUNT(DISTINCT session_number)
        FROM jsonb_to_recordset(p_sessions)
            AS x(
                session_number integer,
                start_time timestamptz,
                end_time timestamptz
            )
    ) <> 3 THEN
        RAISE EXCEPTION 'Duplicate session numbers are not allowed';
    END IF;

    -- Prevent overlapping sessions
    IF EXISTS (
        SELECT 1
        FROM jsonb_to_recordset(p_sessions)
            AS a(
                session_number integer,
                start_time timestamptz,
                end_time timestamptz
            )
        JOIN jsonb_to_recordset(p_sessions)
            AS b(
                session_number integer,
                start_time timestamptz,
                end_time timestamptz
            )
          ON a.session_number < b.session_number
         AND a.start_time < b.end_time
         AND a.end_time > b.start_time
    ) THEN
        RAISE EXCEPTION 'Sessions cannot overlap';
    END IF;

    -- Lock existing sessions for this date
    PERFORM id
    FROM public.sessions
    WHERE session_date = p_session_date
    FOR UPDATE;

    -- Do not modify a schedule while registration is open
    IF EXISTS (
        SELECT 1
        FROM public.sessions
        WHERE session_date = p_session_date
          AND registration_open = TRUE
    ) THEN
        RAISE EXCEPTION
            'Close registration before modifying this schedule.';
    END IF;

    -- Insert or update all three sessions
    FOR v_session IN
        SELECT *
        FROM jsonb_to_recordset(p_sessions)
            AS x(
                session_number integer,
                start_time timestamptz,
                end_time timestamptz
            )
    LOOP
        INSERT INTO public.sessions (
            session_date,
            session_number,
            start_time,
            end_time,
            registration_open,
            status
        )
        VALUES (
            p_session_date,
            v_session.session_number,
            v_session.start_time,
            v_session.end_time,
            FALSE,
            'scheduled'
        )
        ON CONFLICT (session_date, session_number)
        DO UPDATE SET
            start_time = EXCLUDED.start_time,
            end_time = EXCLUDED.end_time;
    END LOOP;

END;
$function$;

REVOKE ALL ON FUNCTION "public"."save_jumua_schedule"(date, jsonb) FROM PUBLIC, "anon";

CREATE OR REPLACE FUNCTION public.set_session_registration (
  p_session_id uuid,
  p_open       boolean
)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO ''
  AS $function$
DECLARE
    v_session public.sessions%ROWTYPE;
BEGIN
    -- Verify administrator permissions
    IF NOT (SELECT public.is_admin()) THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;

    -- Prevent simultaneous registration changes
    PERFORM pg_advisory_xact_lock(741852963);

    -- Find and lock the selected session
    SELECT *
    INTO v_session
    FROM public.sessions
    WHERE id = p_session_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Session not found';
    END IF;

    -- Validate opening conditions
    IF p_open THEN

        -- The session must belong to today's date in Ottawa
        IF v_session.session_date <>
           (NOW() AT TIME ZONE 'America/Toronto')::date THEN
            RAISE EXCEPTION
                'Registration can only be opened on the scheduled session date.';
        END IF;

        -- Current time must be within the session time window
        IF v_session.start_time > NOW()
           OR v_session.end_time <= NOW() THEN
            RAISE EXCEPTION
                'Registration can only be opened during the scheduled session time.';
        END IF;

        -- Do not open a closed session
        IF v_session.status = 'closed' THEN
            RAISE EXCEPTION
                'This session has been closed and cannot be reopened.';
        END IF;

        -- Close every other open session
        UPDATE public.sessions
        SET registration_open = false
        WHERE registration_open = true
          AND id <> p_session_id;

    END IF;

    -- Open or close the selected session
    UPDATE public.sessions
    SET registration_open = p_open
    WHERE id = p_session_id;

END;
$function$;

REVOKE ALL ON FUNCTION "public"."set_session_registration"(uuid, boolean) FROM PUBLIC, "anon";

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
    -- Verify administrator permissions
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;

    -- Serialize schedule modifications
    PERFORM pg_advisory_xact_lock(741852963);

    -- Validate inputs
    IF p_session_id IS NULL
       OR p_session_date IS NULL
       OR p_start_time IS NULL
       OR p_end_time IS NULL THEN
        RAISE EXCEPTION 'Invalid session information';
    END IF;

    IF p_end_time <= p_start_time THEN
        RAISE EXCEPTION 'End time must be later than start time';
    END IF;

    -- Ensure timestamps match the Ottawa session date
    IF (p_start_time AT TIME ZONE 'America/Toronto')::date
           <> p_session_date
       OR (p_end_time AT TIME ZONE 'America/Toronto')::date
           <> p_session_date THEN
        RAISE EXCEPTION
            'Session timestamps do not match the scheduled date';
    END IF;

    -- Prevent modifications to past sessions
    IF p_session_date <
       (NOW() AT TIME ZONE 'America/Toronto')::date THEN
        RAISE EXCEPTION 'Past sessions cannot be modified';
    END IF;

    -- Lock selected session
    SELECT *
    INTO v_session
    FROM public.sessions
    WHERE id = p_session_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Session not found';
    END IF;

    -- Prevent editing while registration is open
    IF v_session.registration_open THEN
        RAISE EXCEPTION
            'Close registration before modifying this session.';
    END IF;

    -- Prevent overlapping sessions
    IF EXISTS (
        SELECT 1
        FROM public.sessions
        WHERE session_date = p_session_date
          AND id <> p_session_id
          AND start_time < p_end_time
          AND end_time > p_start_time
    ) THEN
        RAISE EXCEPTION
            'This time overlaps with another session.';
    END IF;

    -- Update schedule
    UPDATE public.sessions
    SET
        session_date = p_session_date,
        start_time = p_start_time,
        end_time = p_end_time
    WHERE id = p_session_id;

END;
$function$;

REVOKE ALL ON FUNCTION "public"."update_session_schedule"(uuid, date, timestamp WITH time zone, timestamp WITH time zone) FROM PUBLIC, "anon";

ALTER TABLE "public"."admin_users"
  ADD CONSTRAINT "admin_users_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."attendance"
  ADD CONSTRAINT "attendance_session_id_fkey" FOREIGN KEY (session_id) REFERENCES public.sessions(id) ON DELETE CASCADE;

CREATE INDEX idx_attendance_session ON public.attendance USING btree (session_id);

CREATE INDEX idx_sessions_date ON public.sessions USING btree (session_date);

CREATE UNIQUE INDEX one_open_registration_session ON public.sessions USING btree (registration_open)
  WHERE (registration_open = true);

CREATE POLICY "Admins can read their own record" ON "public"."admin_users"
  FOR SELECT
  TO "authenticated"
  USING ((user_id = ( SELECT auth.uid() AS uid)));

CREATE POLICY "Admins can delete attendance" ON "public"."attendance"
  FOR DELETE
  TO "authenticated"
  USING (( SELECT public.is_admin() AS is_admin));

CREATE POLICY "Admins can view attendance" ON "public"."attendance"
  FOR SELECT
  TO "authenticated"
  USING (( SELECT public.is_admin() AS is_admin));

CREATE POLICY "Admins can delete sessions" ON "public"."sessions"
  FOR DELETE
  TO "authenticated"
  USING (( SELECT public.is_admin() AS is_admin));

CREATE POLICY "Admins can view sessions" ON "public"."sessions"
  FOR SELECT
  TO "authenticated"
  USING (( SELECT public.is_admin() AS is_admin));

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."is_admin"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_admin"() TO "service_role";

REVOKE ALL ON FUNCTION "public"."register_attendance"(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION "public"."register_attendance"(uuid) TO "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."register_attendance"(uuid) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."register_attendance"(uuid) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."register_attendance"(uuid) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."save_jumua_schedule"(date, jsonb) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."save_jumua_schedule"(date, jsonb) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."save_jumua_schedule"(date, jsonb) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."save_jumua_schedule"(date, jsonb) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."set_session_registration"(uuid, boolean) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."set_session_registration"(uuid, boolean) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_session_registration"(uuid, boolean) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."set_session_registration"(uuid, boolean) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."update_session_schedule"(uuid, date, timestamp WITH time zone, timestamp WITH time zone) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."update_session_schedule"(uuid, date, timestamp WITH time zone, timestamp WITH time zone) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."update_session_schedule"(uuid, date, timestamp WITH time zone, timestamp WITH time zone) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."update_session_schedule"(uuid, date, timestamp WITH time zone, timestamp WITH time zone) TO "service_role";

REVOKE ALL ON TABLE "public"."admin_users" FROM "authenticated";

GRANT SELECT ON TABLE "public"."admin_users" TO "authenticated";

REVOKE ALL ON TABLE "public"."admin_users" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."admin_users" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."admin_users" TO "service_role";

REVOKE ALL ON TABLE "public"."attendance" FROM "authenticated";

GRANT DELETE, SELECT ON TABLE "public"."attendance" TO "authenticated";

REVOKE ALL ON TABLE "public"."attendance" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."attendance" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."attendance" TO "service_role";

REVOKE ALL ON TABLE "public"."sessions" FROM "authenticated";

GRANT DELETE, SELECT ON TABLE "public"."sessions" TO "authenticated";

REVOKE ALL ON TABLE "public"."sessions" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."sessions" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."sessions" TO "service_role";

