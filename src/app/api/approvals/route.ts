import { createClient } from '@supabase/supabase-js';
import { requireActiveUserSession } from '@/lib/auth/session';
import { noStoreJson } from '@/lib/auth/adminGuard';
import { calculateEquivalentAlkali } from '@/lib/laboratory/exportService';
import { resolveLiveUserNamesByIds, UNASSIGNED_FULL_NAME_LABEL } from '@/lib/auth/userNameHelper';
import {
  buildPaginationMeta,
  decodeCursor,
  encodeCursor,
  parsePaginationParams,
} from '@/lib/api/pagination';
import {
  computeApprovalCounts,
  computeHistoricalMetrics,
  normalizeWorkflowStatus,
} from '@/lib/laboratory/approvalWorkflow';

export const dynamic = 'force-dynamic';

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

// GET /api/approvals - Retrieve role-scoped approval records, pending counters, or a specific record's approval history
export async function GET(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['tester', 'technical_manager', 'qa_manager']);
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const recordId = searchParams.get('recordId');
    const summaryOnly = searchParams.get('summaryOnly') === 'true';
    const statusFilter = searchParams.get('status');
    const search = searchParams.get('search')?.trim() || '';

    const supabase = getSupabase();
    const isManager = auth.role === 'technical_manager' || auth.role === 'qa_manager';

    // Single-record detail + chronological approval timeline
    if (recordId) {
      let recQuery = supabase.from('laboratory_records').select('*').eq('id', recordId);
      if (!isManager) {
        recQuery = recQuery.eq('user_id', auth.session.sub);
      }
      const { data: rec, error: recError } = await recQuery.maybeSingle();

      if (recError || !rec || rec.is_deleted === true) {
        return noStoreJson({ success: false, error: 'Laboratory record not found or unauthorized.' }, { status: 404 });
      }

      const wfStatus = normalizeWorkflowStatus(rec);
      if (isManager && wfStatus === 'draft' && rec.user_id !== auth.session.sub) {
        return noStoreJson({ success: false, error: 'Unsubmitted drafts are private to the owning Tester.' }, { status: 403 });
      }

      const { data: events, error: evtErr } = await supabase
        .from('laboratory_approval_events')
        .select('*')
        .eq('record_id', recordId)
        .order('created_at', { ascending: true });

      const liveNames = await resolveLiveUserNamesByIds(supabase, [
        rec.submitted_by_id || rec.user_id,
        rec.tech_reviewed_by_id,
        rec.qa_reviewed_by_id,
      ]);
      const submitterId = rec.submitted_by_id || rec.user_id;
      const enrichedRec = {
        ...rec,
        workflow_status: wfStatus,
        submitted_by_name:
          submitterId && liveNames.has(String(submitterId))
            ? liveNames.get(String(submitterId)) || UNASSIGNED_FULL_NAME_LABEL
            : rec.submitted_by_name,
        tech_reviewed_by_name:
          rec.tech_reviewed_by_id && liveNames.has(String(rec.tech_reviewed_by_id))
            ? liveNames.get(String(rec.tech_reviewed_by_id)) || UNASSIGNED_FULL_NAME_LABEL
            : rec.tech_reviewed_by_name,
        qa_reviewed_by_name:
          rec.qa_reviewed_by_id && liveNames.has(String(rec.qa_reviewed_by_id))
            ? liveNames.get(String(rec.qa_reviewed_by_id)) || UNASSIGNED_FULL_NAME_LABEL
            : rec.qa_reviewed_by_name,
      };

      return noStoreJson({
        success: true,
        record: enrichedRec,
        events: evtErr ? [] : events || [],
      });
    }

    // Lightweight summary counters (batched 1,000-row scans so counts remain accurate > 1,000 rows)
    const fetchAllSummaryRows = async () => {
      const rows: any[] = [];
      const batchSize = 1000;
      for (let offset = 0; offset < 50000; offset += batchSize) {
        let q = supabase
          .from('laboratory_records')
          .select('id, user_id, workflow_status, is_deleted, submitted_at')
          .not('is_deleted', 'is', true)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .range(offset, offset + batchSize - 1);
        if (!isManager) {
          q = q.eq('user_id', auth.session.sub);
        }
        const { data: batch, error: bErr } = await q;
        if (bErr) return { data: null, error: bErr };
        rows.push(...(batch || []));
        if (!batch || batch.length < batchSize) break;
      }
      return { data: rows, error: null };
    };

    const { data: summaryRaw, error: sumErr } = await fetchAllSummaryRows();
    if (sumErr) {
      if (sumErr.code === 'PGRST205' || sumErr.message?.includes('schema cache')) {
        return noStoreJson({
          success: true,
          records: [],
          counts: computeApprovalCounts([], auth.role),
          pagination: buildPaginationMeta(1, 25, 0, null),
          tableMissing: true,
        });
      }
      console.error('GET /api/approvals summary error:', sumErr);
      return noStoreJson({ success: false, error: sumErr.message }, { status: 500 });
    }

    const summaryRecords = (summaryRaw || [])
      .map((r: any) => ({ ...r, workflow_status: normalizeWorkflowStatus(r) }))
      .filter((r: any) =>
        isManager ? r.workflow_status !== 'draft' && r.workflow_status !== 'legacy' : r.workflow_status !== 'legacy'
      );

    const counts = computeApprovalCounts(summaryRecords, auth.role);
    const authorizedIds = new Set<string>(summaryRecords.map((r: any) => String(r.id)));
    let historicalReturnedIds = new Set<string>();
    let historicalTechApprovedIds = new Set<string>();

    if (authorizedIds.size > 0) {
      const allAuthIds = Array.from(authorizedIds);
      const evtRows: any[] = [];
      for (let i = 0; i < allAuthIds.length; i += 200) {
        const chunk = allAuthIds.slice(i, i + 200);
        const { data: chunkEvts, error: evtErr } = await supabase
          .from('laboratory_approval_events')
          .select('record_id, revision_number, event_type')
          .in('record_id', chunk);
        if (!evtErr && Array.isArray(chunkEvts)) {
          evtRows.push(...chunkEvts);
        }
      }
      const hist = computeHistoricalMetrics(authorizedIds, evtRows);
      counts.historical_returns = hist.historical_returns;
      counts.historical_tech_reviewed = hist.historical_tech_reviewed;
      counts.total_revisions_submitted = hist.total_revisions_submitted;
      historicalReturnedIds = hist.returnedRecordIds;
      historicalTechApprovedIds = hist.techApprovedRecordIds;
    }

    if (summaryOnly) {
      return noStoreJson({ success: true, counts });
    }

    // Server-side paginated query (default pageSize = 25, max = 100)
    const parsed = parsePaginationParams(searchParams, 25, 100);
    if (!parsed.ok) {
      return noStoreJson({ success: false, error: parsed.error }, { status: 400 });
    }
    const { page, pageSize, from, to, cursor } = parsed.params;

    const emptyPageResponse = () =>
      noStoreJson({
        success: true,
        records: [],
        counts,
        pagination: buildPaginationMeta(page, pageSize, 0, null),
      });

    let histFilterIds: string[] | null = null;
    if (statusFilter === 'historical_returns') {
      histFilterIds = Array.from(historicalReturnedIds);
      if (histFilterIds.length === 0) return emptyPageResponse();
    } else if (statusFilter === 'historical_tech_reviewed') {
      histFilterIds = Array.from(historicalTechApprovedIds);
      if (histFilterIds.length === 0) return emptyPageResponse();
    }

    let query = supabase
      .from('laboratory_records')
      .select('*', { count: 'exact' })
      .not('is_deleted', 'is', true)
      .neq('workflow_status', 'legacy')
      .order('updated_at', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false });

    if (!isManager) {
      query = query.eq('user_id', auth.session.sub);
    } else {
      query = query.neq('workflow_status', 'draft');
    }

    if (histFilterIds) {
      query = query.in('id', histFilterIds);
    } else if (statusFilter && statusFilter !== 'all') {
      query = query.eq('workflow_status', statusFilter);
    }

    if (search) {
      const safe = search.replace(/[,%*()]/g, ' ').trim();
      if (safe) {
        query = query.or(
          `application_ref.ilike.%${safe}%,sample_id.ilike.%${safe}%,category.ilike.%${safe}%,return_remarks.ilike.%${safe}%`
        );
      }
    }

    const decoded = decodeCursor<{ updated_at: string; created_at: string; id: string }>(cursor);
    if (decoded?.updated_at && decoded?.created_at && decoded?.id) {
      query = query
        .or(
          `updated_at.lt.${decoded.updated_at},and(updated_at.eq.${decoded.updated_at},created_at.lt.${decoded.created_at}),and(updated_at.eq.${decoded.updated_at},created_at.eq.${decoded.created_at},id.lt.${decoded.id})`
        )
        .limit(pageSize);
    } else {
      query = query.range(from, to);
    }

    const { data, count, error } = await query;
    if (error) {
      if (error.code === 'PGRST103') {
        return emptyPageResponse();
      }
      console.error('GET /api/approvals error:', error);
      return noStoreJson({ success: false, error: error.message }, { status: 500 });
    }

    const pageRecords = (data || []).map((r: any) => {
      const wfStatus = normalizeWorkflowStatus(r);
      const na2o_eq = r.na2o_eq ?? calculateEquivalentAlkali(r.na2o ?? null, r.k2o ?? null);
      return { ...r, na2o_eq, workflow_status: wfStatus };
    });

    // Fetch approval event metadata ONLY for the current page's <= 25 record IDs
    const pageIds = pageRecords.map((r: any) => String(r.id));
    if (pageIds.length > 0) {
      const { data: pageEvts } = await supabase
        .from('laboratory_approval_events')
        .select('record_id, revision_number, event_type')
        .in('record_id', pageIds);
      const pageHist = computeHistoricalMetrics(new Set(pageIds), pageEvts || []);
      for (const rec of pageRecords) {
        rec.has_historical_return = pageHist.returnedRecordIds.has(rec.id);
        rec.has_historical_tech_approved = pageHist.techApprovedRecordIds.has(rec.id);
        rec.historical_return_count = pageHist.returnCountByRecord[rec.id] || 0;
      }
    }

    const userIdsToResolve: Array<string | null | undefined> = [];
    for (const r of pageRecords) {
      userIdsToResolve.push(r.submitted_by_id || r.user_id, r.tech_reviewed_by_id, r.qa_reviewed_by_id);
    }
    const liveNames = await resolveLiveUserNamesByIds(supabase, userIdsToResolve);
    for (const r of pageRecords) {
      const submitterId = r.submitted_by_id || r.user_id;
      if (submitterId && liveNames.has(String(submitterId))) {
        r.submitted_by_name = liveNames.get(String(submitterId)) || UNASSIGNED_FULL_NAME_LABEL;
      }
      if (r.tech_reviewed_by_id && liveNames.has(String(r.tech_reviewed_by_id))) {
        r.tech_reviewed_by_name = liveNames.get(String(r.tech_reviewed_by_id)) || UNASSIGNED_FULL_NAME_LABEL;
      }
      if (r.qa_reviewed_by_id && liveNames.has(String(r.qa_reviewed_by_id))) {
        r.qa_reviewed_by_name = liveNames.get(String(r.qa_reviewed_by_id)) || UNASSIGNED_FULL_NAME_LABEL;
      }
    }

    const lastRow = pageRecords[pageRecords.length - 1];
    const nextCursor =
      lastRow && lastRow.updated_at && lastRow.created_at && lastRow.id
        ? encodeCursor({ updated_at: lastRow.updated_at, created_at: lastRow.created_at, id: lastRow.id })
        : null;

    return noStoreJson({
      success: true,
      records: pageRecords,
      counts,
      pagination: buildPaginationMeta(page, pageSize, count ?? pageRecords.length, nextCursor),
    });
  } catch (err: any) {
    console.error('GET /api/approvals exception:', err);
    return noStoreJson({ success: false, error: err.message || 'Internal server error' }, { status: 500 });
  }
}

