import { NextResponse } from 'next/server';
import { getAdminSupabaseClient } from '@/lib/auth/roleStore';
import {
  attachSessionCookie,
  createSignedSessionToken,
  registerUserSession,
  requireActiveUserSession,
  revokeAllUserSessions,
  sessionToUserProfile,
} from '@/lib/auth/session';
import { insertAuditLog } from '@/lib/laboratory/auditHelper';

// POST /api/auth/password-updated -> Authenticated first-login / temporary password replacement
export async function POST(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, undefined, { allowPendingPasswordChange: true });
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => null);
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
    const confirmPassword = typeof body?.confirmPassword === 'string' ? body.confirmPassword : '';

    if (newPassword.length < 8 || newPassword.length > 128) {
      return NextResponse.json(
        { success: false, error: 'Password must be between 8 and 128 characters.' },
        { status: 400 }
      );
    }

    if (newPassword !== confirmPassword) {
      return NextResponse.json(
        { success: false, error: 'Passwords do not match.' },
        { status: 400 }
      );
    }

    const admin = getAdminSupabaseClient();
    if (!admin) {
      return NextResponse.json({ success: false, error: 'Authentication admin service unavailable.' }, { status: 503 });
    }

    const { data: authLookup, error: lookupErr } = await admin.auth.admin.getUserById(auth.session.sub);
    if (lookupErr || !authLookup?.user) {
      return NextResponse.json({ success: false, error: 'Authentication account not found.' }, { status: 404 });
    }

    const { error: updErr } = await admin.auth.admin.updateUserById(auth.session.sub, {
      password: newPassword,
      user_metadata: {
        ...(authLookup.user.user_metadata || {}),
        must_change_password: false,
      },
    });

    if (updErr) {
      return NextResponse.json(
        { success: false, error: updErr.message || 'Failed to update password.' },
        { status: 400 }
      );
    }

    await revokeAllUserSessions(auth.session.sub, 'initial_password_updated');

    const nowMs = Date.now();
    const { token, payload } = createSignedSessionToken(
      {
        sub: auth.session.sub,
        email: auth.session.email,
        fullName: auth.session.fullName,
        role: auth.role,
        mustChangePassword: false,
        companyName: auth.session.companyName,
        plantName: auth.session.plantName,
        designation: auth.session.designation,
        createdAt: auth.session.createdAt,
        authMode: auth.session.authMode,
        loginAt: nowMs,
      },
      nowMs
    );

    await registerUserSession(payload.sid, auth.session.sub, payload.expiresAt);

    await insertAuditLog({
      supabase: admin,
      recordId: auth.session.sub,
      sampleId: auth.session.email || auth.session.sub,
      action: 'PASSWORD_UPDATED',
      actorRole: auth.role,
      changedById: auth.session.sub,
      changedByName: auth.session.fullName || auth.session.email || 'User',
      changedByEmail: auth.session.email || '',
      newValues: { passwordUpdated: true, mustChangePassword: false, sessionsRevoked: true },
      reason: 'User replaced temporary onboarding/reset password on sign-in',
    });

    const response = NextResponse.json({
      success: true,
      user: { ...sessionToUserProfile(payload), role: auth.role, mustChangePassword: false },
    });
    attachSessionCookie(response, token, payload.expiresAt, request, nowMs);
    return response;
  } catch {
    return NextResponse.json({ success: false, error: 'Failed to update password.' }, { status: 500 });
  }
}

