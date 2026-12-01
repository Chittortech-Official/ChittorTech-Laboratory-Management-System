import { requireQaManagerAdmin, noStoreJson } from '@/lib/auth/adminGuard';
import {
  getAdminSupabaseClient,
  listAllAuthUsers,
  normalizeLabRole,
} from '@/lib/auth/roleStore';

// GET /api/admin/users?search=...&role=all|tester|technical_manager|qa_manager&status=all|active|inactive&page=1&pageSize=15
export async function GET(request: Request) {
  try {
    const auth = await requireQaManagerAdmin(request);
    if (!auth.ok) return auth.response;

    const supabase = getAdminSupabaseClient();
    if (!supabase) {
      return noStoreJson({ success: false, error: 'Database admin service not configured.' }, { status: 500 });
    }

    const { searchParams } = new URL(request.url);
    const search = (searchParams.get('search') || '').trim().toLowerCase();
    const roleFilter = (searchParams.get('role') || 'all').trim().toLowerCase();
    const statusFilter = (searchParams.get('status') || 'all').trim().toLowerCase();
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(searchParams.get('pageSize') || '15', 10) || 15));

    const [
      { data: allRoleRows, error },
      { count: pendingAccCount },
      { count: pendingUpgradeCount },
      allAuthUsers,
    ] = await Promise.all([
      supabase
        .from('user_role_assignments')
        .select('id, user_id, email, full_name, role, is_active, assigned_by, assigned_reason, created_at, updated_at')
        .order('created_at', { ascending: false }),
      supabase.from('account_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      supabase.from('role_upgrade_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      listAllAuthUsers(supabase),
    ]);

    if (error) {
      return noStoreJson({ success: false, error: 'Failed to load user directory.' }, { status: 500 });
    }

    const authMap = new Map<string, { lastSignInAt: string | null; emailConfirmedAt: string | null }>();
    for (const u of allAuthUsers) {
      if (!(u as any)?.deleted_at) {
        authMap.set(u.id, {
          lastSignInAt: u.last_sign_in_at || null,
          emailConfirmedAt: u.email_confirmed_at || null,
        });
      }
    }

    // Reconcile strictly against existing Supabase Auth users (exclude orphaned role rows)
    const reconciledUsers = (allRoleRows || [])
      .filter((r: any) => authMap.has(r.user_id))
      .map((r: any) => {
        const authMeta = authMap.get(r.user_id)!;
        const pendingActivation = !authMeta.emailConfirmedAt && !authMeta.lastSignInAt;
        return {
          id: r.user_id as string,
          email: r.email as string,
          fullName: (typeof r.full_name === 'string' ? r.full_name.trim() : '') as string,
          role: normalizeLabRole(r.role),
          isActive: r.is_active !== false,
          pendingActivation,
          lastSignInAt: authMeta.lastSignInAt,
          createdAt: r.created_at,
          updatedAt: r.updated_at,
        };
      });

    const totalUsersCount = reconciledUsers.length;
    const activeUsersCount = reconciledUsers.filter((u) => u.isActive).length;

    const filteredUsers = reconciledUsers.filter((u) => {
      if (roleFilter !== 'all' && ['tester', 'technical_manager', 'qa_manager'].includes(roleFilter)) {
        if (u.role !== roleFilter) return false;
      }
      if (statusFilter === 'active' && !u.isActive) return false;
      if (statusFilter === 'inactive' && u.isActive) return false;
      if (search) {
        const haystack = `${u.fullName} ${u.email}`.toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });

    const from = (page - 1) * pageSize;
    const pagedUsers = filteredUsers.slice(from, from + pageSize);

    return noStoreJson({
      success: true,
      users: pagedUsers,
      total: filteredUsers.length,
      page,
      pageSize,
      summary: {
        totalUsers: totalUsersCount,
        activeUsers: activeUsersCount,
        pendingAccountRequests: pendingAccCount || 0,
        pendingRoleUpgradeRequests: pendingUpgradeCount || 0,
      },
    });
  } catch {
    return noStoreJson({ success: false, error: 'Internal server error.' }, { status: 500 });
  }
}
