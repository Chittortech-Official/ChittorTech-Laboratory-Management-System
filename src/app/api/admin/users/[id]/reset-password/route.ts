import { requireQaManagerAdmin, noStoreJson } from '@/lib/auth/adminGuard';
import {
  generateSecureTempPassword,
  getAdminSupabaseClient,
  normalizeLabRole,
} from '@/lib/auth/roleStore';
import { revokeAllUserSessions } from '@/lib/auth/session';
import { insertAuditLog } from '@/lib/laboratory/auditHelper';
import { getAppBaseUrl, isSmtpConfigured, sendPasswordResetLinkEmail } from '@/lib/mail/mailer';

// POST /api/admin/users/[id]/reset-password -> QA Manager only (direct credential reset)
export async function POST(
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
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : '';

    const supabase = getAdminSupabaseClient();
    if (!supabase) {
      return noStoreJson({ success: false, error: 'Database admin service not configured.' }, { status: 500 });
    }

    const [{ data: target, error: fetchErr }, { data: authLookup, error: authErr }] = await Promise.all([
      supabase
        .from('user_role_assignments')
        .select('id, user_id, email, full_name, role, is_active')
        .eq('user_id', id)
        .maybeSingle(),
      supabase.auth.admin.getUserById(id),
    ]);

    if (authErr || !authLookup?.user) {
      return noStoreJson(
        {
          success: false,
          code: 'USER_NOT_FOUND_IN_AUTH',
          error: 'Target authentication account no longer exists in Supabase Auth.',
        },
        { status: 404 }
      );
    }

    if (fetchErr || !target || !target.email) {
      return noStoreJson({ success: false, error: 'Target user role assignment not found.' }, { status: 404 });
    }

    const tempPassword = generateSecureTempPassword();
    const { error: updErr } = await supabase.auth.admin.updateUserById(id, {
      password: tempPassword,
      user_metadata: {
        ...(authLookup.user.user_metadata || {}),
        must_change_password: true,
      },
    });

    if (updErr) {
      return noStoreJson(
        { success: false, error: 'Failed to update user password in Supabase Auth.' },
        { status: 502 }
      );
    }

    // Revoke all existing application sessions for the target user
    await revokeAllUserSessions(id, 'qa_manager_password_reset');

    const loginUrl = getAppBaseUrl(request);
    let emailSent = false;
    let emailError: string | undefined;
    if (isSmtpConfigured()) {
      const mailRes = await sendPasswordResetLinkEmail({
        fullName: target.full_name || target.email,
        email: target.email,
        loginUrl,
        temporaryPassword: tempPassword,
        initiatedByName: auth.session.fullName,
      });
      emailSent = mailRes.success;
      emailError = mailRes.error;
    } else {
      emailError = 'SMTP service is not configured on server.';
    }

    await insertAuditLog({
      supabase,
      recordId: target.id,
      sampleId: target.email,
      action: 'PASSWORD_RESET_INITIATED',
      actorRole: auth.role,
      changedById: auth.session.sub,
      changedByName: auth.session.fullName,
      changedByEmail: auth.session.email,
      oldValues: { role: normalizeLabRole(target.role), is_active: target.is_active !== false },
      newValues: { passwordResetDirect: true, mustChangePassword: true, emailSent, sessionsRevoked: true },
      reason: reason || `Direct password reset performed by QA Manager (${auth.session.fullName})`,
    });

    if (!emailSent) {
      return noStoreJson(
        {
          success: false,
          passwordUpdated: true,
          emailSent: false,
          error: emailError || 'Password was reset in Supabase Auth, but SMTP credential delivery failed.',
        },
        { status: 502 }
      );
    }

    return noStoreJson({
      success: true,
      emailSent: true,
      message: 'Temporary replacement password generated, emailed to user, and prior sessions revoked.',
    });
  } catch {
    return noStoreJson({ success: false, error: 'Internal server error.' }, { status: 500 });
  }
}

