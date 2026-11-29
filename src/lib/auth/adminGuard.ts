import { NextResponse } from 'next/server';
import { requireActiveUserSession } from '@/lib/auth/session';

const ADMIN_RATE_WINDOW_MS = 60_000;
const ADMIN_RATE_MAX = 40;
const adminActionBuckets = new Map<string, number[]>();

export function noStoreJson(body: unknown, init?: ResponseInit): NextResponse {
  const res = NextResponse.json(body, init);
  res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  return res;
}

export function verifySameOriginCsrf(request: Request): { ok: true } | { ok: false; response: NextResponse } {
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return { ok: true };
  }

  const host = request.headers.get('host')?.toLowerCase().trim();
  const origin = request.headers.get('origin')?.trim();
  const referer = request.headers.get('referer')?.trim();

  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (host && originHost !== host) {
        return {
          ok: false,
          response: noStoreJson(
            { success: false, code: 'CSRF_ORIGIN_MISMATCH', error: 'Cross-origin request blocked.' },
            { status: 403 }
          ),
        };
      }
    } catch {
      return {
        ok: false,
        response: noStoreJson({ success: false, code: 'CSRF_INVALID_ORIGIN', error: 'Invalid origin header.' }, { status: 403 }),
      };
    }
  } else if (referer) {
    try {
      const refHost = new URL(referer).host.toLowerCase();
      if (host && refHost !== host) {
        return {
          ok: false,
          response: noStoreJson(
            { success: false, code: 'CSRF_REFERER_MISMATCH', error: 'Cross-origin referer blocked.' },
            { status: 403 }
          ),
        };
      }
    } catch {
      return {
        ok: false,
        response: noStoreJson({ success: false, code: 'CSRF_INVALID_REFERER', error: 'Invalid referer header.' }, { status: 403 }),
      };
    }
  }

  return { ok: true };
}

export function checkAdminMutationRateLimit(userId: string): { allowed: boolean; retryAfter: number } {
  const now = Date.now();
  const list = (adminActionBuckets.get(userId) || []).filter((ts) => now - ts < ADMIN_RATE_WINDOW_MS);
  if (list.length >= ADMIN_RATE_MAX) {
    const retryAfter = Math.max(1, Math.ceil((ADMIN_RATE_WINDOW_MS - (now - list[0])) / 1000));
    adminActionBuckets.set(userId, list);
    return { allowed: false, retryAfter };
  }
  list.push(now);
  adminActionBuckets.set(userId, list);
  return { allowed: true, retryAfter: 0 };
}

export async function requireQaManagerAdmin(request: Request) {
  const csrf = verifySameOriginCsrf(request);
  if (!csrf.ok) return csrf;

  const auth = await requireActiveUserSession(request, ['qa_manager']);
  if (!auth.ok) {
    auth.response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    return auth;
  }

  if (request.method.toUpperCase() !== 'GET') {
    const rate = checkAdminMutationRateLimit(auth.session.sub);
    if (!rate.allowed) {
      return {
        ok: false as const,
        response: noStoreJson(
          {
            success: false,
            code: 'RATE_LIMITED',
            error: `Too many administrative actions. Please retry in ${rate.retryAfter} seconds.`,
          },
          { status: 429 }
        ),
      };
    }
  }

  return auth;
}

