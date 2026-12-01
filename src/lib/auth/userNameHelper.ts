import { SupabaseClient } from '@supabase/supabase-js';

export const UNASSIGNED_FULL_NAME_LABEL = 'Name Not Assigned';

export interface FullNameValidationResult {
  valid: boolean;
  value: string;
  error?: string;
}

/**
 * Validates and normalizes a user's full name for QA Manager assignment/update.
 * - Trims leading and trailing spaces
 * - Rejects empty/whitespace-only strings, control characters, and excessive length
 * - Allows legitimate spaces, initials (periods), Unicode characters, hyphens, and apostrophes
 */
export function validateFullNameInput(raw: unknown): FullNameValidationResult {
  if (typeof raw !== 'string') {
    return { valid: false, value: '', error: 'Full name must be a text value.' };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, value: '', error: 'Full name cannot be empty or whitespace only.' };
  }

  if (/[\u0000-\u001F\u007F]/.test(trimmed)) {
    return { valid: false, value: '', error: 'Full name contains invalid control characters.' };
  }

  if (trimmed.length < 2) {
    return { valid: false, value: '', error: 'Full name must be at least 2 characters long.' };
  }

  if (trimmed.length > 100) {
    return { valid: false, value: '', error: 'Full name cannot exceed 100 characters.' };
  }

  return { valid: true, value: trimmed };
}

/**
 * Formats a user's full name for display without fabricating names from email prefixes.
 */
export function formatDisplayFullName(name: string | null | undefined, fallback = UNASSIGNED_FULL_NAME_LABEL): string {
  const trimmed = typeof name === 'string' ? name.trim() : '';
  return trimmed || fallback;
}

/**
 * Batch-resolves current full names from public.user_role_assignments by user_id
 * so live UI views reflect QA Manager full name updates immediately while preserving
 * immutable historical approval event snapshots.
 */
export async function resolveLiveUserNamesByIds(
  supabase: SupabaseClient,
  userIds: Array<string | null | undefined>
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const uniqueIds = Array.from(
    new Set(
      userIds
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter((id) => id.length > 0)
    )
  );

  if (uniqueIds.length === 0) return map;

  const { data, error } = await supabase
    .from('user_role_assignments')
    .select('user_id, full_name')
    .in('user_id', uniqueIds);

  if (error || !Array.isArray(data)) return map;

  for (const row of data) {
    if (row?.user_id) {
      map.set(String(row.user_id), typeof row.full_name === 'string' ? row.full_name.trim() : '');
    }
  }

  return map;
}

