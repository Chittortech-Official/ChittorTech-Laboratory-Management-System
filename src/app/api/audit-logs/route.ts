import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireActiveUserSession } from '@/lib/auth/session';
import { buildPaginationMeta, parsePaginationParams } from '@/lib/api/pagination';

function getSupabase() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Supabase environment variables missing');
  }
  return createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false },
  });
}

// GET /api/audit-logs?recordId=...&userId=...
export async function GET(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['technical_manager', 'qa_manager']);
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const recordId = searchParams.get('recordId');
    const parsed = parsePaginationParams(searchParams, 25, 100);
    if (!parsed.ok) {
      return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    }
    const { page, pageSize, from, to } = parsed.params;

    const isManager = auth.role === 'technical_manager' || auth.role === 'qa_manager';
    const supabase = getSupabase();

    let query = supabase
      .from('laboratory_audit_logs')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to);

    if (auth.role === 'tester') {
      // Prevent IDOR: Testers may only view audit logs for their own actions/records
      query = query.eq('changed_by_id', auth.session.sub);
      if (recordId) {
        query = query.eq('record_id', recordId);
      }
    } else if (isManager) {
      if (auth.role === 'technical_manager') {
        query = query.in('action', ['CREATE', 'UPDATE', 'DELETE', 'RESTORE']);
      }
      if (recordId) {
        query = query.eq('record_id', recordId);
      }
    }

    const { data, count, error } = await query;

    if (error) {
      if (error.code === 'PGRST103') {
        return NextResponse.json({
          success: true,
          logs: [],
          pagination: buildPaginationMeta(page, pageSize, count ?? 0),
        });
      }
      if (error.code === 'PGRST205' || error.message?.includes('schema cache')) {
        return NextResponse.json({
          success: true,
          logs: [],
          pagination: buildPaginationMeta(page, pageSize, 0),
          tableMissing: true,
          message:
            'Audit log table (public.laboratory_audit_logs) not yet created in Supabase. Run supabase/audit_logs_migration.sql in SQL Editor.',
        });
      }
      console.error('GET /api/audit-logs error:', error);
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      logs: data || [],
      pagination: buildPaginationMeta(page, pageSize, count ?? (data || []).length),
    });
  } catch (err: any) {
    console.error('GET /api/audit-logs exception:', err);
    return NextResponse.json({ success: false, error: err.message || 'Internal server error' }, { status: 500 });
  }
}

