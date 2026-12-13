-- Rollback for 20261213000000_admin_management.sql (run manually, only if needed).
-- Removes roles/invitations/audit objects. Existing admin_users rows (and therefore access) are kept;
-- is_admin() was never changed. NOTE: this DROPS the invitation and audit history.
DROP FUNCTION IF EXISTS public.set_admin_role(uuid, text);
DROP FUNCTION IF EXISTS public.remove_admin(uuid);
DROP FUNCTION IF EXISTS public.claim_admin_invitation();
DROP FUNCTION IF EXISTS public.revoke_admin_invitation(uuid);
DROP FUNCTION IF EXISTS public.resend_admin_invitation(uuid);
DROP FUNCTION IF EXISTS public.create_admin_invitation(text, text);
DROP FUNCTION IF EXISTS public.list_admin_audit(integer);
DROP FUNCTION IF EXISTS public.list_admin_invitations();
DROP FUNCTION IF EXISTS public.list_admins();
DROP FUNCTION IF EXISTS public.get_my_admin_role();
DROP FUNCTION IF EXISTS public._admin_audit(text, text, uuid, jsonb);
DROP FUNCTION IF EXISTS public._admin_role();
DROP TABLE IF EXISTS public.admin_audit_log;
DROP FUNCTION IF EXISTS public.admin_audit_log_immutable();
DROP TABLE IF EXISTS public.admin_invitations;
ALTER TABLE public.admin_users DROP CONSTRAINT IF EXISTS admin_users_role_check;
ALTER TABLE public.admin_users DROP COLUMN IF EXISTS invited_by;
ALTER TABLE public.admin_users DROP COLUMN IF EXISTS role;
-- Also remove the record in supabase_migrations.schema_migrations for version 20261213000000
-- (or use `supabase migration repair --status reverted 20261213000000`).
