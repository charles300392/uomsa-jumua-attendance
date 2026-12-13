-- Administrator management: roles, invitations, audit log.
--
-- Design
--  * admin_users gains a `role` (super_admin | admin). Existing rows default to 'admin'; if no
--    super_admin exists, the OLDEST existing administrator becomes super_admin (production has exactly one).
--  * is_admin() is unchanged, so every existing policy and RPC keeps working.
--  * admin_invitations and admin_audit_log are NOT readable or writable by clients. All access goes through
--    SECURITY DEFINER functions (empty search_path, schema-qualified) that check the caller's role.
--  * Sending the invitation email needs the service-role key, so it is done by the `admin-invitations`
--    Edge Function (server side). The function first calls these RPCs *as the user*, so the database is the
--    authority on who may invite whom.
--  * Rollback: supabase/rollbacks/20261213000000_admin_management_down.sql

-- ---------------------------------------------------------------- roles
ALTER TABLE public.admin_users
  ADD COLUMN role text NOT NULL DEFAULT 'admin',
  ADD COLUMN invited_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD CONSTRAINT admin_users_role_check CHECK (role IN ('super_admin', 'admin'));

UPDATE public.admin_users
SET role = 'super_admin'
WHERE NOT EXISTS (SELECT 1 FROM public.admin_users WHERE role = 'super_admin')
  AND user_id = (SELECT user_id FROM public.admin_users ORDER BY created_at, user_id LIMIT 1);

-- ---------------------------------------------------------------- invitations
CREATE TABLE public.admin_invitations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email       text NOT NULL,
  role        text NOT NULL,
  status      text NOT NULL DEFAULT 'pending',
  invited_by  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL DEFAULT now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CONSTRAINT admin_invitations_email_lower CHECK (email = lower(email)),
  CONSTRAINT admin_invitations_role_check CHECK (role IN ('super_admin', 'admin')),
  CONSTRAINT admin_invitations_status_check CHECK (status IN ('pending', 'accepted', 'revoked', 'expired'))
);
CREATE UNIQUE INDEX one_pending_invitation_per_email
  ON public.admin_invitations (email) WHERE status = 'pending';

ALTER TABLE public.admin_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_invitations FROM anon, authenticated;

-- ---------------------------------------------------------------- audit log (append-only)
CREATE TABLE public.admin_audit_log (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at     timestamptz NOT NULL DEFAULT now(),
  actor_id       uuid,
  actor_email    text,
  action         text NOT NULL,
  target_email   text,
  target_user_id uuid,
  details        jsonb NOT NULL DEFAULT '{}'::jsonb
);
ALTER TABLE public.admin_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_audit_log FROM anon, authenticated;

CREATE FUNCTION public.admin_audit_log_immutable() RETURNS trigger
  LANGUAGE plpgsql SET search_path TO ''
AS $function$
BEGIN
  RAISE EXCEPTION 'The audit log is append-only';
END;
$function$;
CREATE TRIGGER admin_audit_log_no_change
  BEFORE UPDATE OR DELETE ON public.admin_audit_log
  FOR EACH ROW EXECUTE FUNCTION public.admin_audit_log_immutable();

-- ---------------------------------------------------------------- internal helpers (not callable by clients)
CREATE FUNCTION public._admin_role() RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT role FROM public.admin_users WHERE user_id = (SELECT auth.uid());
$function$;

CREATE FUNCTION public._admin_audit(p_action text, p_target_email text, p_target_user uuid, p_details jsonb)
  RETURNS void
  LANGUAGE sql SECURITY DEFINER SET search_path TO ''
AS $function$
  INSERT INTO public.admin_audit_log (actor_id, actor_email, action, target_email, target_user_id, details)
  VALUES (
    (SELECT auth.uid()),
    (SELECT email FROM auth.users WHERE id = (SELECT auth.uid())),
    p_action, p_target_email, p_target_user, COALESCE(p_details, '{}'::jsonb)
  );
$function$;

REVOKE ALL ON FUNCTION public._admin_role() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._admin_audit(text, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------- read RPCs
CREATE FUNCTION public.get_my_admin_role() RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
  SELECT public._admin_role();
$function$;

CREATE FUNCTION public.list_admins()
  RETURNS TABLE (user_id uuid, email text, role text, created_at timestamptz,
                 last_sign_in_at timestamptz, invited_by_email text)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF public._admin_role() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  RETURN QUERY
    SELECT a.user_id, u.email::text, a.role, a.created_at, u.last_sign_in_at, i.email::text
    FROM public.admin_users a
    JOIN auth.users u ON u.id = a.user_id
    LEFT JOIN auth.users i ON i.id = a.invited_by
    ORDER BY (a.role = 'super_admin') DESC, u.email;
END;
$function$;

CREATE FUNCTION public.list_admin_invitations()
  RETURNS TABLE (id uuid, email text, role text, status text, invited_by_email text,
                 created_at timestamptz, expires_at timestamptz)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF public._admin_role() IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  RETURN QUERY
    SELECT v.id, v.email,  v.role,
           CASE WHEN v.status = 'pending' AND v.expires_at <= now() THEN 'expired' ELSE v.status END,
           u.email::text, v.created_at, v.expires_at
    FROM public.admin_invitations v
    LEFT JOIN auth.users u ON u.id = v.invited_by
    ORDER BY v.created_at DESC
    LIMIT 200;
END;
$function$;

CREATE FUNCTION public.list_admin_audit(p_limit integer DEFAULT 50)
  RETURNS TABLE (id bigint, created_at timestamptz, actor_email text, action text,
                 target_email text, details jsonb)
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  IF public._admin_role() IS DISTINCT FROM 'super_admin' THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  RETURN QUERY
    SELECT l.id, l.created_at, l.actor_email, l.action, l.target_email, l.details
    FROM public.admin_audit_log l
    ORDER BY l.id DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
END;
$function$;

-- ---------------------------------------------------------------- invitation RPCs
CREATE FUNCTION public.create_admin_invitation(p_email text, p_role text)
  RETURNS TABLE (id uuid, email text, role text, expires_at timestamptz)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
  v_role  text := public._admin_role();
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_row   public.admin_invitations%ROWTYPE;
BEGIN
  IF v_role IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  PERFORM pg_advisory_xact_lock(741852964);

  IF p_role IS NULL OR p_role NOT IN ('admin', 'super_admin') THEN
    RAISE EXCEPTION 'Invalid role';
  END IF;
  IF p_role = 'super_admin' AND v_role <> 'super_admin' THEN
    RAISE EXCEPTION 'Only a Super Admin can invite a Super Admin.';
  END IF;
  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR length(v_email) > 254 THEN
    RAISE EXCEPTION 'Enter a valid email address.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.admin_users a JOIN auth.users u ON u.id = a.user_id
             WHERE lower(u.email) = v_email) THEN
    RAISE EXCEPTION 'This person is already an administrator.';
  END IF;

  UPDATE public.admin_invitations
  SET status = 'expired'
  WHERE email = v_email AND status = 'pending' AND expires_at <= now();

  IF EXISTS (SELECT 1 FROM public.admin_invitations WHERE email = v_email AND status = 'pending') THEN
    RAISE EXCEPTION 'An invitation for this email is already pending. Resend or revoke it instead.';
  END IF;

  INSERT INTO public.admin_invitations (email, role, invited_by)
  VALUES (v_email, p_role, (SELECT auth.uid()))
  RETURNING * INTO v_row;

  PERFORM public._admin_audit('invitation_created', v_email, NULL, jsonb_build_object('role', p_role));
  RETURN QUERY SELECT v_row.id, v_row.email, v_row.role, v_row.expires_at;
END;
$function$;

CREATE FUNCTION public.resend_admin_invitation(p_id uuid)
  RETURNS TABLE (id uuid, email text, role text, expires_at timestamptz)
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
  v_role text := public._admin_role();
  v_row  public.admin_invitations%ROWTYPE;
BEGIN
  IF v_role IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  PERFORM pg_advisory_xact_lock(741852964);

  SELECT * INTO v_row FROM public.admin_invitations WHERE admin_invitations.id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation not found'; END IF;
  IF v_row.status NOT IN ('pending', 'expired') THEN
    RAISE EXCEPTION 'Only pending or expired invitations can be resent.';
  END IF;
  IF v_row.role = 'super_admin' AND v_role <> 'super_admin' THEN
    RAISE EXCEPTION 'Only a Super Admin can manage a Super Admin invitation.';
  END IF;

  UPDATE public.admin_invitations
  SET status = 'pending', expires_at = now() + interval '7 days'
  WHERE admin_invitations.id = p_id
  RETURNING * INTO v_row;

  PERFORM public._admin_audit('invitation_resent', v_row.email, NULL, jsonb_build_object('role', v_row.role));
  RETURN QUERY SELECT v_row.id, v_row.email, v_row.role, v_row.expires_at;
END;
$function$;

CREATE FUNCTION public.revoke_admin_invitation(p_id uuid)
  RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_role text := public._admin_role();
  v_row  public.admin_invitations%ROWTYPE;
BEGIN
  IF v_role IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  PERFORM pg_advisory_xact_lock(741852964);

  SELECT * INTO v_row FROM public.admin_invitations WHERE admin_invitations.id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitation not found'; END IF;
  IF v_row.status NOT IN ('pending', 'expired') THEN
    RAISE EXCEPTION 'Only pending or expired invitations can be revoked.';
  END IF;
  IF v_row.role = 'super_admin' AND v_role <> 'super_admin' THEN
    RAISE EXCEPTION 'Only a Super Admin can manage a Super Admin invitation.';
  END IF;

  UPDATE public.admin_invitations SET status = 'revoked' WHERE admin_invitations.id = p_id;
  PERFORM public._admin_audit('invitation_revoked', v_row.email, NULL, jsonb_build_object('role', v_row.role));
END;
$function$;

-- Called by the invited person right after they sign in / set their password.
-- Grants admin access only for the caller's OWN verified email, from a valid pending invitation.
CREATE FUNCTION public.claim_admin_invitation() RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_uid   uuid := (SELECT auth.uid());
  v_email text;
  v_inv   public.admin_invitations%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  PERFORM pg_advisory_xact_lock(741852964);

  SELECT lower(email) INTO v_email FROM auth.users
  WHERE id = v_uid AND email_confirmed_at IS NOT NULL;
  IF v_email IS NULL THEN RETURN NULL; END IF;

  IF EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = v_uid) THEN RETURN NULL; END IF;

  SELECT * INTO v_inv FROM public.admin_invitations
  WHERE email = v_email AND status = 'pending' AND expires_at > now()
  FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  INSERT INTO public.admin_users (user_id, role, invited_by)
  VALUES (v_uid, v_inv.role, v_inv.invited_by)
  ON CONFLICT (user_id) DO NOTHING;

  UPDATE public.admin_invitations
  SET status = 'accepted', accepted_at = now(), accepted_by = v_uid
  WHERE id = v_inv.id;

  PERFORM public._admin_audit('invitation_accepted', v_email, v_uid, jsonb_build_object('role', v_inv.role));
  RETURN v_inv.role;
END;
$function$;

-- ---------------------------------------------------------------- management RPCs (Super Admin only)
CREATE FUNCTION public.remove_admin(p_user_id uuid) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_target public.admin_users%ROWTYPE;
  v_email  text;
BEGIN
  IF public._admin_role() IS DISTINCT FROM 'super_admin' THEN
    RAISE EXCEPTION 'Only a Super Admin can remove administrators.';
  END IF;
  PERFORM pg_advisory_xact_lock(741852964);

  IF p_user_id = (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'You cannot remove your own access. Ask another Super Admin.';
  END IF;

  SELECT * INTO v_target FROM public.admin_users WHERE user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Administrator not found'; END IF;

  IF v_target.role = 'super_admin'
     AND (SELECT count(*) FROM public.admin_users WHERE role = 'super_admin') <= 1 THEN
    RAISE EXCEPTION 'The last Super Admin cannot be removed.';
  END IF;

  SELECT email INTO v_email FROM auth.users WHERE id = p_user_id;
  DELETE FROM public.admin_users WHERE user_id = p_user_id;
  PERFORM public._admin_audit('admin_removed', v_email, p_user_id, jsonb_build_object('role', v_target.role));
END;
$function$;

CREATE FUNCTION public.set_admin_role(p_user_id uuid, p_role text) RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_target public.admin_users%ROWTYPE;
  v_email  text;
BEGIN
  IF public._admin_role() IS DISTINCT FROM 'super_admin' THEN
    RAISE EXCEPTION 'Only a Super Admin can change roles.';
  END IF;
  PERFORM pg_advisory_xact_lock(741852964);

  IF p_role IS NULL OR p_role NOT IN ('admin', 'super_admin') THEN
    RAISE EXCEPTION 'Invalid role';
  END IF;

  SELECT * INTO v_target FROM public.admin_users WHERE user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Administrator not found'; END IF;
  IF v_target.role = p_role THEN RETURN; END IF;

  IF v_target.role = 'super_admin' AND p_role <> 'super_admin'
     AND (SELECT count(*) FROM public.admin_users WHERE role = 'super_admin') <= 1 THEN
    RAISE EXCEPTION 'The last Super Admin cannot be demoted.';
  END IF;

  UPDATE public.admin_users SET role = p_role WHERE user_id = p_user_id;
  SELECT email INTO v_email FROM auth.users WHERE id = p_user_id;
  PERFORM public._admin_audit('role_changed', v_email, p_user_id,
    jsonb_build_object('from', v_target.role, 'to', p_role));
END;
$function$;

-- ---------------------------------------------------------------- grants
DO $grants$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'get_my_admin_role()', 'list_admins()', 'list_admin_invitations()', 'list_admin_audit(integer)',
    'create_admin_invitation(text,text)', 'resend_admin_invitation(uuid)', 'revoke_admin_invitation(uuid)',
    'claim_admin_invitation()', 'remove_admin(uuid)', 'set_admin_role(uuid,text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
  END LOOP;
END
$grants$;
