export interface PaginationParams {
  page: number;
  pageSize: number;
  from: number;
  to: number;
  cursor: string | null;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasMore: boolean;
  nextCursor: string | null;
}

export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

/**
 * Parses and validates `page`, `pageSize`, and optional `cursor` from URLSearchParams.
 * Returns `{ ok: false, error }` when non-integer or non-positive values are supplied.
 */
export function parsePaginationParams(
  searchParams: URLSearchParams,
  defaultPageSize: number = DEFAULT_PAGE_SIZE,
  maxPageSize: number = MAX_PAGE_SIZE
): { ok: true; params: PaginationParams } | { ok: false; error: string } {
  const rawPage = searchParams.get('page');
  const rawPageSize = searchParams.get('pageSize') ?? searchParams.get('limit');
  const cursor = searchParams.get('cursor')?.trim() || null;

  let page = 1;
  if (rawPage !== null && rawPage !== '') {
    if (!/^\d+$/.test(rawPage.trim())) {
      return { ok: false, error: 'Invalid page parameter: must be a positive integer.' };
    }
    page = Number(rawPage.trim());
    if (!Number.isSafeInteger(page) || page < 1) {
      return { ok: false, error: 'Invalid page parameter: must be >= 1.' };
    }
  }

  let pageSize = defaultPageSize;
  if (rawPageSize !== null && rawPageSize !== '') {
    if (!/^\d+$/.test(rawPageSize.trim())) {
      return { ok: false, error: 'Invalid pageSize parameter: must be a positive integer.' };
    }
    pageSize = Number(rawPageSize.trim());
    if (!Number.isSafeInteger(pageSize) || pageSize < 1) {
      return { ok: false, error: 'Invalid pageSize parameter: must be >= 1.' };
    }
    if (pageSize > maxPageSize) {
      pageSize = maxPageSize;
    }
  }

  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  return {
    ok: true,
    params: { page, pageSize, from, to, cursor },
  };
}

export function encodeCursor(payload: Record<string, string | number | null | undefined>): string {
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeCursor<T extends Record<string, unknown>>(cursor: string | null): T | null {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as T;
  } catch {
    return null;
  }
}

export function buildPaginationMeta(
  page: number,
  pageSize: number,
  total: number,
  nextCursor: string | null = null
): PaginationMeta {
  const safeTotal = Math.max(0, total);
  const totalPages = Math.max(1, Math.ceil(safeTotal / pageSize));
  const hasMore = page * pageSize < safeTotal;
  return {
    page,
    pageSize,
    total: safeTotal,
    totalPages,
    hasMore,
    nextCursor: hasMore ? nextCursor : null,
  };
}

