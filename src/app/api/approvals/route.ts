import { createClient } from '@supabase/supabase-js';
import { requireActiveUserSession } from '@/lib/auth/session';
import { noStoreJson } from '@/lib/auth/adminGuard';
import { calculateEquivalentAlkali } from '@/lib/laboratory/exportService';
import { resolveLiveUserNamesByIds, UNASSIGNED_FULL_NAME_LABEL } from '@/lib/auth/userNameHelper';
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

    // List view or lightweight summary counters
    let query = supabase
      .from('laboratory_records')
      .select(summaryOnly ? 'id, user_id, workflow_status, is_deleted, submitted_at' : '*')
      .order('updated_at', { ascending: false })
      .order('created_at', { ascending: false });

    if (!isManager) {
      query = query.eq('user_id', auth.session.sub);
    }

    const { data, error } = await query;

    if (error) {
      if (error.code === 'PGRST205' || error.message?.includes('schema cache')) {
        return noStoreJson({
          success: true,
          records: [],
          counts: computeApprovalCounts([], auth.role),
          tableMissing: true,
        });
      }
      console.error('GET /api/approvals error:', error);
      return noStoreJson({ success: false, error: error.message }, { status: 500 });
    }

    const activeRecords = (data || [])
      .filter((r: any) => r.is_deleted !== true)
      .map((r: any) => {
        const wfStatus = normalizeWorkflowStatus(r);
        if (summaryOnly) return { ...r, workflow_status: wfStatus };
        const na2o_eq = r.na2o_eq ?? calculateEquivalentAlkali(r.na2o ?? null, r.k2o ?? null);
        return { ...r, na2o_eq, workflow_status: wfStatus };
      })
      .filter((r: any) => {
        // Managers do not see other Testers' unsubmitted private drafts or legacy records in Approvals queue
        if (isManager) {
          return r.workflow_status !== 'draft' && r.workflow_status !== 'legacy';
        }
        // Tester's Submitted Applications tab excludes legacy pre-workflow records by default unless requested
        return r.workflow_status !== 'legacy';
      });

    const counts = computeApprovalCounts(activeRecords, auth.role);

    // Fetch lightweight historical approval event metadata for authorized records
    const authorizedIds = new Set<string>(activeRecords.map((r: any) => String(r.id)));
    if (authorizedIds.size > 0) {
      const { data: evtRows, error: evtErr } = await supabase
        .from('laboratory_approval_events')
        .select('record_id, revision_number, event_type')
        .in('record_id', Array.from(authorizedIds));

      if (!evtErr && Array.isArray(evtRows)) {
        const hist = computeHistoricalMetrics(authorizedIds, evtRows);
        counts.historical_returns = hist.historical_returns;
        counts.historical_tech_reviewed = hist.historical_tech_reviewed;
        counts.total_revisions_submitted = hist.total_revisions_submitted;

        if (!summaryOnly) {
          for (const rec of activeRecords) {
            rec.has_historical_return = hist.returnedRecordIds.has(rec.id);
            rec.has_historical_tech_approved = hist.techApprovedRecordIds.has(rec.id);
            rec.historical_return_count = hist.returnCountByRecord[rec.id] || 0;
          }
        }
      }
    }

    if (summaryOnly) {
      return noStoreJson({ success: true, counts });
    }

    const userIdsToResolve: Array<string | null | undefined> = [];
    for (const r of activeRecords) {
      userIdsToResolve.push(r.submitted_by_id || r.user_id, r.tech_reviewed_by_id, r.qa_reviewed_by_id);
    }
    const liveNames = await resolveLiveUserNamesByIds(supabase, userIdsToResolve);
    for (const r of activeRecords) {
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

    const filteredRecords =
      statusFilter && statusFilter !== 'all'
        ? activeRecords.filter((r: any) => {
            if (statusFilter === 'historical_returns') return r.has_historical_return === true;
            if (statusFilter === 'historical_tech_reviewed') return r.has_historical_tech_approved === true;
            return r.workflow_status === statusFilter;
          })
        : activeRecords;

    return noStoreJson({
      success: true,
      records: filteredRecords,
      counts,
    });
  } catch (err: any) {
    console.error('GET /api/approvals exception:', err);
    return noStoreJson({ success: false, error: err.message || 'Internal server error' }, { status: 500 });
  }
}

