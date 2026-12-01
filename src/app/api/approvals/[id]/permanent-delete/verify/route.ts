import { createClient } from '@supabase/supabase-js';
import { noStoreJson, requireQaManagerAdmin } from '@/lib/auth/adminGuard';
import { getAdminSupabaseClient } from '@/lib/auth/roleStore';
import {
  checkReauthLockout,
  clearReauthFailures,
  issueDeletionAuthorizationToken,
  recordReauthFailure,
} from '@/lib/auth/permanentDeleteAuth';

export const dynamic = 'force-dynamic';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// POST /api/approvals/[id]/permanent-delete/verify
// Level 2 verification: validates QA Manager password, rate-limits failed attempts,
// and returns a short-lived, single-use deletion authorization token without deleting the record.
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

    const lockout = checkReauthLockout(auth.session.sub, auth.session.sid);
    if (lockout.locked) {
      return noStoreJson(
        {
          success: false,
          code: 'REAUTH_RATE_LIMITED',
          error: 'Too many incorrect verification attempts. Please try again after 5 minutes.',
          remainingSeconds: lockout.remainingSeconds,
        },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    const confirmText = typeof body?.confirmText === 'string' ? body.confirmText.trim() : '';
    const acknowledged = body?.acknowledged === true;
    const password = typeof body?.password === 'string' ? body.password : '';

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

    if (confirmText !== 'DELETE') {
      return noStoreJson(
        {
          success: false,
          code: 'CONFIRMATION_TEXT_MISMATCH',
          error: 'You must type DELETE exactly to continue.',
        },
        { status: 400 }
      );
    }

    if (!acknowledged) {
      return noStoreJson(
        {
          success: false,
          code: 'ACKNOWLEDGMENT_REQUIRED',
          error: 'You must acknowledge that permanent deletion cannot be undone through the application.',
        },
        { status: 400 }
      );
    }

    if (!password) {
      return noStoreJson(
        {
          success: false,
          code: 'PASSWORD_REQUIRED',
          error: 'Please enter your current QA Manager password.',
        },
        { status: 400 }
      );
    }

    const supabase = getAdminSupabaseClient();
    if (!supabase) {
      return noStoreJson(
        { success: false, error: 'Unable to complete verification. Please contact your system administrator.' },
        { status: 500 }
      );
    }

    const { data: rec, error: recErr } = await supabase
      .from('laboratory_records')
      .select('id, revision_number, is_deleted')
      .eq('id', id)
      .maybeSingle();

    if (recErr || !rec || rec.is_deleted === true) {
      return noStoreJson(
        { success: false, code: 'RECORD_NOT_FOUND', error: 'Laboratory record does not exist or has already been removed.' },
        { status: 404 }
      );
    }

    const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
    const anonKey = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();
    if (!url || !anonKey) {
      return noStoreJson(
        { success: false, error: 'Authentication service is not configured for password verification.' },
        { status: 503 }
      );
    }

    // Isolated server-side verification client (never touches browser session or cookies)
    const verifyClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: verifyData, error: verifyError } = await verifyClient.auth.signInWithPassword({
      email: auth.session.email,
      password,
    });

    if (verifyError || !verifyData?.user || verifyData.user.id !== auth.session.sub) {
      const failure = recordReauthFailure(auth.session.sub, auth.session.sid);
      if (failure.locked) {
        return noStoreJson(
          {
            success: false,
            code: 'REAUTH_RATE_LIMITED',
            error: 'Too many incorrect verification attempts. Please try again after 5 minutes.',
            remainingSeconds: failure.remainingSeconds,
            remainingAttempts: 0,
          },
          { status: 429 }
        );
      }

      return noStoreJson(
        {
          success: false,
          code: 'INVALID_REAUTH_PASSWORD',
          error: 'Incorrect password. Please enter your current QA Manager password and try again.',
          remainingAttempts: failure.remainingAttempts,
        },
        { status: 401 }
      );
    }

    clearReauthFailures(auth.session.sub, auth.session.sid);

    const { token, expiresAt } = issueDeletionAuthorizationToken({
      sub: auth.session.sub,
      sid: auth.session.sid,
      recordId: rec.id,
      revisionNumber: Number(rec.revision_number ?? 1),
      reason,
    });

    return noStoreJson({
      success: true,
      authorizationToken: token,
      expiresAt,
    });
  } catch (err) {
    console.error('POST /api/approvals/[id]/permanent-delete/verify error:', err);
    return noStoreJson(
      { success: false, error: 'Unable to complete verification. Please contact your system administrator.' },
      { status: 500 }
    );
  }
}

