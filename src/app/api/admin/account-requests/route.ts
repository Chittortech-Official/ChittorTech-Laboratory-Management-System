import { requireQaManagerAdmin, noStoreJson } from '@/lib/auth/adminGuard';
import { getAdminSupabaseClient } from '@/lib/auth/roleStore';

export const dynamic = 'force-dynamic';

// GET /api/admin/account-requests?status=...&search=...&sort=desc|asc&page=1&pageSize=10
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
    const search = (searchParams.get('search') || '').trim();
    const sortAsc = searchParams.get('sort') === 'asc';
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
    const pageSize = Math.min(50, Math.max(1, parseInt(searchParams.get('pageSize') || '15', 10) || 15));
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;

    let query = supabase
      .from('account_requests')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: sortAsc })
      .range(from, to);

    if (status && status !== 'all') {
      query = query.eq('status', status);
    }

    if (search) {
      const clean = search.replace(/[%_]/g, '');
      query = query.or(`full_name.ilike.%${clean}%,work_email.ilike.%${clean}%,company_name.ilike.%${clean}%`);
    }

    const [{ data, count, error }, { count: pendingCount }] = await Promise.all([
      query,
      supabase.from('account_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    ]);

    if (error) {
      return noStoreJson({ success: false, error: 'Failed to load account requests.' }, { status: 500 });
    }

    return noStoreJson({
      success: true,
      requests: data || [],
      total: count || 0,
      pendingCount: pendingCount || 0,
      page,
      pageSize,
    });
  } catch {
    return noStoreJson({ success: false, error: 'Internal server error.' }, { status: 500 });
  }
}

