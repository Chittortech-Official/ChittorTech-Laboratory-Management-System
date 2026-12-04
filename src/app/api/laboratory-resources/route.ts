import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireActiveUserSession } from '@/lib/auth/session';
import { ALLOWED_COLUMNS } from '@/lib/laboratory/excelResourceImport';
import { buildPaginationMeta, parsePaginationParams } from '@/lib/api/pagination';

type ResourceType = 'equipment' | 'documents' | 'staff';

function sanitizeRecord(resource: ResourceType, raw: Record<string, any>, userId: string) {
  const allowed = new Set(ALLOWED_COLUMNS[resource]);
  const clean: Record<string, any> = { user_id: userId };
  for (const [k, v] of Object.entries(raw || {})) {
    if (allowed.has(k)) {
      clean[k] = v === '' ? null : v;
    }
  }
  return clean;
}

const TABLE_MAP: Record<ResourceType, string> = {
  equipment: 'lab_equipment',
  documents: 'lab_documents',
  staff: 'lab_staff_competency',
};

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!url || !key) {
    throw new Error('Supabase environment variables missing');
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

export async function GET(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['technical_manager', 'qa_manager']);
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const parsed = parsePaginationParams(searchParams, 25, 100);
    if (!parsed.ok) {
      return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    }
    const { page, pageSize, from, to } = parsed.params;

    const supabase = getSupabase();

    const [eqRes, docRes, staffRes] = await Promise.all([
      supabase
        .from('lab_equipment')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to),
      supabase
        .from('lab_documents')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to),
      supabase
        .from('lab_staff_competency')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to),
    ]);

    const migrationRequired =
      eqRes.error?.code === 'PGRST205' ||
      docRes.error?.code === 'PGRST205' ||
      staffRes.error?.code === 'PGRST205';

    return NextResponse.json({
      success: true,
      migrationRequired,
      equipment: eqRes.error?.code === 'PGRST103' ? [] : eqRes.data || [],
      documents: docRes.error?.code === 'PGRST103' ? [] : docRes.data || [],
      staff: staffRes.error?.code === 'PGRST103' ? [] : staffRes.data || [],
      pagination: {
        equipment: buildPaginationMeta(page, pageSize, eqRes.count ?? (eqRes.data || []).length),
        documents: buildPaginationMeta(page, pageSize, docRes.count ?? (docRes.data || []).length),
        staff: buildPaginationMeta(page, pageSize, staffRes.count ?? (staffRes.data || []).length),
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to fetch laboratory resources' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['technical_manager', 'qa_manager']);
    if (!auth.ok) return auth.response;

    const body = await request.json();
    const { resource, record, records } = body as {
      resource?: ResourceType;
      record?: Record<string, any>;
      records?: Record<string, any>[];
    };
    const userId = auth.session.sub;

    const isBatch = Array.isArray(records);
    if (!resource || !TABLE_MAP[resource] || (!record && (!isBatch || records.length === 0))) {
      return NextResponse.json(
        { success: false, error: 'resource and record or records[] are required' },
        { status: 400 }
      );
    }

    const supabase = getSupabase();

    if (isBatch) {
      if (records.length > 500) {
        return NextResponse.json(
          { success: false, error: 'Maximum 500 rows can be imported at once.' },
          { status: 400 }
        );
      }

      const payload = records.map((r) => sanitizeRecord(resource, r, userId));
      const { data, error } = await supabase
        .from(TABLE_MAP[resource])
        .insert(payload)
        .select('*');

      if (error) {
        return NextResponse.json({ success: false, error: error.message }, { status: 400 });
      }

      return NextResponse.json({
        success: true,
        insertedCount: (data || []).length,
        items: data || [],
      });
    }

    const cleanRecord = sanitizeRecord(resource, record || {}, userId);
    const { data, error } = await supabase
      .from(TABLE_MAP[resource])
      .insert([cleanRecord])
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true, item: data });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to save resource record' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['technical_manager', 'qa_manager']);
    if (!auth.ok) return auth.response;

    const body = await request.json();
    const { resource, id, updates } = body as {
      resource?: ResourceType;
      id?: string;
      updates?: Record<string, any>;
    };

    if (!resource || !TABLE_MAP[resource] || !id || !updates) {
      return NextResponse.json(
        { success: false, error: 'resource, id, and updates are required' },
        { status: 400 }
      );
    }

    const { user_id: _ignoredUid, ...cleanUpdates } = sanitizeRecord(resource, updates, auth.session.sub);
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from(TABLE_MAP[resource])
      .update({ ...cleanUpdates, updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true, item: data });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update resource record' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['technical_manager', 'qa_manager']);
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const resource = searchParams.get('resource') as ResourceType | null;
    const id = searchParams.get('id');

    if (!resource || !TABLE_MAP[resource] || !id) {
      return NextResponse.json(
        { success: false, error: 'resource and id are required' },
        { status: 400 }
      );
    }

    const supabase = getSupabase();
    const { error } = await supabase
      .from(TABLE_MAP[resource])
      .delete()
      .eq('id', id);

    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to delete resource record' },
      { status: 500 }
    );
  }
}

