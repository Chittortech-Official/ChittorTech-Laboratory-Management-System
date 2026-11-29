import { requireQaManagerAdmin, noStoreJson } from '@/lib/auth/adminGuard';
import {
  DEFAULT_COMPANY_NAME,
  DEFAULT_PLANT_NAME,
  generateSecureTempPassword,
  getAdminSupabaseClient,
  listAllAuthUsers,
} from '@/lib/auth/roleStore';
import { revokeAllUserSessions } from '@/lib/auth/session';
import { insertAuditLog } from '@/lib/laboratory/auditHelper';
import {
  getAppBaseUrl,
  sendAccountActivationInviteEmail,
  sendAccountRequestStatusEmail,
} from '@/lib/mail/mailer';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function findAuthUserByEmail(
  supabase: NonNullable<ReturnType<typeof getAdminSupabaseClient>>,
  email: string
) {
  const target = email.trim().toLowerCase();
  const allUsers = await listAllAuthUsers(supabase);
  return allUsers.find((u) => (u.email || '').trim().toLowerCase() === target) || null;
}

// POST /api/admin/account-requests/[id] -> action: 'approve' | 'reject' | 'retry_invite'
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireQaManagerAdmin(request);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!id || !UUID_RE.test(id)) {
      return noStoreJson({ success: false, error: 'Invalid account request ID.' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const action = typeof body?.action === 'string' ? body.action.trim().toLowerCase() : '';
    const adminNotes = typeof body?.adminNotes === 'string' ? body.adminNotes.trim().slice(0, 1000) : null;
    const notifyApplicant = body?.notifyApplicant !== false;

    if (!['approve', 'reject', 'retry_invite'].includes(action)) {
      return noStoreJson({ success: false, error: 'Unsupported action.' }, { status: 400 });
    }

    const supabase = getAdminSupabaseClient();
    if (!supabase) {
      return noStoreJson({ success: false, error: 'Database admin service not configured.' }, { status: 500 });
    }

    const { data: reqRow, error: fetchErr } = await supabase
      .from('account_requests')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !reqRow) {
      return noStoreJson({ success: false, error: 'Account request not found.' }, { status: 404 });
    }

    const workEmail = String(reqRow.work_email || '').trim().toLowerCase();
    const fullName = String(reqRow.full_name || 'Applicant').trim();
    const nowIso = new Date().toISOString();

    // 1. REJECT
    if (action === 'reject') {
      if (reqRow.status !== 'pending') {
        return noStoreJson(
          { success: false, code: 'INVALID_STATUS', error: `Request is already ${reqRow.status}.` },
          { status: 409 }
        );
      }

      const { data: updated, error: updErr } = await supabase
        .from('account_requests')
        .update({
          status: 'rejected',
          reviewed_by: auth.session.sub,
          reviewed_by_name: auth.session.fullName,
          reviewed_at: nowIso,
          admin_notes: adminNotes,
          updated_at: nowIso,
        })
        .eq('id', id)
        .eq('status', 'pending')
        .select('*')
        .single();

      if (updErr || !updated) {
        return noStoreJson({ success: false, error: 'Concurrent update conflict or rejection failed.' }, { status: 409 });
      }

      let emailSent = false;
      if (notifyApplicant && workEmail) {
        await supabase.from('account_request_notifications_log').upsert(
          [
            {
              account_request_id: id,
              event_key: `UPDATE:${id}:rejected`,
              event_type: 'UPDATE_REJECTED',
              recipient_email: workEmail,
              status: 'processing',
            },
          ],
          { onConflict: 'event_key' }
        );
        const mailRes = await sendAccountRequestStatusEmail({
          requestId: id,
          fullName,
          workEmail,
          companyName: reqRow.company_name || 'ChittorTech',
          plantName: reqRow.plant_name || 'ChittorTech Plant',
          status: 'rejected',
          adminNotes,
        });
        emailSent = mailRes.success;
        await supabase
          .from('account_request_notifications_log')
          .update({ status: emailSent ? 'sent' : 'failed', error_message: mailRes.error || null, updated_at: nowIso })
          .eq('event_key', `UPDATE:${id}:rejected`);
      }

      await insertAuditLog({
        supabase,
        recordId: id,
        sampleId: workEmail,
        action: 'ACCOUNT_REJECTED',
        actorRole: auth.role,
        changedById: auth.session.sub,
        changedByName: auth.session.fullName,
        changedByEmail: auth.session.email,
        oldValues: { status: 'pending' },
        newValues: { status: 'rejected' },
        reason: adminNotes || `Rejected account request for ${workEmail}`,
      });

      return noStoreJson({ success: true, request: updated, emailSent });
    }

    // 2. RETRY CREDENTIAL DELIVERY (when previous approval created account but email delivery failed)
    if (action === 'retry_invite') {
      if (reqRow.status !== 'approved' || !reqRow.provisioned_user_id) {
        return noStoreJson(
          { success: false, error: 'Retry delivery is only available for approved provisioned requests.' },
          { status: 409 }
        );
      }

      const { data: targetAuth, error: authFetchErr } = await supabase.auth.admin.getUserById(reqRow.provisioned_user_id);
      if (authFetchErr || !targetAuth?.user) {
        return noStoreJson(
          { success: false, code: 'USER_NOT_FOUND_IN_AUTH', error: 'Provisioned authentication account no longer exists.' },
          { status: 404 }
        );
      }

      const freshTempPassword = generateSecureTempPassword();
      const { error: updPassErr } = await supabase.auth.admin.updateUserById(reqRow.provisioned_user_id, {
        password: freshTempPassword,
        user_metadata: {
          ...(targetAuth.user.user_metadata || {}),
          must_change_password: true,
        },
      });

      if (updPassErr) {
        return noStoreJson({ success: false, error: 'Could not regenerate onboarding credentials.' }, { status: 502 });
      }

      await revokeAllUserSessions(reqRow.provisioned_user_id, 'onboarding_credentials_resent');

      const loginUrl = getAppBaseUrl(request);
      const mailRes = await sendAccountActivationInviteEmail({
        fullName,
        workEmail,
        loginUrl,
        temporaryPassword: freshTempPassword,
        assignedRoleLabel: 'Tester',
        plantName: DEFAULT_PLANT_NAME,
        adminNotes: reqRow.admin_notes || adminNotes,
      });

      await supabase
        .from('account_requests')
        .update({
          provisioning_status: mailRes.success ? 'invitation_sent' : 'delivery_failed',
          updated_at: new Date().toISOString(),
        })
        .eq('id', id);

      if (!mailRes.success) {
        return noStoreJson(
          { success: false, emailSent: false, error: mailRes.error || 'Credential email delivery failed.' },
          { status: 502 }
        );
      }

      await insertAuditLog({
        supabase,
        recordId: id,
        sampleId: workEmail,
        action: 'ACCOUNT_INVITE_RETRIED',
        actorRole: auth.role,
        changedById: auth.session.sub,
        changedByName: auth.session.fullName,
        changedByEmail: auth.session.email,
        reason: `Re-sent onboarding credentials to ${workEmail}`,
      });

      return noStoreJson({ success: true, emailSent: true, provisioningStatus: 'invitation_sent' });
    }

    // 3. APPROVE & PROVISION
    if (reqRow.status !== 'pending') {
      return noStoreJson(
        { success: false, code: 'INVALID_STATUS', error: `Request is already ${reqRow.status}.` },
        { status: 409 }
      );
    }

    // Claim row atomically to prevent concurrent duplicate approvals
    const { data: claimed, error: claimErr } = await supabase
      .from('account_requests')
      .update({ provisioning_status: 'provisioning', updated_at: nowIso })
      .eq('id', id)
      .eq('status', 'pending')
      .in('provisioning_status', ['none', 'delivery_failed'])
      .select('id')
      .maybeSingle();

    if (claimErr || !claimed) {
      return noStoreJson(
        { success: false, code: 'CONCURRENT_APPROVAL', error: 'Request is already being processed or approved.' },
        { status: 409 }
      );
    }

    // Check if Supabase Auth user already exists — do NOT overwrite or reactivate
    const existingAuthUser = await findAuthUserByEmail(supabase, workEmail);
    if (existingAuthUser) {
      await supabase
        .from('account_requests')
        .update({ provisioning_status: 'existing_user', updated_at: new Date().toISOString() })
        .eq('id', id);

      return noStoreJson(
        {
          success: false,
          code: 'EXISTING_AUTH_USER',
          error: `An account with ${workEmail} already exists in Supabase Auth. Manage or reactivate it directly in User Management instead of creating a duplicate.`,
        },
        { status: 409 }
      );
    }

    const tempPassword = generateSecureTempPassword();
    const loginUrl = getAppBaseUrl(request);

    // Remove any orphaned role assignment rows for this email whose auth identity was deleted
    const { data: staleEmailRows } = await supabase
      .from('user_role_assignments')
      .select('user_id')
      .ilike('email', workEmail);
    if (staleEmailRows?.length) {
      for (const stale of staleEmailRows) {
        const { data: checkAuth } = await supabase.auth.admin.getUserById(stale.user_id);
        if (!checkAuth?.user) {
          await supabase.from('user_role_assignments').delete().eq('user_id', stale.user_id);
        }
      }
    }

    const { data: createdUser, error: createErr } = await supabase.auth.admin.createUser({
      email: workEmail,
      password: tempPassword,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
        company_name: DEFAULT_COMPANY_NAME,
        plant_name: DEFAULT_PLANT_NAME,
        designation: reqRow.designation || 'Laboratory Tester',
        must_change_password: true,
      },
    });

    const provisionedUserId = createdUser?.user?.id;

    if (createErr || !provisionedUserId) {
      await supabase
        .from('account_requests')
        .update({ provisioning_status: 'none', updated_at: new Date().toISOString() })
        .eq('id', id);

      return noStoreJson(
        { success: false, error: createErr?.message || 'Failed to provision user account in Supabase Auth.' },
        { status: 502 }
      );
    }

    // Ensure default 'tester' role assignment (idempotent with auth.users trigger)
    await supabase.from('user_role_assignments').upsert(
      [
        {
          user_id: provisionedUserId,
          email: workEmail,
          full_name: fullName,
          role: 'tester',
          is_active: true,
          assigned_by: auth.session.sub,
          assigned_reason: `Approved Account Request (${id})`,
        },
      ],
      { onConflict: 'user_id' }
    );

    // Pre-claim notification key so Supabase UPDATE webhook doesn't send duplicate email
    await supabase.from('account_request_notifications_log').upsert(
      [
        {
          account_request_id: id,
          event_key: `UPDATE:${id}:approved`,
          event_type: 'UPDATE_APPROVED',
          recipient_email: workEmail,
          status: 'processing',
        },
      ],
      { onConflict: 'event_key' }
    );

    const mailRes = await sendAccountActivationInviteEmail({
      fullName,
      workEmail,
      loginUrl,
      temporaryPassword: tempPassword,
      assignedRoleLabel: 'Tester',
      plantName: DEFAULT_PLANT_NAME,
      adminNotes,
    });

    await supabase
      .from('account_request_notifications_log')
      .update({
        status: mailRes.success ? 'sent' : 'failed',
        error_message: mailRes.error || null,
        updated_at: new Date().toISOString(),
      })
      .eq('event_key', `UPDATE:${id}:approved`);

    const finalProvStatus = mailRes.success ? 'invitation_sent' : 'delivery_failed';

    const { data: finalizedReq } = await supabase
      .from('account_requests')
      .update({
        status: 'approved',
        reviewed_by: auth.session.sub,
        reviewed_by_name: auth.session.fullName,
        reviewed_at: nowIso,
        admin_notes: adminNotes,
        provisioned_user_id: provisionedUserId,
        provisioning_status: finalProvStatus,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select('*')
      .single();

    await insertAuditLog({
      supabase,
      recordId: id,
      sampleId: workEmail,
      action: 'ACCOUNT_APPROVED',
      actorRole: auth.role,
      changedById: auth.session.sub,
      changedByName: auth.session.fullName,
      changedByEmail: auth.session.email,
      oldValues: { status: 'pending' },
      newValues: { status: 'approved', provisioned_user_id: provisionedUserId, role: 'tester', provisioning_status: finalProvStatus },
      reason: adminNotes || `Approved and provisioned Tester account for ${workEmail}`,
    });

    return noStoreJson({
      success: true,
      request: finalizedReq,
      provisionedUserId,
      emailSent: mailRes.success,
      emailError: mailRes.error || null,
      provisioningStatus: finalProvStatus,
    });
  } catch {
    return noStoreJson({ success: false, error: 'Internal server error processing account request.' }, { status: 500 });
  }
}

