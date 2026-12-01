import crypto from 'crypto';
import { createClient, SupabaseClient, User } from '@supabase/supabase-js';
import { LabRole } from '@/types';

export const DEFAULT_COMPANY_NAME = 'ChittorTech';
export const DEFAULT_PLANT_NAME = 'ChittorTech Plant';

export const LAB_ROLE_LABELS: Record<LabRole, string> = {
  tester: 'Tester',
  technical_manager: 'Technical Manager',
  qa_manager: 'QA Manager',
};

/**
 * Generates a unique, cryptographically random 16-character temporary password
 * satisfying uppercase, lowercase, numeric, and symbol complexity requirements.
 */
export function generateSecureTempPassword(): string {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digits = '23456789';
  const symbols = '@#$%&*!';
  const all = upper + lower + digits + symbols;

  const chars: string[] = [
    upper[crypto.randomInt(upper.length)],
    lower[crypto.randomInt(lower.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)],
  ];

  for (let i = chars.length; i < 16; i++) {
    chars.push(all[crypto.randomInt(all.length)]);
  }

  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }

  return chars.join('');
}

/**
 * Retrieves the complete Supabase Auth user directory across all pages.
 */
export async function listAllAuthUsers(supabase: SupabaseClient): Promise<User[]> {
  const allUsers: User[] = [];
  let page = 1;
  const perPage = 100;

  while (page <= 100) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage });
    if (error || !data?.users?.length) break;
    allUsers.push(...data.users);
    if (data.users.length < perPage) break;
    page++;
  }

  return allUsers;
}

export function normalizeLabRole(raw?: string | null): LabRole {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'qa_manager') return 'qa_manager';
  if (val === 'technical_manager') return 'technical_manager';
  return 'tester';
}

export function getAdminSupabaseClient(): SupabaseClient | null {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface ResolvedRoleResult {
  existsInAuth: boolean;
  role: LabRole;
  isActive: boolean;
  mustChangePassword: boolean;
  fullName?: string;
  source: 'database' | 'auto_created' | 'table_missing' | 'deleted_in_auth';
}

/**
 * Resolves the authoritative role & active status from Supabase Auth + public.user_role_assignments.
 * Never trusts client metadata. Rejects deleted auth identities without recreating role rows.
 */
export async function resolveUserRoleAndStatus(params: {
  userId: string;
  email: string;
  fullName?: string;
}): Promise<ResolvedRoleResult> {
  const supabase = getAdminSupabaseClient();
  if (!supabase || !params.userId) {
    return { existsInAuth: true, role: 'tester', isActive: true, mustChangePassword: false, source: 'table_missing' };
  }

  // Verify authoritative identity exists in Supabase Auth before trusting role assignments
  const { data: authLookup, error: authErr } = await supabase.auth.admin.getUserById(params.userId);
  const authUser = authLookup?.user;
  const isAuthNotFound =
    authErr?.status === 404 ||
    authErr?.message?.toLowerCase().includes('not found') ||
    (!authErr && !authUser) ||
    Boolean((authUser as any)?.deleted_at);

  if (isAuthNotFound) {
    return { existsInAuth: false, role: 'tester', isActive: false, mustChangePassword: false, source: 'deleted_in_auth' };
  }

  const mustChangePassword = Boolean(authUser?.user_metadata?.must_change_password);

  const { data, error } = await supabase
    .from('user_role_assignments')
    .select('role, is_active, full_name')
    .eq('user_id', params.userId)
    .maybeSingle();

  if (error) {
    if (error.code === 'PGRST205' || error.message?.includes('schema cache')) {
      return { existsInAuth: true, role: 'tester', isActive: true, mustChangePassword, source: 'table_missing' };
    }
    throw new Error(`Role lookup failed: ${error.message}`);
  }

  if (data) {
    const resolvedFullName =
      typeof data.full_name === 'string' && data.full_name.trim()
        ? data.full_name.trim()
        : typeof authUser?.user_metadata?.full_name === 'string' && authUser.user_metadata.full_name.trim()
          ? authUser.user_metadata.full_name.trim()
          : '';
    return {
      existsInAuth: true,
      role: normalizeLabRole(data.role),
      isActive: data.is_active !== false,
      mustChangePassword,
      fullName: resolvedFullName,
      source: 'database',
    };
  }

  // Missing row in user_role_assignments for a valid auth user -> auto-provision default 'tester'
  const cleanEmail = (authUser?.email || params.email).trim().toLowerCase();
  const cleanName = params.fullName?.trim() || authUser?.user_metadata?.full_name || cleanEmail.split('@')[0] || 'Tester';

  const { data: inserted, error: insertErr } = await supabase
    .from('user_role_assignments')
    .upsert(
      [
        {
          user_id: params.userId,
          email: cleanEmail,
          full_name: cleanName,
          role: 'tester',
          is_active: true,
          assigned_by: 'system_auto_provision',
          assigned_reason: 'Default Tester role initialized on login',
        },
      ],
      { onConflict: 'user_id' }
    )
    .select('role, is_active')
    .single();

  if (insertErr || !inserted) {
    return { existsInAuth: true, role: 'tester', isActive: true, mustChangePassword, source: 'auto_created' };
  }

  return {
    existsInAuth: true,
    role: normalizeLabRole(inserted.role),
    isActive: inserted.is_active !== false,
    mustChangePassword,
    source: 'auto_created',
  };
}

