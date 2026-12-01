import { noStoreJson, requireQaManagerAdmin } from '@/lib/auth/adminGuard';
import { getAdminSupabaseClient } from '@/lib/auth/roleStore';
import { consumeDeletionAuthorizationToken } from '@/lib/auth/permanentDeleteAuth';

export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// POST /api/approvals/[id]/permanent-delete
// Level 3 final execution endpoint: validates single-use authorization token,
// revalidates QA Manager session and record state, and executes atomic DB deletion.
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireQaManagerAdmin(request);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!id || !UUID_REGEX.test(id)) {
      return noStoreJson(
        { success: false, code: 'INVALID_RECORD_ID', error: 'Invalid laboratory record ID.' },
        { status: 400 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    const authorizationToken =
      typeof body?.authorizationToken === 'string' ? body.authorizationToken.trim() : '';

    if (reason.length < 3 || reason.length > 500) {
      return noStoreJson(
        {
          success: false,
          code: 'REASON_REQUIRED',
          error: 'Please enter a valid reason for permanent deletion (3-500 characters).',
        },
        { status: 400 }
      );
    }

    if (!authorizationToken) {
      return noStoreJson(
        {
          success: false,
          code: 'REAUTH_AUTHORIZATION_EXPIRED',
          error: 'Your deletion authorization has expired. Please verify your password again.',
        },
        { status: 403 }
      );
    }

    const supabase = getAdminSupabaseClient();
    if (!supabase) {
      return noStoreJson(
        {
          success: false,
          error: 'Unable to complete permanent deletion. Please contact your system administrator.',
        },
        { status: 500 }
      );
    }

    // Revalidate target record state & revision before consuming authorization
    const { data: rec, error: recErr } = await supabase
      .from('laboratory_records')
      .select('id, revision_number, is_deleted')
      .eq('id', id)
      .maybeSingle();

    if (recErr) {
      console.error('Permanent delete precheck query error:', recErr);
      return noStoreJson(
        {
          success: false,
          error: 'Unable to complete permanent deletion. Please contact your system administrator.',
        },
        { status: 500 }
      );
    }

    if (!rec || rec.is_deleted === true) {
      return noStoreJson(
        {
          success: false,
          code: 'RECORD_NOT_FOUND',
          error: 'Laboratory record does not exist or has already been removed.',
        },
        { status: 404 }
      );
    }

    // Consume short-lived single-use authorization token bound to QA Manager, session, record, revision, and reason
    const tokenCheck = consumeDeletionAuthorizationToken({
      token: authorizationToken,
      sub: auth.session.sub,
      sid: auth.session.sid,
      recordId: rec.id,
      revisionNumber: Number(rec.revision_number ?? 1),
      reason,
    });

    if (!tokenCheck.valid) {
      return noStoreJson(
        {
          success: false,
          code: 'REAUTH_AUTHORIZATION_EXPIRED',
          error: 'Your deletion authorization has expired. Please verify your password again.',
        },
        { status: 403 }
      );
    }

    // Execute atomic permanent deletion RPC
    const { data: rpcResult, error: rpcError } = await supabase.rpc('ct_permanently_delete_lab_record', {
      p_record_id: id,
      p_actor_id: auth.session.sub,
      p_actor_name: auth.session.fullName || 'QA Manager',
      p_actor_email: auth.session.email || null,
      p_reason: reason,
    });

    if (rpcError) {
      const msg = rpcError.message || '';
      console.error('Permanent delete RPC error:', rpcError);

      if (msg.includes('FORBIDDEN_ROLE')) {
        return noStoreJson(
          {
            success: false,
            code: 'FORBIDDEN_ROLE',
            error: 'Only an active QA Manager can permanently delete laboratory records.',
          },
          { status: 403 }
        );
      }

      if (msg.includes('RECORD_NOT_FOUND')) {
        return noStoreJson(
          {
            success: false,
            code: 'RECORD_NOT_FOUND',
            error: 'Laboratory record does not exist or has already been removed.',
          },
          { status: 404 }
        );
      }

      if (msg.includes('RETENTION_LOCKED') || msg.includes('LEGAL_HOLD')) {
        return noStoreJson(
          {
            success: false,
            code: 'RETENTION_POLICY_BLOCKED',
            error:
              'This finalized record is protected under an active retention or legal hold policy and cannot be permanently deleted.',
          },
          { status: 409 }
        );
      }

      // Never expose raw PostgreSQL column names or SQL statements to the UI
      return noStoreJson(
        {
          success: false,
          code: 'DB_OPERATION_FAILED',
          error: 'Unable to complete permanent deletion. Please contact your system administrator.',
        },
        { status: 500 }
      );
    }

    return noStoreJson({
      success: true,
      deleted: rpcResult,
    });
  } catch (err) {
    console.error('POST /api/approvals/[id]/permanent-delete error:', err);
    return noStoreJson(
      {
        success: false,
        code: 'DB_OPERATION_FAILED',
        error: 'Unable to complete permanent deletion. Please contact your system administrator.',
      },
      { status: 500 }
    );
  }
}
