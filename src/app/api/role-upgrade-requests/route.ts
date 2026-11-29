import { NextResponse } from 'next/server';
import { requireActiveUserSession } from '@/lib/auth/session';
import { getAdminSupabaseClient, LAB_ROLE_LABELS } from '@/lib/auth/roleStore';
import { insertAuditLog } from '@/lib/laboratory/auditHelper';
import { sendRoleUpgradeSubmittedAdminEmail } from '@/lib/mail/mailer';
import { LabRole } from '@/types';

function getNextUpgradeRole(currentRole: LabRole): LabRole | null {
  if (currentRole === 'tester') return 'technical_manager';
  if (currentRole === 'technical_manager') return 'qa_manager';
  return null;
}

function noStore(data: any, status: number = 200) {
  return NextResponse.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0' },
  });
}

// GET /api/role-upgrade-requests -> Current user's own role upgrade request history & eligibility
export async function GET(request: Request) {
  try {
    const auth = await requireActiveUserSession(request);
    if (!auth.ok) return auth.response;

    const supabase = getAdminSupabaseClient();
    if (!supabase) {
      return noStore({ success: false, error: 'Database service not configured.' }, 500);
    }

    const { data, error } = await supabase
      .from('role_upgrade_requests')
      .select('id, existing_role, requested_role, reason, status, reviewed_by_name, review_note, reviewed_at, created_at, updated_at')
      .eq('user_id', auth.session.sub)
      .order('created_at', { ascending: false })
      .limit(10);

    if (error) {
      return noStore({ success: false, error: 'Failed to load role upgrade requests.' }, 500);
    }

    const requests = data || [];
    const pendingRequest = requests.find((r) => r.status === 'pending') || null;
    const latestRequest = requests[0] || null;
    const eligibleNextRole = getNextUpgradeRole(auth.role);

    return noStore({
      success: true,
      currentRole: auth.role,
      eligibleNextRole,
      hasPending: Boolean(pendingRequest),
      pendingRequest,
      latestRequest,
      requests,
    });
  } catch {
    return noStore({ success: false, error: 'Internal server error.' }, 500);
  }
}

// POST /api/role-upgrade-requests -> Submit a new role upgrade request (Tester -> TM, TM -> QA Manager)
export async function POST(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['tester', 'technical_manager']);
    if (!auth.ok) return auth.response;

    const eligibleNextRole = getNextUpgradeRole(auth.role);
    if (!eligibleNextRole) {
      return noStore(
        { success: false, code: 'NOT_ELIGIBLE', error: 'Your current role is not eligible for an upgrade request.' },
        403
      );
    }

    const body = await request.json().catch(() => null);
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    const clientRequestedRole = typeof body?.requestedRole === 'string' ? body.requestedRole.trim().toLowerCase() : '';

    if (clientRequestedRole && clientRequestedRole !== eligibleNextRole) {
      return noStore(
        {
          success: false,
          code: 'INVALID_ROLE_TRANSITION',
          error: `Your current role (${LAB_ROLE_LABELS[auth.role]}) can only request promotion to ${LAB_ROLE_LABELS[eligibleNextRole]}.`,
        },
        400
      );
    }

    if (reason.length < 10 || reason.length > 1000) {
      return noStore(
        {
          success: false,
          code: 'INVALID_REASON',
          error: 'Please provide a clear reason for your role upgrade (10–1,000 characters).',
        },
        400
      );
    }

    const supabase = getAdminSupabaseClient();
    if (!supabase) {
      return noStore({ success: false, error: 'Database service not configured.' }, 500);
    }

    // Prevent duplicate pending requests
    const { data: existingPending } = await supabase
      .from('role_upgrade_requests')
      .select('id')
      .eq('user_id', auth.session.sub)
      .eq('status', 'pending')
      .maybeSingle();

    if (existingPending) {
      return noStore(
        {
          success: false,
          code: 'DUPLICATE_PENDING_UPGRADE',
          error: 'You already have a pending role upgrade request awaiting QA Manager review.',
        },
        409
      );
    }

    const { data: inserted, error: insertErr } = await supabase
      .from('role_upgrade_requests')
      .insert([
        {
          user_id: auth.session.sub,
          email: auth.session.email,
          full_name: auth.session.fullName || auth.session.email.split('@')[0],
          existing_role: auth.role,
          requested_role: eligibleNextRole,
          reason,
          status: 'pending',
        },
      ])
      .select('id, existing_role, requested_role, reason, status, created_at')
      .single();

    if (insertErr || !inserted) {
      if (insertErr?.code === '23505') {
        return noStore(
          {
            success: false,
            code: 'DUPLICATE_PENDING_UPGRADE',
            error: 'You already have a pending role upgrade request awaiting QA Manager review.',
          },
          409
        );
      }
      return noStore({ success: false, error: 'Failed to submit role upgrade request.' }, 500);
    }

    await insertAuditLog({
      supabase,
      recordId: inserted.id,
      sampleId: auth.session.email,
      action: 'ROLE_UPGRADE_REQUESTED',
      actorRole: auth.role,
      changedById: auth.session.sub,
      changedByName: auth.session.fullName || auth.session.email,
      changedByEmail: auth.session.email,
      oldValues: { role: auth.role },
      newValues: { requested_role: eligibleNextRole, status: 'pending' },
      reason,
    });

    const mailRes = await sendRoleUpgradeSubmittedAdminEmail({
      requestId: inserted.id,
      fullName: auth.session.fullName || auth.session.email,
      email: auth.session.email,
      existingRoleLabel: LAB_ROLE_LABELS[auth.role],
      requestedRoleLabel: LAB_ROLE_LABELS[eligibleNextRole],
      reason,
    });

    return noStore({
      success: true,
      request: inserted,
      emailSent: mailRes.success,
    });
  } catch {
    return noStore({ success: false, error: 'Internal server error.' }, 500);
  }
}
