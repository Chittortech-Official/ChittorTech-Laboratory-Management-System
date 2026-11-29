import { NextResponse } from 'next/server';

const ALLOWED_NEXT_PATHS = new Set(['/activate', '/']);

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawNext = url.searchParams.get('next') || '/activate';
  const safeNext = ALLOWED_NEXT_PATHS.has(rawNext) ? rawNext : '/activate';

  const target = new URL(safeNext, url.origin);
  // Forward PKCE/OTP query parameters safely without allowing external open redirects
  for (const key of ['code', 'token_hash', 'type', 'error', 'error_description']) {
    const val = url.searchParams.get(key);
    if (val) target.searchParams.set(key, val);
  }

  return NextResponse.redirect(target);
}

