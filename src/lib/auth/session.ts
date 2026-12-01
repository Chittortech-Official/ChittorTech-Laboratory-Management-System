import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { LabRole, UserProfile } from '@/types';
import { getAdminSupabaseClient, normalizeLabRole, resolveUserRoleAndStatus } from '@/lib/auth/roleStore';

export const SESSION_COOKIE_NAME = 'ct_qa_session';
export const SESSION_DURATION_MS = 24 * 60 * 60 * 1000; // Strictly 24 hours (86,400,000 ms)
export const SESSION_DURATION_SECONDS = 24 * 60 * 60;

export interface ServerSessionPayload {
  sub: string;
  email: string;
  fullName: string;
  role: UserProfile['role'] | string;
  mustChangePassword?: boolean;
  companyName?: string;
  plantName?: string;
  designation?: string;
  createdAt?: string;
  authMode: 'supabase' | 'local';
  loginAt: number;
  expiresAt: number;
  sid: string;
}

export type SessionVerificationResult =
  | {
      valid: true;
      expired: false;
      session: ServerSessionPayload;
      remainingMs: number;
    }
  | {
      valid: false;
      expired: boolean;
      reason: string;
      session?: ServerSessionPayload;
    };

function getSessionSecret(): Buffer {
  const configured = process.env.SESSION_SECRET?.trim();
  if (process.env.NODE_ENV === 'production' && (!configured || configured.length < 32)) {
    throw new Error('SESSION_SECRET (>= 32 chars) must be configured in production.');
  }
  const baseSecret =
    configured ||
    (process.env.NODE_ENV !== 'production' ? 'chittortech-local-dev-only-secret' : '');

  if (!baseSecret) {
    throw new Error('SESSION_SECRET must be configured.');
  }

  return crypto
    .createHash('sha256')
    .update(`ct-qa-session-v1:${baseSecret}`)
    .digest();
}

export function isSessionExpired(expiresAt: number, nowMs: number = Date.now()): boolean {
  if (!Number.isFinite(expiresAt) || expiresAt <= 0) return true;
  return nowMs >= expiresAt;
}

export function createSignedSessionToken(
  input: Omit<ServerSessionPayload, 'loginAt' | 'expiresAt' | 'sid'> & { loginAt?: number },
  nowMs: number = Date.now()
): { token: string; payload: ServerSessionPayload } {
  const loginAt =
    typeof input.loginAt === 'number' && Number.isFinite(input.loginAt) && input.loginAt > 0
      ? Math.min(input.loginAt, nowMs)
      : nowMs;
  const expiresAt = loginAt + SESSION_DURATION_MS;

  const payload: ServerSessionPayload = {
    sub: input.sub,
    email: input.email,
    fullName: input.fullName,
    role: input.role || 'tester',
    mustChangePassword: Boolean(input.mustChangePassword),
    companyName: input.companyName,
    plantName: input.plantName,
    designation: input.designation,
    createdAt: input.createdAt,
    authMode: input.authMode,
    loginAt,
    expiresAt,
    sid: crypto.randomBytes(16).toString('hex'),
  };

  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signatureB64 = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');

  return {
    token: `${payloadB64}.${signatureB64}`,
    payload,
  };
}

export function verifySignedSessionToken(
  token: string | undefined | null,
  nowMs: number = Date.now()
): SessionVerificationResult {
  if (!token || typeof token !== 'string') {
    return { valid: false, expired: false, reason: 'Missing session token' };
  }

  const parts = token.split('.');
  if (parts.length !== 2) {
    return { valid: false, expired: false, reason: 'Malformed session token' };
  }

  const [payloadB64, incomingSigB64] = parts;
  if (!payloadB64 || !incomingSigB64) {
    return { valid: false, expired: false, reason: 'Malformed session token' };
  }

  const expectedSigB64 = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payloadB64)
    .digest('base64url');

  const incomingBuf = Buffer.from(incomingSigB64, 'utf8');
  const expectedBuf = Buffer.from(expectedSigB64, 'utf8');
  if (incomingBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(incomingBuf, expectedBuf)) {
    return { valid: false, expired: false, reason: 'Invalid session signature' };
  }

  try {
    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as ServerSessionPayload;
    if (
      !decoded ||
      typeof decoded.sub !== 'string' ||
      !decoded.sub ||
      typeof decoded.loginAt !== 'number' ||
      typeof decoded.expiresAt !== 'number'
    ) {
      return { valid: false, expired: false, reason: 'Invalid session payload' };
    }

    // Strict non-sliding invariant: expiresAt must never exceed loginAt + 24 hours
    const strictExpiry = Math.min(decoded.expiresAt, decoded.loginAt + SESSION_DURATION_MS);
    if (isSessionExpired(strictExpiry, nowMs)) {
      return {
        valid: false,
        expired: true,
        reason: 'Fixed 24-hour login session has expired',
        session: { ...decoded, expiresAt: strictExpiry },
      };
    }

    return {
      valid: true,
      expired: false,
      session: { ...decoded, expiresAt: strictExpiry },
      remainingMs: strictExpiry - nowMs,
    };
  } catch {
    return { valid: false, expired: false, reason: 'Unreadable session payload' };
  }
}

export function extractCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      const rawVal = pair.slice(idx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

export function shouldUseSecureCookie(request: Request): boolean {
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (forwardedProto === 'https') return true;
  if (forwardedProto === 'http') return false;
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return process.env.NODE_ENV === 'production';
  }
}

export function attachSessionCookie(
  response: NextResponse,
  token: string,
  expiresAt: number,
  request: Request,
  nowMs: number = Date.now()
): void {
  const remainingSeconds = Math.max(1, Math.floor((expiresAt - nowMs) / 1000));
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: shouldUseSecureCookie(request),
    maxAge: remainingSeconds,
    expires: new Date(expiresAt),
  });
}

export function clearSessionCookie(response: NextResponse, request: Request): void {
  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    secure: shouldUseSecureCookie(request),
    maxAge: 0,
    expires: new Date(0),
  });
}

export function sessionToUserProfile(session: ServerSessionPayload): UserProfile {
  return {
    id: session.sub,
    email: session.email,
    fullName: session.fullName,
    role: normalizeLabRole(session.role),
    isActive: true,
    mustChangePassword: Boolean(session.mustChangePassword),
    companyName: session.companyName,
    plantName: session.plantName,
    designation: session.designation,
    createdAt: session.createdAt,
  };
}

export type AuthCheckResult =
  | { ok: true; session: ServerSessionPayload; remainingMs: number }
  | { ok: false; response: NextResponse };

export type ActiveUserCheckResult =
  | {
      ok: true;
      session: ServerSessionPayload;
      role: LabRole;
      isActive: boolean;
      remainingMs: number;
    }
  | { ok: false; response: NextResponse };

function isMissingSessionTableError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const missing = err.code === '42P01' || err.code === 'PGRST205' || Boolean(err.message?.includes('schema cache'));
  if (missing && process.env.NODE_ENV === 'production') {
    throw new Error('Required session revocation tables (ct_user_sessions / ct_user_session_cutoffs) are unavailable in production.');
  }
  return missing;
}

export async function registerUserSession(sid: string, userId: string, expiresAtMs: number): Promise<void> {
  const admin = getAdminSupabaseClient();
  if (!admin || !sid || !userId) return;
  try {
    await admin.from('ct_user_sessions').upsert(
      {
        sid,
        user_id: userId,
        expires_at: new Date(expiresAtMs).toISOString(),
        revoked_at: null,
        revoked_reason: null,
      },
      { onConflict: 'sid' }
    );
  } catch {
    // Non-fatal if migration hasn't been applied yet
  }
}

export async function revokeSessionBySid(sid: string, reason: string = 'logout'): Promise<void> {
  const admin = getAdminSupabaseClient();
  if (!admin || !sid) return;
  try {
    await admin
      .from('ct_user_sessions')
      .update({ revoked_at: new Date().toISOString(), revoked_reason: reason })
      .eq('sid', sid);
  } catch {
    // Non-fatal if migration hasn't been applied yet
  }
}

export async function revokeAllUserSessions(userId: string, reason: string = 'admin_revocation'): Promise<void> {
  const admin = getAdminSupabaseClient();
  if (!admin || !userId) return;
  const nowIso = new Date().toISOString();
  try {
    await admin.from('ct_user_session_cutoffs').upsert(
      { user_id: userId, revoked_before: nowIso, reason, updated_at: nowIso },
      { onConflict: 'user_id' }
    );
    await admin
      .from('ct_user_sessions')
      .update({ revoked_at: nowIso, revoked_reason: reason })
      .eq('user_id', userId)
      .is('revoked_at', null);
  } catch {
    // Non-fatal if migration hasn't been applied yet
  }
}

export async function isSessionRevoked(sid: string, userId: string, loginAtMs: number): Promise<boolean> {
  const admin = getAdminSupabaseClient();
  if (!admin || !sid || !userId) return false;

  const [{ data: sessRow, error: sessErr }, { data: cutoffRow, error: cutoffErr }] = await Promise.all([
    admin.from('ct_user_sessions').select('sid, revoked_at').eq('sid', sid).maybeSingle(),
    admin.from('ct_user_session_cutoffs').select('revoked_before').eq('user_id', userId).maybeSingle(),
  ]);

  if (isMissingSessionTableError(sessErr) || isMissingSessionTableError(cutoffErr)) {
    return false;
  }

  // Authoritative per-session record: if registered in ct_user_sessions, its revoked_at column is definitive
  if (sessRow) {
    return Boolean(sessRow.revoked_at);
  }

  // Fallback for unregistered/stateless tokens: reject if issued before user-wide revocation cutoff
  if (cutoffRow?.revoked_before) {
    const cutoffMs = new Date(cutoffRow.revoked_before).getTime();
    if (Number.isFinite(cutoffMs) && loginAtMs < cutoffMs) {
      return true;
    }
  }

  return false;
}

export async function requireActiveUserSession(
  request: Request,
  allowedRoles?: LabRole[],
  options?: { allowPendingPasswordChange?: boolean }
): Promise<ActiveUserCheckResult> {
  const auth = requireAuthenticatedSession(request);
  if (!auth.ok) return auth;

  const { session, remainingMs } = auth;

  if (await isSessionRevoked(session.sid, session.sub, session.loginAt)) {
    const response = NextResponse.json(
      {
        success: false,
        code: 'SESSION_REVOKED',
        error: 'Your session has been revoked. Please sign in again.',
      },
      { status: 401 }
    );
    clearSessionCookie(response, request);
    return { ok: false, response };
  }

  const resolved = await resolveUserRoleAndStatus({
    userId: session.sub,
    email: session.email,
    fullName: session.fullName,
  });

  if (!resolved.existsInAuth) {
    const response = NextResponse.json(
      {
        success: false,
        code: 'ACCOUNT_DELETED',
        error: 'Your authentication account no longer exists. Please contact the QA Manager.',
      },
      { status: 401 }
    );
    clearSessionCookie(response, request);
    return { ok: false, response };
  }

  if (!resolved.isActive) {
    const response = NextResponse.json(
      {
        success: false,
        code: 'ACCOUNT_DEACTIVATED',
        error: 'Your account has been deactivated. Contact the QA Manager.',
      },
      { status: 403 }
    );
    clearSessionCookie(response, request);
    return { ok: false, response };
  }

  if (resolved.mustChangePassword && !options?.allowPendingPasswordChange) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          code: 'PASSWORD_CHANGE_REQUIRED',
          error: 'You must replace your temporary password before accessing laboratory features.',
        },
        { status: 403 }
      ),
    };
  }

  if (allowedRoles !== undefined && !allowedRoles.includes(resolved.role)) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          success: false,
          code: 'FORBIDDEN_ROLE',
          error: `Access denied for role "${resolved.role}".`,
        },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true,
    session: {
      ...session,
      role: resolved.role,
      fullName: resolved.fullName !== undefined ? resolved.fullName : session.fullName,
    },
    role: resolved.role,
    isActive: true,
    remainingMs,
  };
}

export function requireAuthenticatedSession(
  request: Request,
  nowMs: number = Date.now()
): AuthCheckResult {
  const cookieToken = extractCookieValue(request.headers.get('cookie'), SESSION_COOKIE_NAME);
  const verification = verifySignedSessionToken(cookieToken, nowMs);

  if (!verification.valid) {
    const response = NextResponse.json(
      {
        success: false,
        code: verification.expired ? 'SESSION_EXPIRED' : 'UNAUTHORIZED',
        error: verification.expired
          ? 'Your 24-hour login session has expired. Please sign in again.'
          : 'Authentication required. Please sign in.',
      },
      { status: 401 }
    );
    if (cookieToken) {
      clearSessionCookie(response, request);
    }
    return { ok: false, response };
  }

  return {
    ok: true,
    session: verification.session,
    remainingMs: verification.remainingMs,
  };
}
