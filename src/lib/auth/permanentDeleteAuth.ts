import crypto from 'crypto';

const REAUTH_MAX_ATTEMPTS = 3;
const REAUTH_LOCKOUT_MS = 5 * 60 * 1000; // 5 minutes
const DELETE_AUTH_TTL_MS = 5 * 60 * 1000; // 5 minutes

interface ReauthAttemptRecord {
  failures: number;
  lockedUntil: number | null;
}

interface PendingDeleteAuthClaims {
  jti: string;
  sub: string;
  sid: string;
  recordId: string;
  revisionNumber: number;
  reasonHash: string;
  exp: number;
}

const globalForPermDelete = globalThis as typeof globalThis & {
  __ctReauthAttempts?: Map<string, ReauthAttemptRecord>;
  __ctIssuedDeleteAuthJtis?: Map<string, number>;
};

const reauthAttempts =
  globalForPermDelete.__ctReauthAttempts ||
  (globalForPermDelete.__ctReauthAttempts = new Map<string, ReauthAttemptRecord>());

const issuedDeleteAuthJtis =
  globalForPermDelete.__ctIssuedDeleteAuthJtis ||
  (globalForPermDelete.__ctIssuedDeleteAuthJtis = new Map<string, number>());

function getSigningSecret(): string {
  return (
    process.env.SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    'chittortech-local-reauth-secret'
  ).trim();
}

export function hashDeletionReason(reason: string): string {
  return crypto.createHash('sha256').update(reason.trim()).digest('hex');
}

function makeReauthKey(userId: string, sid: string): string {
  return `${userId}:${sid}`;
}

export function checkReauthLockout(
  userId: string,
  sid: string,
  nowMs: number = Date.now()
): { locked: boolean; remainingSeconds: number; remainingAttempts: number } {
  const key = makeReauthKey(userId, sid);
  const entry = reauthAttempts.get(key);
  if (!entry) {
    return { locked: false, remainingSeconds: 0, remainingAttempts: REAUTH_MAX_ATTEMPTS };
  }

  if (entry.lockedUntil && nowMs < entry.lockedUntil) {
    return {
      locked: true,
      remainingSeconds: Math.max(1, Math.ceil((entry.lockedUntil - nowMs) / 1000)),
      remainingAttempts: 0,
    };
  }

  if (entry.lockedUntil && nowMs >= entry.lockedUntil) {
    reauthAttempts.delete(key);
    return { locked: false, remainingSeconds: 0, remainingAttempts: REAUTH_MAX_ATTEMPTS };
  }

  return {
    locked: false,
    remainingSeconds: 0,
    remainingAttempts: Math.max(0, REAUTH_MAX_ATTEMPTS - entry.failures),
  };
}

export function recordReauthFailure(
  userId: string,
  sid: string,
  nowMs: number = Date.now()
): { locked: boolean; remainingSeconds: number; remainingAttempts: number } {
  const key = makeReauthKey(userId, sid);
  const existing = reauthAttempts.get(key);
  const currentFailures =
    existing && (!existing.lockedUntil || nowMs >= existing.lockedUntil) ? existing.failures : 0;
  const nextFailures = currentFailures + 1;

  if (nextFailures >= REAUTH_MAX_ATTEMPTS) {
    const lockedUntil = nowMs + REAUTH_LOCKOUT_MS;
    reauthAttempts.set(key, { failures: nextFailures, lockedUntil });
    return {
      locked: true,
      remainingSeconds: Math.ceil(REAUTH_LOCKOUT_MS / 1000),
      remainingAttempts: 0,
    };
  }

  reauthAttempts.set(key, { failures: nextFailures, lockedUntil: null });
  return {
    locked: false,
    remainingSeconds: 0,
    remainingAttempts: REAUTH_MAX_ATTEMPTS - nextFailures,
  };
}

export function clearReauthFailures(userId: string, sid: string): void {
  reauthAttempts.delete(makeReauthKey(userId, sid));
}

function cleanupExpiredJtis(nowMs: number): void {
  for (const [jti, exp] of issuedDeleteAuthJtis.entries()) {
    if (nowMs >= exp) {
      issuedDeleteAuthJtis.delete(jti);
    }
  }
}

export function issueDeletionAuthorizationToken(params: {
  sub: string;
  sid: string;
  recordId: string;
  revisionNumber: number;
  reason: string;
  nowMs?: number;
}): { token: string; expiresAt: number } {
  const nowMs = params.nowMs ?? Date.now();
  cleanupExpiredJtis(nowMs);

  const jti = crypto.randomBytes(16).toString('hex');
  const exp = nowMs + DELETE_AUTH_TTL_MS;
  const claims: PendingDeleteAuthClaims = {
    jti,
    sub: params.sub,
    sid: params.sid,
    recordId: params.recordId,
    revisionNumber: params.revisionNumber,
    reasonHash: hashDeletionReason(params.reason),
    exp,
  };

  issuedDeleteAuthJtis.set(jti, exp);

  const payloadB64 = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');

  return { token: `${payloadB64}.${sig}`, expiresAt: exp };
}

export function consumeDeletionAuthorizationToken(params: {
  token: string;
  sub: string;
  sid: string;
  recordId: string;
  revisionNumber: number;
  reason: string;
  nowMs?: number;
}): { valid: true } | { valid: false; reason: string } {
  const nowMs = params.nowMs ?? Date.now();
  cleanupExpiredJtis(nowMs);

  if (!params.token || typeof params.token !== 'string' || !params.token.includes('.')) {
    return { valid: false, reason: 'Malformed deletion authorization token.' };
  }

  const [payloadB64, sig] = params.token.split('.');
  if (!payloadB64 || !sig) {
    return { valid: false, reason: 'Malformed deletion authorization token.' };
  }

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false, reason: 'Invalid deletion authorization signature.' };
  }

  let claims: PendingDeleteAuthClaims;
  try {
    claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return { valid: false, reason: 'Unreadable deletion authorization payload.' };
  }

  if (!claims?.jti || nowMs >= Number(claims.exp || 0)) {
    return { valid: false, reason: 'Deletion authorization has expired.' };
  }

  // Enforce single-use strictly
  const storedExp = issuedDeleteAuthJtis.get(claims.jti);
  if (!storedExp || nowMs >= storedExp) {
    return { valid: false, reason: 'Deletion authorization has already been used or expired.' };
  }

  if (
    claims.sub !== params.sub ||
    claims.sid !== params.sid ||
    claims.recordId !== params.recordId ||
    claims.revisionNumber !== params.revisionNumber ||
    claims.reasonHash !== hashDeletionReason(params.reason)
  ) {
    return { valid: false, reason: 'Deletion authorization does not match target record or session.' };
  }

  // Consume single-use token immediately
  issuedDeleteAuthJtis.delete(claims.jti);
  return { valid: true };
}

