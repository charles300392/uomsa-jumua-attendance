begin;
select plan(49);

-- fixtures (as postgres). Isolate from any real admins in this database; everything is rolled back.
delete from public.admin_invitations;
delete from public.admin_users;
insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at) values
  ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-000000000000','authenticated','authenticated','super@t.local', now()),
  ('00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-000000000000','authenticated','authenticated','admin@t.local', now()),
  ('00000000-0000-0000-0000-00000000000c','00000000-0000-0000-0000-000000000000','authenticated','authenticated','outsider@t.local', now()),
  ('00000000-0000-0000-0000-00000000000d','00000000-0000-0000-0000-000000000000','authenticated','authenticated','unconfirmed@t.local', null),
  ('00000000-0000-0000-0000-00000000000e','00000000-0000-0000-0000-000000000000','authenticated','authenticated','expired@t.local', now()),
  ('00000000-0000-0000-0000-00000000000f','00000000-0000-0000-0000-000000000000','authenticated','authenticated','nomatch@t.local', now());
insert into public.admin_users (user_id, role) values
  ('00000000-0000-0000-0000-00000000000a','super_admin'),
  ('00000000-0000-0000-0000-00000000000b','admin');
insert into public.admin_invitations (email, role, expires_at) values
  ('unconfirmed@t.local','admin', now() + interval '1 day'),
  ('expired@t.local','admin', now() - interval '1 day');

-- ============ anonymous
set local role anon;
select throws_ok($$select public.list_admins()$$, '42501', null, 'anon cannot call list_admins');
select throws_ok($$select public.create_admin_invitation('x@y.ca','admin')$$, '42501', null, 'anon cannot invite');
select throws_ok($$select public.remove_admin('00000000-0000-0000-0000-00000000000b')$$, '42501', null, 'anon cannot remove admins');
select throws_ok($$select public.claim_admin_invitation()$$, '42501', null, 'anon cannot claim invitations');
select throws_ok($$select * from public.admin_audit_log$$, '42501', null, 'anon cannot read the audit log');

-- ============ authenticated non-admin (outsider)
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', true);
set local role authenticated;
select is(public.get_my_admin_role(), null, 'outsider has no admin role');
select is(public.is_admin(), false, 'is_admin() is false for outsider');
select throws_ok($$select * from public.list_admins()$$, 'P0001', 'Unauthorized', 'outsider cannot list admins');
select throws_ok($$select * from public.create_admin_invitation('x@y.ca','admin')$$, 'P0001', 'Unauthorized', 'outsider cannot invite');
select throws_ok($$select public.remove_admin('00000000-0000-0000-0000-00000000000b')$$, 'P0001', null, 'outsider cannot remove admins');
select throws_ok($$select * from public.admin_invitations$$, '42501', null, 'outsider cannot read invitations directly');
select throws_ok($$insert into public.admin_users(user_id, role) values ('00000000-0000-0000-0000-00000000000c','super_admin')$$, '42501', null, 'outsider cannot self-insert into admin_users');
select is(public.claim_admin_invitation(), null, 'outsider without invitation claims nothing');

-- ============ plain admin
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
set local role authenticated;
select is(public.get_my_admin_role(), 'admin', 'admin sees own role');
select is(public.is_admin(), true, 'is_admin() still true for admin');
select is((select count(*)::int from public.list_admins()), 2, 'admin can list administrators');
select lives_ok($$select * from public.create_admin_invitation('New.Student@T.local','admin')$$, 'admin can invite an Admin');
select throws_ok($$select * from public.create_admin_invitation('new.student@t.local','admin')$$, 'P0001', 'An invitation for this email is already pending. Resend or revoke it instead.', 'duplicate pending invitation rejected (case-insensitive)');
select throws_ok($$select * from public.create_admin_invitation('x@y.ca','super_admin')$$, 'P0001', 'Only a Super Admin can invite a Super Admin.', 'admin cannot invite a Super Admin');
select throws_ok($$select * from public.create_admin_invitation('super@t.local','admin')$$, 'P0001', 'This person is already an administrator.', 'cannot invite an existing administrator');
select throws_ok($$select * from public.create_admin_invitation('not-an-email','admin')$$, 'P0001', 'Enter a valid email address.', 'invalid email rejected');
select throws_ok($$select * from public.create_admin_invitation('x@y.ca','root')$$, 'P0001', 'Invalid role', 'invalid role rejected');
select throws_ok($$select public.set_admin_role('00000000-0000-0000-0000-00000000000b','super_admin')$$, 'P0001', 'Only a Super Admin can change roles.', 'admin cannot promote themselves');
select throws_ok($$select public.remove_admin('00000000-0000-0000-0000-00000000000a')$$, 'P0001', 'Only a Super Admin can remove administrators.', 'admin cannot remove a Super Admin');
select throws_ok($$select * from public.list_admin_audit(10)$$, 'P0001', 'Unauthorized', 'admin cannot read the audit log');
select throws_ok($$update public.admin_users set role='super_admin' where user_id='00000000-0000-0000-0000-00000000000b'$$, '42501', null, 'admin cannot update admin_users directly');

-- ============ super admin
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
select is(public.get_my_admin_role(), 'super_admin', 'super admin sees own role');
select lives_ok($$select * from public.create_admin_invitation('boss@t.local','super_admin')$$, 'super admin can invite a Super Admin');
select lives_ok($$select * from public.resend_admin_invitation((select id from public.list_admin_invitations() where email='boss@t.local'))$$, 'invitation can be resent');
select lives_ok($$select public.revoke_admin_invitation((select id from public.list_admin_invitations() where email='boss@t.local'))$$, 'invitation can be revoked');
select throws_ok($$select public.revoke_admin_invitation((select id from public.list_admin_invitations() where email='boss@t.local'))$$, 'P0001', 'Only pending or expired invitations can be revoked.', 'a revoked invitation cannot be revoked again');
select is((select status from public.list_admin_invitations() where email='expired@t.local'), 'expired', 'past-due invitation is reported as expired');
select lives_ok($$select * from public.resend_admin_invitation((select id from public.list_admin_invitations() where email='expired@t.local'))$$, 'expired invitation can be resent');
select throws_ok($$select public.remove_admin('00000000-0000-0000-0000-00000000000a')$$, 'P0001', 'You cannot remove your own access. Ask another Super Admin.', 'cannot remove yourself');
select throws_ok($$select public.set_admin_role('00000000-0000-0000-0000-00000000000a','admin')$$, 'P0001', 'The last Super Admin cannot be demoted.', 'last Super Admin cannot be demoted');
select lives_ok($$select public.set_admin_role('00000000-0000-0000-0000-00000000000b','super_admin')$$, 'super admin can promote an Admin');
select lives_ok($$select public.set_admin_role('00000000-0000-0000-0000-00000000000b','admin')$$, 'super admin can demote them again');
select lives_ok($$select public.remove_admin('00000000-0000-0000-0000-00000000000b')$$, 'super admin can remove an Admin');
select is((select count(*)::int from public.admin_users), 1, 'only the Super Admin remains');
select ok((select count(*) from public.list_admin_audit(50)) >= 6, 'audit log recorded the actions');

-- ============ claiming invitations (each as the invited user)
reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000d","role":"authenticated"}', true);
set local role authenticated;
select is(public.claim_admin_invitation(), null, 'unconfirmed email cannot claim');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000f","role":"authenticated"}', true);
set local role authenticated;
select is(public.claim_admin_invitation(), null, 'user whose email has no invitation cannot claim');

reset role;
insert into public.admin_invitations (email, role) values ('outsider@t.local','admin');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', true);
set local role authenticated;
select is(public.claim_admin_invitation(), 'admin', 'invited, confirmed user receives the invited role');
select is(public.is_admin(), true, 'claimed user is now an administrator');
select is(public.claim_admin_invitation(), null, 'claiming twice does nothing');

reset role;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000e","role":"authenticated"}', true);
update public.admin_invitations set status='pending', expires_at = now() - interval '1 minute' where email='expired@t.local';
set local role authenticated;
select is(public.claim_admin_invitation(), null, 'expired invitation cannot be claimed');

-- ============ audit log protections (as postgres)
reset role;
select throws_ok($$update public.admin_audit_log set action='x'$$, 'P0001', 'The audit log is append-only', 'audit log cannot be modified');
select throws_ok($$delete from public.admin_audit_log$$, 'P0001', 'The audit log is append-only', 'audit log cannot be deleted from');
select is((select count(*)::int from public.attendance), 0, 'attendance untouched by admin management');

select * from finish();
rollback;
