import { requireQaManagerAdmin, noStoreJson } from '@/lib/auth/adminGuard';
import {
  DEFAULT_COMPANY_NAME,
  DEFAULT_PLANT_NAME,
  generateSecureTempPassword,
  getAdminSupabaseClient,
  LAB_ROLE_LABELS,
  listAllAuthUsers,
  normalizeLabRole,
} from '@/lib/auth/roleStore';
import { validateFullNameInput } from '@/lib/auth/userNameHelper';
import { insertAuditLog } from '@/lib/laboratory/auditHelper';
import { getAppBaseUrl, sendAccountActivationInviteEmail } from '@/lib/mail/mailer';
import { LabRole } from '@/types';

const ALLOWED_BASE_ROLES: LabRole[] = ['tester', 'technical_manager'];
const ALLOWED_ALL_ROLES: LabRole[] = ['tester', 'technical_manager', 'qa_manager'];
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// GET /api/admin/users?search=...&role=all|tester|technical_manager|qa_manager&status=all|active|inactive&page=1&pageSize=15
export async function GET(request: Request) {
  try {
    const auth = await requireQaManagerAdmin(request);
    if (!auth.ok) return auth.response;

    const supabase = getAdminSupabaseClient();
    if (!supabase) {
      return noStoreJson({ success: false, error: 'Database admin service not configured.' }, { status: 500 });
    }

    const { searchParams } = new URL(request.url);
    const search = (searchParams.get('search') || '').trim().toLowerCase();
    const roleFilter = (searchParams.get('role') || 'all').trim().toLowerCase();
    const statusFilter = (searchParams.get('status') || 'all').trim().toLowerCase();
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(searchParams.get('pageSize') || '15', 10) || 15));

    const [
      { data: allRoleRows, error },
      { count: pendingAccCount },
      { count: pendingUpgradeCount },
      allAuthUsers,
    ] = await Promise.all([
      supabase
        .from('user_role_assignments')
        .select('id, user_id, email, full_name, role, is_active, assigned_by, assigned_reason, created_at, updated_at')
        .order('created_at', { ascending: false }),
      supabase.from('account_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('role_upgrade_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      listAllAuthUsers(supabase),
    ]);

    if (error) {
      return noStoreJson({ success: false, error: 'Failed to load user directory.' }, { status: 500 });
    }

    const authMap = new Map<string, { lastSignInAt: string | null; emailConfirmedAt: string | null }>();
    for (const u of allAuthUsers) {
      if (!(u as any)?.deleted_at) {
        authMap.set(u.id, {
          lastSignInAt: u.last_sign_in_at || null,
          emailConfirmedAt: u.email_confirmed_at || null,
        });
      }
    }

    // Reconcile strictly against existing Supabase Auth users (exclude orphaned role rows)
    const reconciledUsers = (allRoleRows || [])
      .filter((r: any) => authMap.has(r.user_id))
      .map((r: any) => {
        const authMeta = authMap.get(r.user_id)!;
        const pendingActivation = !authMeta.emailConfirmedAt && !authMeta.lastSignInAt;
        return {
          id: r.user_id as string,
          email: r.email as string,
          fullName: (typeof r.full_name === 'string' ? r.full_name.trim() : '') as string,
          role: normalizeLabRole(r.role),
          isActive: r.is_active !== false,
          pendingActivation,
          lastSignInAt: authMeta.lastSignInAt,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        };
      });

    const totalUsersCount = reconciledUsers.length;
    const activeUsersCount = reconciledUsers.filter((u) => u.isActive).length;

    const filteredUsers = reconciledUsers.filter((u) => {
      if (roleFilter !== 'all' && ['tester', 'technical_manager', 'qa_manager'].includes(roleFilter)) {
        if (u.role !== roleFilter) return false;
      }
      if (statusFilter === 'active' && !u.isActive) return false;
      if (statusFilter === 'inactive' && u.isActive) return false;
      if (search) {
        const haystack = `${u.fullName} ${u.email}`.toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    const from = (page - 1) * pageSize;
    const pagedUsers = filteredUsers.slice(from, from + pageSize);

    return noStoreJson({
      success: true,
      users: pagedUsers,
      total: filteredUsers.length,
      page,
      pageSize,
      summary: {
        totalUsers: totalUsersCount,
        activeUsers: activeUsersCount,
        pendingAccountRequests: pendingAccCount || 0,
        pendingRoleUpgradeRequests: pendingUpgradeCount || 0,
      },
    });
  } catch {
    return noStoreJson({ success: false, error: 'Internal server error.' }, { status: 500 });
  }
}

// POST /api/admin/users -> Direct Account Creation & Auto-Approval by QA Manager
export async function POST(request: Request) {
  let claimedLockEmail: string | null = null;
  try {
    const auth = await requireQaManagerAdmin(request);
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => ({}));

    const nameCheck = validateFullNameInput(body?.fullName);
    if (!nameCheck.valid) {
      return noStoreJson(
        { success: false, code: 'INVALID_FULL_NAME', error: nameCheck.error || 'Full name is required.' },
        { status: 400 }
      );
    }
    const fullName = nameCheck.value;

    const workEmail = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!workEmail || workEmail.length > 254 || !EMAIL_REGEX.test(workEmail)) {
      return noStoreJson(
        { success: false, code: 'INVALID_EMAIL', error: 'Please enter a valid work email address.' },
        { status: 400 }
      );
    }

    const rawRole = typeof body?.role === 'string' ? body.role.trim().toLowerCase() : '';
    if (
      rawRole === 'system_admin' ||
      rawRole === 'super_admin' ||
      rawRole === 'superadmin' ||
      rawRole === 'admin'
    ) {
      return noStoreJson(
        {
          success: false,
          code: 'FORBIDDEN_ROLE_DELEGATION',
          error: 'QA Managers are not permitted to create System Admin or Super Admin accounts.',
        },
        { status: 403 }
      );
    }
    if (!ALLOWED_ALL_ROLES.includes(rawRole as LabRole)) {
      return noStoreJson(
        { success: false, code: 'INVALID_ROLE', error: 'Please select a valid employee role.' },
        { status: 400 }
      );
    }
    const assignedRole = rawRole as LabRole;

    if (body?.confirmed !== true) {
      return noStoreJson(
        {
          success: false,
          code: 'CONFIRMATION_REQUIRED',
          error: 'Please confirm direct account creation before submitting.',
        },
        { status: 400 }
      );
    }

    const supabase = getAdminSupabaseClient();
    if (!supabase) {
      return noStoreJson({ success: false, error: 'Database admin service not configured.' }, { status: 500 });
    }

    // 1. Resolve authoritative role & organization/plant/laboratory scope strictly from protected DB/app_metadata (NEVER user_metadata)
    const [{ data: actorRoleRow, error: actorRoleErr }, { data: actorAuthData, error: actorAuthErr }] =
      await Promise.all([
        supabase
          .from('user_role_assignments')
          .select('user_id, role, is_active, full_name, organization_id, plant_id, laboratory_id, can_create_qa_manager')
          .eq('user_id', auth.session.sub)
          .maybeSingle(),
        supabase.auth.admin.getUserById(auth.session.sub),
      ]);

    if (actorRoleErr && (actorRoleErr.code === '42703' || actorRoleErr.message?.includes('column'))) {
      return noStoreJson(
        {
          success: false,
          code: 'MIGRATION_REQUIRED',
          error:
            'Security scope columns are not installed yet. Run supabase/direct_account_creation_security_migration.sql in Supabase SQL Editor.',
        },
        { status: 503 }
      );
    }

    if (
      actorRoleErr ||
      !actorRoleRow ||
      normalizeLabRole(actorRoleRow.role) !== 'qa_manager' ||
      actorRoleRow.is_active === false ||
      actorAuthErr ||
      !actorAuthData?.user
    ) {
      return noStoreJson(
        {
          success: false,
          code: 'FORBIDDEN_ACTOR',
          error: 'Active QA Manager assignment could not be verified.',
        },
        { status: 403 }
      );
    }

    // 2. Secure QA Manager delegation (protected DB flag, server-only app_metadata, or env flag — NEVER user_metadata)
    if (!ALLOWED_BASE_ROLES.includes(assignedRole)) {
      const delegationAllowed =
        process.env.ALLOW_QA_MANAGER_DIRECT_CREATION === 'true' ||
        actorRoleRow.can_create_qa_manager === true ||
        actorAuthData.user.app_metadata?.can_create_qa_manager === true;
      if (!delegationAllowed) {
        return noStoreJson(
          {
            success: false,
            code: 'FORBIDDEN_ROLE_DELEGATION',
            error: 'QA Manager role delegation is not enabled for direct account creation.',
          },
          { status: 403 }
        );
      }
    }

    const orgId = typeof actorRoleRow.organization_id === 'string' ? actorRoleRow.organization_id.trim() : '';
    const plantId = typeof actorRoleRow.plant_id === 'string' ? actorRoleRow.plant_id.trim() : '';
    const labId = typeof actorRoleRow.laboratory_id === 'string' ? actorRoleRow.laboratory_id.trim() : '';

    if (!orgId || !plantId || !labId) {
      return noStoreJson(
        {
          success: false,
          code: 'SCOPE_NOT_ASSIGNED',
          error: 'Your QA Manager account does not have a verified database organization, plant, and laboratory scope.',
        },
        { status: 403 }
      );
    }

    if (
      (typeof body?.organizationId === 'string' && body.organizationId.trim() && body.organizationId.trim() !== orgId) ||
      (typeof body?.plantId === 'string' && body.plantId.trim() && body.plantId.trim() !== plantId) ||
      (typeof body?.laboratoryId === 'string' && body.laboratoryId.trim() && body.laboratoryId.trim() !== labId)
    ) {
      return noStoreJson(
        {
          success: false,
          code: 'CROSS_PLANT_FORBIDDEN',
          error: 'Cross-organization, cross-plant, or cross-laboratory account creation is not permitted.',
        },
        { status: 403 }
      );
    }

    // Validate complete scope hierarchy against authoritative organizations -> plants -> laboratories tables
    const { data: labHierarchy, error: hierarchyErr } = await supabase
      .from('laboratories')
      .select('id, plant_id, organization_id, is_active')
      .eq('id', labId)
      .eq('plant_id', plantId)
      .eq('organization_id', orgId)
      .maybeSingle();

    if (hierarchyErr && (hierarchyErr.code === 'PGRST205' || hierarchyErr.code === '42P01')) {
      return noStoreJson(
        {
          success: false,
          code: 'MIGRATION_REQUIRED',
          error:
            'Organization/plant/laboratory hierarchy tables are not installed yet. Run supabase/direct_account_creation_security_migration.sql in Supabase SQL Editor.',
        },
        { status: 503 }
      );
    }

    if (hierarchyErr || !labHierarchy || labHierarchy.is_active === false) {
      return noStoreJson(
        {
          success: false,
          code: 'INVALID_SCOPE_HIERARCHY',
          error: 'Assigned organization, plant, and laboratory scope hierarchy is invalid or inactive.',
        },
        { status: 403 }
      );
    }

    // 3. Distributed database-backed concurrency & idempotency claim (multi-instance safe)
    await supabase
      .from('admin_account_provisioning_claims')
      .delete()
      .eq('email', workEmail)
      .eq('status', 'claiming')
      .lt('expires_at', new Date().toISOString())
      .then(() => undefined, () => undefined);

    let { error: claimErr } = await supabase.from('admin_account_provisioning_claims').insert([
      {
        email: workEmail,
        status: 'claiming',
        created_by: auth.session.sub,
        organization_id: orgId,
        plant_id: plantId,
        laboratory_id: labId,
      },
    ]);

    if (claimErr?.code === '23505') {
      const { data: existingClaim } = await supabase
        .from('admin_account_provisioning_claims')
        .select('status, provisioned_user_id')
        .eq('email', workEmail)
        .maybeSingle();

      if (existingClaim?.status === 'completed') {
        // Verify whether the previously provisioned Auth user still exists (handles deleted test accounts safely)
        let stillExistsInAuth = false;
        if (existingClaim.provisioned_user_id) {
          const { data: authCheck, error: authCheckErr } = await supabase.auth.admin.getUserById(
            existingClaim.provisioned_user_id
          );
          stillExistsInAuth =
            !authCheckErr && Boolean(authCheck?.user) && !Boolean((authCheck?.user as any)?.deleted_at);
        }

        if (!stillExistsInAuth) {
          await supabase
            .from('admin_account_provisioning_claims')
            .delete()
            .eq('email', workEmail)
            .eq('status', 'completed')
            .then(() => undefined, () => undefined);

          const retryInsert = await supabase.from('admin_account_provisioning_claims').insert([
            {
              email: workEmail,
              status: 'claiming',
              created_by: auth.session.sub,
              organization_id: orgId,
              plant_id: plantId,
              laboratory_id: labId,
            },
          ]);
          claimErr = retryInsert.error;
        }
      }
    }

    if (claimErr) {
      if (claimErr.code === 'PGRST205' || claimErr.code === '42P01' || claimErr.message?.includes('schema cache')) {
        return noStoreJson(
          {
            success: false,
            code: 'MIGRATION_REQUIRED',
            error:
              'Distributed provisioning claim table is not installed yet. Run supabase/direct_account_creation_security_migration.sql in Supabase SQL Editor.',
          },
          { status: 503 }
        );
      }

      if (claimErr.code === '23505') {
        const { data: existingClaim } = await supabase
          .from('admin_account_provisioning_claims')
          .select('status')
          .eq('email', workEmail)
          .maybeSingle();

        return noStoreJson(
          {
            success: false,
            code: existingClaim?.status === 'completed' ? 'EXISTING_AUTH_USER' : 'CONCURRENT_ACCOUNT_CREATION',
            error:
              existingClaim?.status === 'completed'
                ? `An account with ${workEmail} already exists.`
                : `Account creation for ${workEmail} is already in progress.`,
          },
          { status: 409 }
        );
      }

      return noStoreJson({ success: false, error: 'Failed to claim provisioning lock.' }, { status: 500 });
    }

    claimedLockEmail = workEmail;

    // 4. Check duplicate email in Supabase Auth — never delete or modify existing accounts
    const allAuthUsers = await listAllAuthUsers(supabase);
    const existingAuth = allAuthUsers.find(
      (u) => !(u as any)?.deleted_at && (u.email || '').trim().toLowerCase() === workEmail
    );
    if (existingAuth) {
      await supabase
        .from('admin_account_provisioning_claims')
        .update({ status: 'completed', provisioned_user_id: existingAuth.id, updated_at: new Date().toISOString() })
        .eq('email', workEmail)
        .then(() => undefined, () => undefined);
      claimedLockEmail = null;
      return noStoreJson(
        {
          success: false,
          code: 'EXISTING_AUTH_USER',
          error: `An account with ${workEmail} already exists.`,
        },
        { status: 409 }
      );
    }

    const tempPassword = generateSecureTempPassword();
    const assignedRoleLabel = LAB_ROLE_LABELS[assignedRole];
    const loginUrl = getAppBaseUrl(request);
    const displayCompany =
      typeof actorAuthData.user.user_metadata?.company_name === 'string' && actorAuthData.user.user_metadata.company_name.trim()
        ? actorAuthData.user.user_metadata.company_name.trim()
        : DEFAULT_COMPANY_NAME;
    const displayPlant =
      typeof actorAuthData.user.user_metadata?.plant_name === 'string' && actorAuthData.user.user_metadata.plant_name.trim()
        ? actorAuthData.user.user_metadata.plant_name.trim()
        : DEFAULT_PLANT_NAME;

    // 5. Create Auth user (server-controlled app_metadata + UI-only display user_metadata)
    const { data: createdUser, error: createErr } = await supabase.auth.admin.createUser({
      email: workEmail,
      password: tempPassword,
      email_confirm: true,
      app_metadata: {
        organization_id: orgId,
        plant_id: plantId,
        laboratory_id: labId,
        role: assignedRole,
      },
      user_metadata: {
        full_name: fullName,
        company_name: displayCompany,
        plant_name: displayPlant,
        designation: assignedRoleLabel,
        must_change_password: true,
        account_approved: true,
        approved_by: auth.session.sub,
      },
    });

    const newlyCreatedUserId = createdUser?.user?.id || null;
    if (createErr || !newlyCreatedUserId) {
      return noStoreJson(
        {
          success: false,
          code: 'AUTH_PROVISION_FAILED',
          error: createErr?.message || 'Failed to provision user account in authentication service.',
        },
        { status: 502 }
      );
    }

    // 6. Assign role & verified DB scope; roll back ONLY newlyCreatedUserId if role assignment fails
    const { data: roleRow, error: roleErr } = await supabase
      .from('user_role_assignments')
      .upsert(
        [
          {
            user_id: newlyCreatedUserId,
            email: workEmail,
            full_name: fullName,
            role: assignedRole,
            is_active: true,
            organization_id: orgId,
            plant_id: plantId,
            laboratory_id: labId,
            assigned_by: auth.session.sub,
            assigned_reason: `Direct account creation & approval by QA Manager (${actorRoleRow.full_name || auth.session.email})`,
            updated_at: new Date().toISOString(),
          },
        ],
        { onConflict: 'user_id' }
      )
      .select('user_id, email, full_name, role, is_active, organization_id, plant_id, laboratory_id, created_at, updated_at')
      .single();

    if (roleErr || !roleRow) {
      await supabase.auth.admin.deleteUser(newlyCreatedUserId).catch(() => {});
      return noStoreJson(
        {
          success: false,
          code: 'ROLE_ASSIGNMENT_FAILED',
          error: 'Failed to assign role and scope. Account creation was rolled back.',
        },
        { status: 500 }
      );
    }

    // 7. Record immutable audit entry (never store passwords); roll back if audit fails
    const auditRes = await insertAuditLog({
      supabase,
      recordId: newlyCreatedUserId,
      sampleId: workEmail,
      action: 'ACCOUNT_APPROVED',
      actorRole: auth.role,
      changedById: auth.session.sub,
      changedByName: actorRoleRow.full_name || auth.session.fullName || 'QA Manager',
      changedByEmail: auth.session.email,
      oldValues: null,
      newValues: {
        user_id: newlyCreatedUserId,
        email: workEmail,
        full_name: fullName,
        role: assignedRole,
        is_active: true,
        organization_id: orgId,
        plant_id: plantId,
        laboratory_id: labId,
        direct_creation: true,
        approved_by: auth.session.sub,
      },
      reason: `Direct account created & auto-approved as ${assignedRoleLabel} by QA Manager`,
    });

    if (!auditRes.logged && !auditRes.tableMissing) {
      await supabase
        .from('user_role_assignments')
        .delete()
        .eq('user_id', newlyCreatedUserId)
        .then(() => undefined, () => undefined);
      await supabase.auth.admin.deleteUser(newlyCreatedUserId).catch(() => {});
      return noStoreJson(
        {
          success: false,
          code: 'AUDIT_LOG_FAILED',
          error: 'Failed to record creation audit trail. Account provisioning was rolled back.',
        },
        { status: 500 }
      );
    }

    // Mark distributed claim completed so retries cannot create duplicates
    await supabase
      .from('admin_account_provisioning_claims')
      .update({
        status: 'completed',
        provisioned_user_id: newlyCreatedUserId,
        updated_at: new Date().toISOString(),
      })
      .eq('email', workEmail)
      .then(() => undefined, () => undefined);
    claimedLockEmail = null;

    // 8. Send onboarding notification (account remains recoverable via Reset Password if SMTP fails)
    const mailRes = await sendAccountActivationInviteEmail({
      fullName,
      workEmail,
      loginUrl,
      temporaryPassword: tempPassword,
      assignedRoleLabel,
      plantName: displayPlant,
      adminNotes: `Directly provisioned and approved by QA Manager (${actorRoleRow.full_name || auth.session.email}).`,
    }).catch((err: any) => ({ success: false, error: err?.message || 'Email delivery failed.' }));

    return noStoreJson(
      {
        success: true,
        user: {
          id: roleRow.user_id,
          email: roleRow.email,
          fullName: roleRow.full_name,
          role: normalizeLabRole(roleRow.role),
          isActive: roleRow.is_active !== false,
          pendingActivation: true,
          organizationId: roleRow.organization_id,
          plantId: roleRow.plant_id,
          laboratoryId: roleRow.laboratory_id,
          createdAt: roleRow.created_at,
        },
        emailSent: Boolean(mailRes?.success),
        emailError: mailRes?.success ? null : mailRes?.error || null,
        recoverableViaResetPassword: !mailRes?.success,
      },
      { status: 201 }
    );
  } catch {
    return noStoreJson({ success: false, error: 'Internal server error.' }, { status: 500 });
  } finally {
    // Release failed 'claiming' lock so failed provisioning can be safely retried
    if (claimedLockEmail) {
      const supabase = getAdminSupabaseClient();
      if (supabase) {
        await supabase
          .from('admin_account_provisioning_claims')
          .delete()
          .eq('email', claimedLockEmail)
          .eq('status', 'claiming')
          .then(() => undefined, () => undefined);
      }
    }
  }
}
