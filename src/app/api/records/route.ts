import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';
import { LaboratoryRecordPayload } from '@/types';
import { extractNextSampleId } from '@/lib/laboratory/sampleIdHelper';
import { computeRecordDiff, insertAuditLog } from '@/lib/laboratory/auditHelper';
import { calculateEquivalentAlkali } from '@/lib/laboratory/exportService';
import { requireActiveUserSession } from '@/lib/auth/session';
import { resolveLiveUserNamesByIds, UNASSIGNED_FULL_NAME_LABEL } from '@/lib/auth/userNameHelper';
import {
  buildPaginationMeta,
  decodeCursor,
  encodeCursor,
  parsePaginationParams,
} from '@/lib/api/pagination';
import {
  canEditOrDeleteLabRecord,
  generateApplicationRef,
  normalizeWorkflowStatus,
  validateLabRecordForSubmission,
} from '@/lib/laboratory/approvalWorkflow';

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

// GET /api/records - Retrieve records with filters
export async function GET(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['tester', 'technical_manager', 'qa_manager']);
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const category = searchParams.get('category');
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');
    const month = searchParams.get('month'); // YYYY-MM
    const shift = searchParams.get('shift');
    const search = searchParams.get('search')?.trim() || '';
    const exportAll = searchParams.get('exportAll') === 'true';
    const action = searchParams.get('action');

    // Single-plant visibility: Technical Manager & QA Manager see plant-wide records; Tester sees own records (derived from verified session, never query param)
    const isManager = auth.role === 'technical_manager' || auth.role === 'qa_manager';
    const scopedUserId = isManager ? null : auth.session.sub;

    const supabase = getSupabase();

    // Fast action: retrieve all sample_ids in bounded 1,000-row batches to prevent duplicate Sample-N generation
    if (action === 'next-sample-id') {
      const sampleIds: string[] = [];
      const batchSize = 1000;
      for (let offset = 0; offset < 50000; offset += batchSize) {
        let nextQuery = supabase
          .from('laboratory_records')
          .select('sample_id')
          .not('is_deleted', 'is', true)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(offset, offset + batchSize - 1);
        if (scopedUserId) {
          nextQuery = nextQuery.eq('user_id', scopedUserId);
        }
        const { data, error } = await nextQuery;
        if (error) {
          return NextResponse.json({ success: true, nextSampleId: 'Sample-1' });
        }
        const rows = data || [];
        for (const r of rows) sampleIds.push(r.sample_id);
        if (rows.length < batchSize) break;
      }

      return NextResponse.json({
        success: true,
        nextSampleId: extractNextSampleId(sampleIds),
        count: sampleIds.length,
      });
    }

    const applyCommonFilters = (q: any) => {
      let filtered = q.not('is_deleted', 'is', true);
      if (scopedUserId) {
        filtered = filtered.eq('user_id', scopedUserId);
      }
      if (category && category !== 'All' && category !== 'ALL') {
        filtered = filtered.eq('category', category);
      }
      if (shift && shift !== 'All') {
        filtered = filtered.eq('shift', shift);
      }
      if (startDate) {
        filtered = filtered.gte('test_date', startDate);
      }
      if (endDate) {
        filtered = filtered.lte('test_date', endDate);
      }
      if (month) {
        const startOfMonth = `${month}-01`;
        const [y, m] = month.split('-').map(Number);
        const nextMonth = new Date(y, m, 0);
        const endOfMonth = `${month}-${String(nextMonth.getDate()).padStart(2, '0')}`;
        filtered = filtered.gte('test_date', startOfMonth).lte('test_date', endOfMonth);
      }
      if (search) {
        const safe = search.replace(/[,%*()]/g, ' ').trim();
        if (safe) {
          filtered = filtered.or(
            `sample_id.ilike.%${safe}%,category.ilike.%${safe}%,notes.ilike.%${safe}%,application_ref.ilike.%${safe}%`
          );
        }
      }
      return filtered;
    };

    const hydrateRecords = async (rows: any[]) => {
      const normalized = rows.map((r: any) => {
        let k2o = r.k2o ?? null;
        let na2o = r.na2o ?? null;
        if ((k2o === null || na2o === null) && typeof r.notes === 'string' && r.notes.includes('[Alkalis:')) {
          const kMatch = r.notes.match(/K2O=([0-9]+\.?[0-9]*)/);
          const nMatch = r.notes.match(/Na2O=([0-9]+\.?[0-9]*)/);
          if (k2o === null && kMatch) k2o = Number(kMatch[1]);
          if (na2o === null && nMatch) na2o = Number(nMatch[1]);
        }
        const na2o_eq = r.na2o_eq ?? calculateEquivalentAlkali(na2o, k2o);
        return { ...r, k2o, na2o, na2o_eq };
      });

      const userIdsToResolve: Array<string | null | undefined> = [];
      for (const r of normalized) {
        userIdsToResolve.push(r.submitted_by_id || r.user_id, r.tech_reviewed_by_id, r.qa_reviewed_by_id);
      }
      const liveNames = await resolveLiveUserNamesByIds(supabase, userIdsToResolve);

      return normalized.map((r: any) => {
        const submitterId = r.submitted_by_id || r.user_id;
        return {
          ...r,
          submitted_by_name:
            submitterId && liveNames.has(String(submitterId))
              ? liveNames.get(String(submitterId)) || UNASSIGNED_FULL_NAME_LABEL
              : r.submitted_by_name,
          tech_reviewed_by_name:
            r.tech_reviewed_by_id && liveNames.has(String(r.tech_reviewed_by_id))
              ? liveNames.get(String(r.tech_reviewed_by_id)) || UNASSIGNED_FULL_NAME_LABEL
              : r.tech_reviewed_by_name,
          qa_reviewed_by_name:
            r.qa_reviewed_by_id && liveNames.has(String(r.qa_reviewed_by_id))
              ? liveNames.get(String(r.qa_reviewed_by_id)) || UNASSIGNED_FULL_NAME_LABEL
              : r.qa_reviewed_by_name,
        };
      });
    };

    // Bounded batch retrieval for Analytics & Complete Exports (never truncated to 25 or 1,000 rows)
    if (exportAll) {
      const allRows: any[] = [];
      const batchSize = 1000;
      const maxExportRows = 50000;
      let truncated = false;

      for (let offset = 0; offset < maxExportRows; offset += batchSize) {
        const q = applyCommonFilters(
          supabase
            .from('laboratory_records')
            .select('*')
            .order('test_date', { ascending: false })
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
        ).range(offset, offset + batchSize - 1);

        const { data, error } = await q;
        if (error) {
          if (error.code === 'PGRST205' || error.message?.includes('schema cache')) {
            return NextResponse.json({ success: true, records: [], nextSampleId: 'Sample-1', tableMissing: true });
          }
          return NextResponse.json({ success: false, error: error.message }, { status: 500 });
        }
        const rows = data || [];
        allRows.push(...rows);
        if (rows.length < batchSize) break;
      }

      if (allRows.length >= maxExportRows) {
        const { data: extraRow } = await applyCommonFilters(
          supabase
            .from('laboratory_records')
            .select('id')
            .order('test_date', { ascending: false })
            .order('created_at', { ascending: false })
            .order('id', { ascending: false })
        ).range(maxExportRows, maxExportRows);
        if (Array.isArray(extraRow) && extraRow.length > 0) {
          truncated = true;
        }
      }

      const activeRecords = await hydrateRecords(allRows);
      return NextResponse.json({
        success: true,
        records: activeRecords,
        total: activeRecords.length,
        truncated,
      });
    }

    // Interactive paginated mode (default pageSize = 25, max = 100)
    const parsed = parsePaginationParams(searchParams, 25, 100);
    if (!parsed.ok) {
      return NextResponse.json({ success: false, error: parsed.error }, { status: 400 });
    }
    const { page, pageSize, from, to, cursor } = parsed.params;

    let query = applyCommonFilters(
      supabase
        .from('laboratory_records')
        .select('*', { count: 'exact' })
        .order('test_date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
    );

    const decoded = decodeCursor<{ test_date: string; created_at: string; id: string }>(cursor);
    if (decoded?.test_date && decoded?.created_at && decoded?.id) {
      query = query.or(
        `test_date.lt.${decoded.test_date},and(test_date.eq.${decoded.test_date},created_at.lt.${decoded.created_at}),and(test_date.eq.${decoded.test_date},created_at.eq.${decoded.created_at},id.lt.${decoded.id})`
      );
      query = query.limit(pageSize);
    } else {
      query = query.range(from, to);
    }

    const { data, count, error } = await query;

    if (error) {
      if (error.code === 'PGRST103') {
        return NextResponse.json({
          success: true,
          records: [],
          pagination: buildPaginationMeta(page, pageSize, count ?? 0, null),
        });
      }
      if (error.code === 'PGRST205' || error.message?.includes('schema cache')) {
        return NextResponse.json({
          success: true,
          records: [],
          pagination: buildPaginationMeta(page, pageSize, 0, null),
          nextSampleId: 'Sample-1',
          tableMissing: true,
          message: 'Table public.laboratory_records does not exist in Supabase yet.',
        });
      }
      console.error('Supabase query error:', error);
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    const activeRecords = await hydrateRecords(data || []);
    const lastRow = activeRecords[activeRecords.length - 1];
    const nextCursor =
      lastRow && lastRow.test_date && lastRow.created_at && lastRow.id
        ? encodeCursor({ test_date: lastRow.test_date, created_at: lastRow.created_at, id: lastRow.id })
        : null;
    const total = count ?? activeRecords.length;

    return NextResponse.json({
      success: true,
      records: activeRecords,
      pagination: buildPaginationMeta(page, pageSize, total, nextCursor),
    });
  } catch (err: any) {
    console.error('GET /api/records error:', err);
    return NextResponse.json({ success: false, error: err.message || 'Internal server error' }, { status: 500 });
  }
}

// POST /api/records - Insert new laboratory test record (Tester only; Draft or Submit for Technical Review)
export async function POST(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['tester']);
    if (!auth.ok) return auth.response;

    const actorId = auth.session.sub;
    const actorName = auth.session.fullName || 'QA Tester';
    const actorEmail = auth.session.email || null;

    const body = await request.json();
    const {
      test_date,
      category = 'Ball mill',
      sample_id = 'Sample-1',
      shift = 'General',
      loi = null,
      ir = null,
      so3 = null,
      lime = null,
      silica = null,
      alumina = null,
      iron = null,
      magnesia = null,
      k2o = null,
      na2o = null,
      chloride = null,
      free_lime = null,
      cv = null,
      lv = null,
      notes = null,
      intent = 'draft',
    }: LaboratoryRecordPayload & { intent?: 'draft' | 'submit' } = body;

    if (!test_date) {
      return NextResponse.json({ success: false, error: 'Test Date is mandatory' }, { status: 400 });
    }

    const supabase = getSupabase();
    const cleanSampleId = (sample_id || 'Sample-1').trim();

    // Check for duplicate record for same user, date, category and sample (excluding soft-deleted)
    const { data: existingList } = await supabase
      .from('laboratory_records')
      .select('id, is_deleted')
      .eq('user_id', actorId)
      .eq('test_date', test_date)
      .eq('category', category)
      .ilike('sample_id', cleanSampleId);

    const existing = (existingList || []).find((r: any) => r.is_deleted !== true);

    if (existing) {
      return NextResponse.json(
        {
          success: false,
          error: `A record already exists for ${test_date} under "${category}" with Sample ID "${cleanSampleId}". Please use edit to update it or choose a unique Sample ID.`,
        },
        { status: 409 }
      );
    }

    const k2oNum = k2o !== null && k2o !== undefined && !isNaN(Number(k2o)) ? Number(k2o) : null;
    const na2oNum = na2o !== null && na2o !== undefined && !isNaN(Number(na2o)) ? Number(na2o) : null;
    const na2oEqNum = calculateEquivalentAlkali(na2oNum, k2oNum);
    const freeLimeNum = free_lime !== null && free_lime !== undefined && !isNaN(Number(free_lime)) ? Number(free_lime) : null;
    const cvNum = cv !== null && cv !== undefined && !isNaN(Number(cv)) ? Number(cv) : null;
    const lvNum = lv !== null && lv !== undefined && !isNaN(Number(lv)) ? Number(lv) : null;

    const baseInsert = {
      user_id: actorId,
      test_date,
      category,
      sample_id: cleanSampleId,
      shift,
      loi: loi !== null && loi !== undefined && String(loi).trim() !== '' && !isNaN(Number(loi)) ? Number(loi) : null,
      ir: ir !== null && ir !== undefined && String(ir).trim() !== '' && !isNaN(Number(ir)) ? Number(ir) : null,
      so3: so3 !== null && so3 !== undefined && String(so3).trim() !== '' && !isNaN(Number(so3)) ? Number(so3) : null,
      lime: lime !== null && lime !== undefined && String(lime).trim() !== '' && !isNaN(Number(lime)) ? Number(lime) : null,
      silica: silica !== null && silica !== undefined && String(silica).trim() !== '' && !isNaN(Number(silica)) ? Number(silica) : null,
      alumina: alumina !== null && alumina !== undefined && String(alumina).trim() !== '' && !isNaN(Number(alumina)) ? Number(alumina) : null,
      iron: iron !== null && iron !== undefined && String(iron).trim() !== '' && !isNaN(Number(iron)) ? Number(iron) : null,
      magnesia: magnesia !== null && magnesia !== undefined && String(magnesia).trim() !== '' && !isNaN(Number(magnesia)) ? Number(magnesia) : null,
      chloride: chloride !== null && chloride !== undefined && String(chloride).trim() !== '' && !isNaN(Number(chloride)) ? Number(chloride) : null,
      notes,
    };

    const isSubmitting = intent === 'submit';
    if (isSubmitting) {
      const validation = validateLabRecordForSubmission({
        ...baseInsert,
        k2o: k2oNum,
        na2o: na2oNum,
        free_lime: freeLimeNum,
      });
      if (!validation.valid) {
        return NextResponse.json({ success: false, error: validation.error }, { status: 400 });
      }
    }

    const nowIso = new Date().toISOString();
    const workflowFields = isSubmitting
      ? {
        workflow_status: 'pending_technical_review',
        revision_number: 1,
        submitted_by_id: actorId,
        submitted_by_name: actorName,
        submitted_at: nowIso,
      }
      : {
        workflow_status: 'draft',
        revision_number: 1,
      };

    let { data, error } = await supabase
      .from('laboratory_records')
      .insert([
        {
          ...baseInsert,
          k2o: k2oNum,
          na2o: na2oNum,
          na2o_eq: na2oEqNum,
          free_lime: freeLimeNum,
          cv: cvNum,
          lv: lvNum,
          ...workflowFields,
        },
      ])
      .select()
      .single();

    // Fallback if Step 4 or daily_sheet columns haven't been migrated yet
    if (
      error &&
      (error.code === '42703' ||
        error.message?.includes('workflow_status') ||
        error.message?.includes('k2o') ||
        error.message?.includes('na2o') ||
        error.message?.includes('free_lime'))
    ) {
      const alkaliTag =
        k2oNum !== null || na2oNum !== null
          ? `[Alkalis: ${k2oNum !== null ? `K2O=${k2oNum}%` : ''}${k2oNum !== null && na2oNum !== null ? ', ' : ''}${na2oNum !== null ? `Na2O=${na2oNum}%` : ''}]`
          : '';
      const fallbackNotes = alkaliTag ? (notes ? `${alkaliTag} ${notes}` : alkaliTag) : notes;
      const retry = await supabase
        .from('laboratory_records')
        .insert([{ ...baseInsert, notes: fallbackNotes }])
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      if (error.code === 'PGRST205' || error.message?.includes('schema cache')) {
        return NextResponse.json(
          {
            success: false,
            error:
              "Supabase table 'public.laboratory_records' is not created yet. Please execute supabase/create_laboratory_records.sql in the Supabase SQL Editor.",
          },
          { status: 500 }
        );
      }
      console.error('Insert record error:', error);
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    // Assign deterministic application_ref if Step 4 columns exist
    if (data?.id && !data.application_ref && 'workflow_status' in data) {
      const appRef = generateApplicationRef(data.id);
      const { data: updatedRef } = await supabase
        .from('laboratory_records')
        .update({ application_ref: appRef })
        .eq('id', data.id)
        .select()
        .single();
      if (updatedRef) data = updatedRef;
    }

    // Record approval event + immutable audit log
    if (data?.id) {
      const appRef = data.application_ref || generateApplicationRef(data.id);
      await supabase
        .from('laboratory_approval_events')
        .insert([
          {
            record_id: data.id,
            application_ref: appRef,
            sample_id: data.sample_id,
            revision_number: data.revision_number || 1,
            event_type: isSubmitting ? 'SUBMITTED' : 'DRAFT_CREATED',
            actor_id: actorId,
            actor_name: actorName,
            actor_role: auth.role,
            previous_status: isSubmitting ? 'draft' : null,
            new_status: isSubmitting ? 'pending_technical_review' : 'draft',
            remarks: isSubmitting ? 'Submitted for technical review' : 'Saved as laboratory draft',
            snapshot: data,
          },
        ])
        .then(() => undefined, () => undefined);

      await insertAuditLog({
        supabase,
        recordId: data.id,
        sampleId: data.sample_id,
        action: isSubmitting ? 'RECORD_SUBMITTED' : 'DRAFT_CREATED',
        actorRole: auth.role,
        changedById: actorId,
        changedByName: actorName,
        changedByEmail: actorEmail,
        oldValues: null,
        newValues: data,
        changedFields: null,
        reason: isSubmitting
          ? 'Laboratory record created and submitted for Technical Manager review'
          : 'Laboratory draft saved',
      });
    }

    return NextResponse.json({ success: true, record: data });
  } catch (err: any) {
    console.error('POST /api/records error:', err);
    return NextResponse.json({ success: false, error: err.message || 'Internal server error' }, { status: 500 });
  }
}

// PUT /api/records - Update an existing draft or returned laboratory record (Tester owner only)
export async function PUT(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['tester']);
    if (!auth.ok) return auth.response;

    const actorId = auth.session.sub;
    const actorName = auth.session.fullName || 'QA Tester';
    const actorEmail = auth.session.email || null;

    const body = await request.json();
    const {
      id,
      reason,
      intent = 'save',
      ...updates
    } = body;

    if (!id) {
      return NextResponse.json({ success: false, error: 'Record ID is required' }, { status: 400 });
    }

    if (!reason || typeof reason !== 'string' || reason.trim().length < 3) {
      return NextResponse.json(
        {
          success: false,
          error: 'NABL ISO/IEC 17025 Clause 7.5: A valid "Reason for Change" (min 3 characters) is mandatory for modifying laboratory test data.',
        },
        { status: 400 }
      );
    }

    const supabase = getSupabase();

    // 1. Fetch existing record BEFORE updating to verify ownership & workflow lock state
    const { data: existingRecord, error: fetchError } = await supabase
      .from('laboratory_records')
      .select('*')
      .eq('id', id)
      .single();

    if (fetchError || !existingRecord || existingRecord.is_deleted === true) {
      return NextResponse.json(
        { success: false, error: 'Original laboratory record not found.' },
        { status: 404 }
      );
    }

    const permission = canEditOrDeleteLabRecord(existingRecord, actorId, auth.role, 'edit');
    if (!permission.allowed) {
      return NextResponse.json(
        { success: false, error: permission.error },
        { status: permission.status }
      );
    }

    const currentStatus = normalizeWorkflowStatus(existingRecord);
    const currentRevision = Number(existingRecord.revision_number ?? 1);

    const k2oVal = updates.k2o !== null && updates.k2o !== undefined && String(updates.k2o) !== '' && !isNaN(Number(updates.k2o)) ? Number(updates.k2o) : null;
    const na2oVal = updates.na2o !== null && updates.na2o !== undefined && String(updates.na2o) !== '' && !isNaN(Number(updates.na2o)) ? Number(updates.na2o) : null;
    const na2oEqVal = calculateEquivalentAlkali(na2oVal, k2oVal);

    const baseUpdate = {
      test_date: updates.test_date ?? existingRecord.test_date,
      category: updates.category ?? existingRecord.category,
      sample_id: updates.sample_id ?? existingRecord.sample_id,
      shift: updates.shift ?? existingRecord.shift,
      loi: updates.loi !== null && updates.loi !== undefined && String(updates.loi) !== '' && !isNaN(Number(updates.loi)) ? Number(updates.loi) : null,
      ir: updates.ir !== null && updates.ir !== undefined && String(updates.ir) !== '' && !isNaN(Number(updates.ir)) ? Number(updates.ir) : null,
      so3: updates.so3 !== null && updates.so3 !== undefined && String(updates.so3) !== '' && !isNaN(Number(updates.so3)) ? Number(updates.so3) : null,
      lime: updates.lime !== null && updates.lime !== undefined && String(updates.lime) !== '' && !isNaN(Number(updates.lime)) ? Number(updates.lime) : null,
      silica: updates.silica !== null && updates.silica !== undefined && String(updates.silica) !== '' && !isNaN(Number(updates.silica)) ? Number(updates.silica) : null,
      alumina: updates.alumina !== null && updates.alumina !== undefined && String(updates.alumina) !== '' && !isNaN(Number(updates.alumina)) ? Number(updates.alumina) : null,
      iron: updates.iron !== null && updates.iron !== undefined && String(updates.iron) !== '' && !isNaN(Number(updates.iron)) ? Number(updates.iron) : null,
      magnesia: updates.magnesia !== null && updates.magnesia !== undefined && String(updates.magnesia) !== '' && !isNaN(Number(updates.magnesia)) ? Number(updates.magnesia) : null,
      chloride: updates.chloride !== null && updates.chloride !== undefined && String(updates.chloride) !== '' && !isNaN(Number(updates.chloride)) ? Number(updates.chloride) : null,
      notes: updates.notes !== undefined ? updates.notes : existingRecord.notes,
      updated_at: new Date().toISOString(),
    };

    const freeLimeVal = updates.free_lime !== null && updates.free_lime !== undefined && String(updates.free_lime) !== '' && !isNaN(Number(updates.free_lime)) ? Number(updates.free_lime) : null;

    const shouldTransitionToReview =
      (currentStatus === 'draft' && intent === 'submit') ||
      (currentStatus === 'returned_for_correction' && (intent === 'resubmit' || intent === 'submit'));

    if (shouldTransitionToReview) {
      const check = validateLabRecordForSubmission({
        ...baseUpdate,
        k2o: k2oVal,
        na2o: na2oVal,
        free_lime: freeLimeVal,
      });
      if (!check.valid) {
        return NextResponse.json({ success: false, error: check.error }, { status: 400 });
      }
    }

    const nowIso = new Date().toISOString();
    const isResubmit = currentStatus === 'returned_for_correction' && shouldTransitionToReview;
    const nextRevision = isResubmit ? currentRevision + 1 : currentRevision;
    const nextStatus = shouldTransitionToReview ? 'pending_technical_review' : currentStatus;
    const appRef = existingRecord.application_ref || generateApplicationRef(existingRecord.id);

    const workflowUpdate = shouldTransitionToReview
      ? {
        workflow_status: nextStatus,
        revision_number: nextRevision,
        application_ref: appRef,
        submitted_by_id: actorId,
        submitted_by_name: actorName,
        submitted_at: nowIso,
        ...(isResubmit
          ? {
            defect_details: null,
            tech_reviewed_by_id: null,
            tech_reviewed_by_name: null,
            tech_reviewed_at: null,
            tech_remarks: null,
            qa_reviewed_by_id: null,
            qa_reviewed_by_name: null,
            qa_reviewed_at: null,
            qa_remarks: null,
          }
          : {}),
        tech_approved_revision: null,
        qa_approved_revision: null,
      }
      : {
        // If measurements were edited on a returned record, clear prior approvals
        tech_approved_revision: null,
        qa_approved_revision: null,
      };

    const fullUpdatePayload = {
      ...baseUpdate,
      k2o: k2oVal,
      na2o: na2oVal,
      na2o_eq: na2oEqVal,
      free_lime: freeLimeVal,
      ...workflowUpdate,
    };

    // Compute field-level diff
    const changedFields = computeRecordDiff(existingRecord, fullUpdatePayload);

    // Atomic status-guarded update prevents concurrent overwrites after submission or approval
    let { data, error } = await supabase
      .from('laboratory_records')
      .update(fullUpdatePayload)
      .eq('id', id)
      .eq('user_id', actorId)
      .eq('is_locked', false)
      .in('workflow_status', ['draft', 'returned_for_correction'])
      .select()
      .maybeSingle();

    if (error && (error.code === '42703' || error.code === 'PGRST204') && error.message?.includes('defect_details')) {
      const { defect_details: _ignoredDefect, ...withoutDefectDetails } = fullUpdatePayload as Record<string, any>;
      const retryDefect = await supabase
        .from('laboratory_records')
        .update(withoutDefectDetails)
        .eq('id', id)
        .eq('user_id', actorId)
        .eq('is_locked', false)
        .in('workflow_status', ['draft', 'returned_for_correction'])
        .select()
        .maybeSingle();
      data = retryDefect.data;
      error = retryDefect.error;
    } else if (error && (error.code === '42703' || error.message?.includes('k2o') || error.message?.includes('na2o') || error.message?.includes('free_lime'))) {
      const retry = await supabase
        .from('laboratory_records')
        .update(baseUpdate)
        .eq('id', id)
        .eq('user_id', actorId)
        .select()
        .maybeSingle();
      data = retry.data;
      error = retry.error;
    }

    if (error) {
      console.error('Update record error:', error);
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    if (!data) {
      return NextResponse.json(
        {
          success: false,
          code: 'CONFLICT_STATUS',
          error: 'Record was concurrently submitted, approved, or locked and can no longer be modified.',
        },
        { status: 409 }
      );
    }

    // Record approval event
    const eventType = isResubmit
      ? 'RESUBMITTED'
      : shouldTransitionToReview
        ? 'SUBMITTED'
        : currentStatus === 'returned_for_correction'
          ? 'CORRECTED'
          : 'DRAFT_UPDATED';

    await supabase
      .from('laboratory_approval_events')
      .insert([
        {
          record_id: id,
          application_ref: appRef,
          sample_id: data?.sample_id || existingRecord.sample_id,
          revision_number: nextRevision,
          event_type: eventType,
          actor_id: actorId,
          actor_name: actorName,
          actor_role: auth.role,
          previous_status: currentStatus,
          new_status: nextStatus,
          remarks: reason.trim(),
          snapshot: data,
        },
      ])
      .then(() => undefined, () => undefined);

    // 2. Write immutable audit log
    await insertAuditLog({
      supabase,
      recordId: id,
      sampleId: data?.sample_id || existingRecord.sample_id,
      action: isResubmit ? 'RECORD_RESUBMITTED' : shouldTransitionToReview ? 'RECORD_SUBMITTED' : currentStatus === 'returned_for_correction' ? 'RECORD_CORRECTED' : 'UPDATE',
      actorRole: auth.role,
      changedById: actorId,
      changedByName: actorName,
      changedByEmail: actorEmail,
      oldValues: existingRecord,
      newValues: data,
      changedFields,
      reason: reason.trim(),
    });

    return NextResponse.json({ success: true, record: data, changedFieldsCount: changedFields.length });
  } catch (err: any) {
    console.error('PUT /api/records error:', err);
    return NextResponse.json({ success: false, error: err.message || 'Internal server error' }, { status: 500 });
  }
}

// DELETE /api/records - Soft-delete / archive an unsubmitted Draft record (Tester owner only)
export async function DELETE(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['tester']);
    if (!auth.ok) return auth.response;

    const actorId = auth.session.sub;
    const actorName = auth.session.fullName || 'QA Tester';
    const actorEmail = auth.session.email || null;

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    let reason = searchParams.get('reason') || '';

    // Also allow JSON body parameters for DELETE
    try {
      const bodyText = await request.text();
      if (bodyText) {
        const body = JSON.parse(bodyText);
        if (body.reason) reason = body.reason;
      }
    } catch { }

    if (!id) {
      return NextResponse.json({ success: false, error: 'Record ID is required' }, { status: 400 });
    }

    if (!reason || reason.trim().length < 3) {
      return NextResponse.json(
        {
          success: false,
          error: 'NABL ISO/IEC 17025 Clause 7.5: A valid "Reason for Deletion" (min 3 characters) is mandatory.',
        },
        { status: 400 }
      );
    }

    const supabase = getSupabase();

    // 1. Fetch existing record BEFORE deletion to verify ownership & lock state
    const { data: existingRecord, error: fetchError } = await supabase
      .from('laboratory_records')
      .select('*')
      .eq('id', id)
      .single();

    if (fetchError || !existingRecord || existingRecord.is_deleted === true) {
      return NextResponse.json(
        { success: false, error: 'Laboratory record not found.' },
        { status: 404 }
      );
    }

    const permission = canEditOrDeleteLabRecord(existingRecord, actorId, auth.role, 'delete');
    if (!permission.allowed) {
      return NextResponse.json(
        { success: false, error: permission.error },
        { status: permission.status }
      );
    }

    // 2. Write immutable DELETE audit log first
    await insertAuditLog({
      supabase,
      recordId: id,
      sampleId: existingRecord.sample_id,
      action: 'DELETE',
      actorRole: auth.role,
      changedById: actorId,
      changedByName: actorName,
      changedByEmail: actorEmail,
      oldValues: existingRecord,
      newValues: null,
      changedFields: null,
      reason: reason.trim(),
    });

    // 3. Perform Soft Delete if is_deleted column exists, otherwise fall back cleanly
    const { error: softDeleteError } = await supabase
      .from('laboratory_records')
      .update({
        is_deleted: true,
        deleted_at: new Date().toISOString(),
        deleted_by: actorName,
        delete_reason: reason.trim(),
      })
      .eq('id', id)
      .eq('user_id', actorId);

    if (softDeleteError) {
      if (softDeleteError.message?.includes('is_deleted') || softDeleteError.code === '42703') {
        const { error: hardDeleteError } = await supabase
          .from('laboratory_records')
          .delete()
          .eq('id', id)
          .eq('user_id', actorId);

        if (hardDeleteError) {
          console.error('Delete record error:', hardDeleteError);
          return NextResponse.json({ success: false, error: hardDeleteError.message }, { status: 500 });
        }
      } else {
        console.error('Soft delete error:', softDeleteError);
        return NextResponse.json({ success: false, error: softDeleteError.message }, { status: 500 });
      }
    }

    return NextResponse.json({ success: true, message: 'Draft record archived and logged in NABL audit trail.' });
  } catch (err: any) {
    console.error('DELETE /api/records error:', err);
    return NextResponse.json({ success: false, error: err.message || 'Internal server error' }, { status: 500 });
  }
}

