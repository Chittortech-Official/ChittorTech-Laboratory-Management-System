import { requireQaManagerAdmin, noStoreJson } from '@/lib/auth/adminGuard';
import { getAdminSupabaseClient, LAB_ROLE_LABELS, normalizeLabRole } from '@/lib/auth/roleStore';
import { validateFullNameInput } from '@/lib/auth/userNameHelper';
import { revokeAllUserSessions } from '@/lib/auth/session';
import { insertAuditLog } from '@/lib/laboratory/auditHelper';
import { sendAccountStatusChangedEmail } from '@/lib/mail/mailer';
import { LabRole } from '@/types';

const ALLOWED_ROLES: LabRole[] = ['tester', 'technical_manager', 'qa_manager'];

// GET /api/admin/users/[id] -> safe user details + administrative audit history
export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireQaManagerAdmin(request);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!id || id.length > 128) {
      return noStoreJson({ success: false, error: 'Invalid user ID.' }, { status: 400 });
    }

    const supabase = getAdminSupabaseClient();
    if (!supabase) {
      return noStoreJson({ success: false, error: 'Database admin service not configured.' }, { status: 500 });
    }

    const [{ data: userRow, error }, { data: authLookup, error: authErr }] = await Promise.all([
      supabase
        .from('user_role_assignments')
        .select('user_id, email, full_name, role, is_active, assigned_by, assigned_reason, created_at, updated_at')
        .eq('user_id', id)
        .maybeSingle(),
      supabase.auth.admin.getUserById(id),
    ]);

    if (authErr || !authLookup?.user) {
      return noStoreJson(
        { success: false, code: 'USER_NOT_FOUND_IN_AUTH', error: 'User authentication account no longer exists.' },
        { status: 404 }
      );
    }

    if (error || !userRow) {
      return noStoreJson({ success: false, error: 'User not found.' }, { status: 404 });
    }

    const { data: logs } = await supabase
      .from('laboratory_audit_logs')
      .select('id, action, changed_by_name, old_values, new_values, reason, created_at')
      .eq('sample_id', userRow.email)
      .in('action', ['ROLE_ASSIGNED', 'USER_ACTIVATED', 'USER_DEACTIVATED', 'ROLE_UPGRADE_APPROVED', 'ROLE_UPGRADE_REJECTED', 'ACCOUNT_APPROVED'])
      .order('created_at', { ascending: false })
      .limit(20);

    return noStoreJson({
      success: true,
      user: {
        id: userRow.user_id,
        email: userRow.email,
        fullName: userRow.full_name,
        role: normalizeLabRole(userRow.role),
        isActive: userRow.is_active !== false,
        assignedBy: userRow.assigned_by,
        assignedReason: userRow.assigned_reason,
        createdAt: userRow.created_at,
        updatedAt: userRow.updated_at,
      },
      history: logs || [],
    });
  } catch {
    return noStoreJson({ success: false, error: 'Internal server error.' }, { status: 500 });
  }
}

// PATCH /api/admin/users/[id] -> change role and/or activate/deactivate
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireQaManagerAdmin(request);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!id || id.length > 128) {
      return noStoreJson({ success: false, error: 'Invalid user ID.' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const requestedRole = typeof body?.role === 'string' ? body.role.trim().toLowerCase() : undefined;
    const requestedActive = typeof body?.isActive === 'boolean' ? body.isActive : undefined;
    const hasFullName = Object.prototype.hasOwnProperty.call(body || {}, 'fullName');
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : '';

    let validatedFullName: string | undefined;
    if (hasFullName) {
      const check = validateFullNameInput(body?.fullName);
      if (!check.valid) {
        return noStoreJson(
          { success: false, code: 'INVALID_FULL_NAME', error: check.error || 'Invalid full name.' },
          { status: 400 }
        );
      }
      validatedFullName = check.value;
    }

    if (requestedRole !== undefined && !ALLOWED_ROLES.includes(requestedRole as LabRole)) {
      return noStoreJson({ success: false, error: 'Invalid target role.' }, { status: 400 });
    }
    if (requestedRole === undefined && requestedActive === undefined && validatedFullName === undefined) {
      return noStoreJson({ success: false, error: 'Provide fullName, role, or isActive to update.' }, { status: 400 });
    }

    // Prevent QA Manager from demoting or deactivating their own account
    if (id === auth.session.sub) {
      if ((requestedRole && requestedRole !== 'qa_manager') || requestedActive === false) {
        return noStoreJson(
          {
            success: false,
            code: 'SELF_LOCKOUT_PREVENTED',
            error: 'QA Manager cannot demote or deactivate their own account.',
          },
          { status: 403 }
        );
      }
    }

    const supabase = getAdminSupabaseClient();
    if (!supabase) {
      return noStoreJson({ success: false, error: 'Database admin service not configured.' }, { status: 500 });
    }

    const [{ data: existing, error: fetchErr }, { data: authLookup, error: authErr }] = await Promise.all([
      supabase
        .from('user_role_assignments')
        .select('*')
        .eq('user_id', id)
        .maybeSingle(),
      supabase.auth.admin.getUserById(id),
    ]);

    if (authErr || !authLookup?.user) {
      return noStoreJson(
        { success: false, code: 'USER_NOT_FOUND_IN_AUTH', error: 'Target authentication account no longer exists.' },
        { status: 404 }
      );
    }

    if (fetchErr || !existing) {
      return noStoreJson({ success: false, error: 'Target user not found.' }, { status: 404 });
    }

    const nextRole = (requestedRole as LabRole | undefined) || normalizeLabRole(existing.role);
    const nextActive = requestedActive !== undefined ? requestedActive : existing.is_active !== false;
    const nextFullName = validatedFullName !== undefined ? validatedFullName : (existing.full_name || '');

    const { data: updated, error: updErr } = await supabase
      .from('user_role_assignments')
      .update({
        role: nextRole,
        is_active: nextActive,
        full_name: nextFullName,
        assigned_by: auth.session.sub,
        assigned_reason: reason || `Updated by QA Manager (${auth.session.fullName || 'QA Manager'})`,
        updated_at: new Date().toISOString(),
      })
      .eq('user_id', id)
      .select('user_id, email, full_name, role, is_active, updated_at')
      .single();

    if (updErr) {
      if (updErr.message?.includes('LAST_QA_MANAGER_PROTECTED') || updErr.code === '23514') {
        return noStoreJson(
          {
            success: false,
            code: 'LAST_QA_MANAGER_PROTECTED',
            error: 'Cannot demote or deactivate the last active QA Manager.',
          },
          { status: 409 }
        );
      }
      return noStoreJson({ success: false, error: 'Failed to update user assignment.' }, { status: 500 });
    }

    const previousFullName = typeof existing.full_name === 'string' ? existing.full_name.trim() : '';
    const fullNameChanged = validatedFullName !== undefined && previousFullName !== nextFullName;
    const roleChanged = normalizeLabRole(existing.role) !== nextRole;
    const statusChanged = (existing.is_active !== false) !== nextActive;

    if (validatedFullName !== undefined) {
      await supabase.auth.admin
        .updateUserById(id, {
          user_metadata: {
            ...(authLookup.user.user_metadata || {}),
            full_name: nextFullName,
          },
        })
        .catch(() => {});
    }

    if (fullNameChanged) {
      await insertAuditLog({
        supabase,
        recordId: existing.id,
        sampleId: existing.email,
        action: 'USER_FULL_NAME_UPDATED',
        actorRole: auth.role,
        changedById: auth.session.sub,
        changedByName: auth.session.fullName || 'QA Manager',
        changedByEmail: auth.session.email,
        oldValues: { full_name: previousFullName || null },
        newValues: { full_name: nextFullName },
        changedFields: [
          {
            field: 'full_name',
            label: 'Full Name',
            old_value: previousFullName || null,
            new_value: nextFullName,
          },
        ],
        reason: reason || `Full name updated from "${previousFullName || 'Unassigned'}" to "${nextFullName}"`,
      });
    }

    if (roleChanged) {
      await insertAuditLog({
        supabase,
        recordId: existing.id,
        sampleId: existing.email,
        action: 'ROLE_ASSIGNED',
        actorRole: auth.role,
        changedById: auth.session.sub,
        changedByName: auth.session.fullName,
        changedByEmail: auth.session.email,
        oldValues: { role: existing.role },
        newValues: { role: nextRole },
        reason: reason || `Role changed from ${LAB_ROLE_LABELS[normalizeLabRole(existing.role)]} to ${LAB_ROLE_LABELS[nextRole]}`,
      });
    }

    if (statusChanged) {
      if (!nextActive) {
        await revokeAllUserSessions(id, 'account_deactivated');
      }
      await insertAuditLog({
        supabase,
        recordId: existing.id,
        sampleId: existing.email,
        action: nextActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
        actorRole: auth.role,
        changedById: auth.session.sub,
        changedByName: auth.session.fullName,
        changedByEmail: auth.session.email,
        oldValues: { is_active: existing.is_active !== false },
        newValues: { is_active: nextActive },
        reason: reason || (nextActive ? 'User account activated by QA Manager' : 'User account deactivated by QA Manager'),
      });

      await sendAccountStatusChangedEmail({
        fullName: existing.full_name || existing.email,
        email: existing.email,
        isActive: nextActive,
        reason,
      }).catch(() => {});
    }

    return noStoreJson({ success: true, user: updated });
  } catch {
    return noStoreJson({ success: false, error: 'Internal server error.' }, { status: 500 });
  }
}

