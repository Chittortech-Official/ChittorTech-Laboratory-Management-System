import { requireQaManagerAdmin, noStoreJson } from '@/lib/auth/adminGuard';
import { getAdminSupabaseClient } from '@/lib/auth/roleStore';

export const dynamic = 'force-dynamic';

// GET /api/admin/role-upgrade-requests?status=all|pending|approved|rejected
export async function GET(request: Request) {
  try {
    const auth = await requireQaManagerAdmin(request);
    if (!auth.ok) return auth.response;

    const supabase = getAdminSupabaseClient();
    if (!supabase) {
      return noStoreJson({ success: false, error: 'Database admin service not configured.' }, { status: 500 });
    }

    const { searchParams } = new URL(request.url);
    const status = (searchParams.get('status') || 'all').trim().toLowerCase();

    let query = supabase
      .from('role_upgrade_requests')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .limit(100);

    if (status !== 'all' && ['pending', 'approved', 'rejected'].includes(status)) {
      query = query.eq('status', status);
    }

    const [{ data, count, error }, { count: pendingCount }] = await Promise.all([
      query,
      supabase.from('role_upgrade_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    ]);

    if (error) {
      return noStoreJson({ success: false, error: 'Failed to load role upgrade requests.' }, { status: 500 });
    }

    return noStoreJson({
      success: true,
      requests: data || [],
      total: count || 0,
      pendingCount: pendingCount || 0,
    });
  } catch {
    return noStoreJson({ success: false, error: 'Internal server error.' }, { status: 500 });
  }
}

