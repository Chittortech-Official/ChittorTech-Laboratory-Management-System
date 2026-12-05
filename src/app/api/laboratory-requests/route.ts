import { createClient } from '@supabase/supabase-js';
import { requireActiveUserSession } from '@/lib/auth/session';
import { noStoreJson } from '@/lib/auth/adminGuard';
import { buildPaginationMeta, parsePaginationParams } from '@/lib/api/pagination';
import { insertAuditLog } from '@/lib/laboratory/auditHelper';
import { countTesterPendingAssignments } from '@/lib/laboratory/benchDataEngine';
import {
  CEMENT_PRODUCT_TYPES,
  computeBisWeekNumber,
  DEFAULT_CHITTORTECH_LAB_ADDRESS,
  generateServiceRequestNumber,
} from '@/lib/laboratory/serviceRequestConstants';

export const dynamic = 'force-dynamic';

function getSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
  if (!url || !key) throw new Error('Supabase environment variables missing');
  return createClient(url, key, { auth: { persistSession: false } });
}

// GET /api/laboratory-requests - Retrieve service requests, samples, pending counts, and active testers
export async function GET(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['tester', 'technical_manager', 'qa_manager']);
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const summaryOnly = searchParams.get('summaryOnly') === 'true';

    const supabase = getSupabase();

    if (summaryOnly) {
      const { data: reqRows, error: reqErr } = await supabase
        .from('laboratory_service_requests')
        .select('id, status');

      if (reqErr) {
        if (reqErr.code === 'PGRST205') {
          return noStoreJson({
            success: true,
            tableMissing: true,
            counts: { pending_review: 0, clarification_required: 0, approved: 0, assigned: 0, completed: 0, rejected: 0, my_assigned: 0 },
          });
        }
        return noStoreJson({ success: false, error: reqErr.message }, { status: 500 });
      }

      const counts = {
        pending_review: 0,
        clarification_required: 0,
        approved: 0,
        assigned: 0,
        completed: 0,
        rejected: 0,
        my_assigned: 0,
        returned_tests: 0,
      };
      for (const r of reqRows || []) {
        if (r.status in counts) {
          counts[r.status as keyof typeof counts] += 1;
        }
      }

      if (auth.role === 'technical_manager' || auth.role === 'qa_manager') {
        const { count: retSampleCount, error: retErr } = await supabase
          .from('laboratory_request_samples')
          .select('id', { count: 'exact', head: true })
          .or('chemical_testing_status.eq.returned,mechanical_testing_status.eq.returned');
        if (!retErr) {
          counts.returned_tests = retSampleCount || 0;
        }
      }

      if (auth.role === 'tester') {
        const uid = auth.session.sub;
        const { data: testerSamples, error: cntErr } = await supabase
          .from('laboratory_request_samples')
          .select('id, product_type, chemical_tests, mechanical_tests, chemical_tester_id, mechanical_tester_id, assigned_tester_id, chemical_testing_status, mechanical_testing_status')
          .or(`chemical_tester_id.eq.${uid},mechanical_tester_id.eq.${uid},assigned_tester_id.eq.${uid}`);
        if (cntErr && cntErr.code === '42703') {
          const fallback = await supabase
            .from('laboratory_request_samples')
            .select('id', { count: 'exact', head: true })
            .eq('assigned_tester_id', uid)
            .neq('allocation_status', 'completed');
          counts.my_assigned = fallback.count || 0;
        } else {
          counts.my_assigned = countTesterPendingAssignments(testerSamples || [], uid);
        }
      }

      return noStoreJson({ success: true, counts });
    }

    const parsed = parsePaginationParams(searchParams, 25, 100);
    if (!parsed.ok) {
      return noStoreJson({ success: false, error: parsed.error }, { status: 400 });
    }
    const { page, pageSize, from, to } = parsed.params;
    const statusParam = searchParams.get('status')?.trim() || '';
    const search = searchParams.get('search')?.trim() || '';
    const scope = searchParams.get('scope')?.trim() || '';

    const { data: allStatuses, error: statusErr } = await supabase
      .from('laboratory_service_requests')
      .select('id, status');

    if (statusErr) {
      if (statusErr.code === 'PGRST205') {
        return noStoreJson({
          success: true,
          tableMissing: true,
          requests: [],
          myAssignedRequests: [],
          testers: [],
          pagination: buildPaginationMeta(page, pageSize, 0),
          counts: { pending_review: 0, clarification_required: 0, approved: 0, assigned: 0, completed: 0, rejected: 0, my_assigned: 0 },
        });
      }
      return noStoreJson({ success: false, error: statusErr.message }, { status: 500 });
    }

    const counts = {
      pending_review: 0,
      clarification_required: 0,
      approved: 0,
      assigned: 0,
      completed: 0,
      rejected: 0,
      my_assigned: 0,
      returned_tests: 0,
    };
    for (const r of allStatuses || []) {
      if (r.status in counts) counts[r.status as keyof typeof counts] += 1;
    }

    let reqQuery = supabase
      .from('laboratory_service_requests')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to);

    if (statusParam && statusParam !== 'all') {
      if (statusParam === 'review_queue') {
        reqQuery = reqQuery.in('status', ['pending_review', 'clarification_required', 'approved']);
      } else if (statusParam === 'returned_tests' && (auth.role === 'technical_manager' || auth.role === 'qa_manager')) {
        const { data: retSamples } = await supabase
          .from('laboratory_request_samples')
          .select('request_id')
          .or('chemical_testing_status.eq.returned,mechanical_testing_status.eq.returned');
        const retReqIds = Array.from(new Set((retSamples || []).map((s: any) => s.request_id).filter(Boolean)));
        if (retReqIds.length === 0) {
          return noStoreJson({
            success: true,
            requests: [],
            myAssignedRequests: [],
            testers: [],
            pagination: buildPaginationMeta(page, pageSize, 0),
            counts,
          });
        }
        reqQuery = reqQuery.in('id', retReqIds);
      } else {
        reqQuery = reqQuery.eq('status', statusParam);
      }
    }

    if (search) {
      const safe = search.replace(/[,%*()]/g, ' ').trim();
      if (safe) {
        reqQuery = reqQuery.or(
          `request_number.ilike.%${safe}%,customer_name.ilike.%${safe}%,department.ilike.%${safe}%,created_by_name.ilike.%${safe}%`
        );
      }
    }

    const [reqRes, testersRes, compRes] = await Promise.all([
      reqQuery,
      supabase
        .from('user_role_assignments')
        .select('user_id, email, full_name, role, is_active')
        .eq('role', 'tester')
        .eq('is_active', true)
        .order('full_name', { ascending: true }),
      supabase
        .from('lab_staff_competency')
        .select('staff_name, qualified_tests, competency_status, valid_until')
        .eq('competency_status', 'Competent'),
    ]);

    if (reqRes.error) {
      if (reqRes.error.code === 'PGRST103') {
        return noStoreJson({
          success: true,
          requests: [],
          myAssignedRequests: [],
          pagination: buildPaginationMeta(page, pageSize, reqRes.count ?? 0),
          testers: [],
          counts,
        });
      }
      return noStoreJson({ success: false, error: reqRes.error.message }, { status: 500 });
    }

    const pageRequests = reqRes.data || [];
    const pageReqIds = pageRequests.map((r: any) => r.id);

    // Fetch ONLY samples belonging to the current page of requests
    const samplesByReq = new Map<string, any[]>();
    const pageSampleIds: string[] = [];
    if (pageReqIds.length > 0) {
      const { data: pageSamples } = await supabase
        .from('laboratory_request_samples')
        .select('*')
        .in('request_id', pageReqIds)
        .order('created_at', { ascending: true });
      for (const s of pageSamples || []) {
        pageSampleIds.push(s.id);
        const list = samplesByReq.get(s.request_id) || [];
        list.push(s);
        samplesByReq.set(s.request_id, list);
      }
    }

    // Batched return/correction metadata enrichment for Technical Manager & QA Manager (zero N+1, excludes drafts)
    const isManager = auth.role === 'technical_manager' || auth.role === 'qa_manager';
    const recordSummaryBySampleCat = new Map<string, any>();
    if (isManager && pageSampleIds.length > 0) {
      const { data: linkedRecords } = await supabase
        .from('laboratory_records')
        .select(
          'id, request_sample_id, bench_form_type, workflow_status, revision_number, return_remarks, last_returned_by_name, last_returned_by_role, last_returned_at, resubmitted_at, updated_at'
        )
        .in('request_sample_id', pageSampleIds)
        .eq('is_deleted', false)
        .neq('workflow_status', 'draft')
        .order('updated_at', { ascending: false });

      for (const rec of linkedRecords || []) {
        if (!rec.request_sample_id || !rec.bench_form_type) continue;
        const key = `${rec.request_sample_id}:${rec.bench_form_type}`;
        if (!recordSummaryBySampleCat.has(key)) {
          recordSummaryBySampleCat.set(key, {
            record_id: rec.id,
            bench_form_type: rec.bench_form_type,
            workflow_status: rec.workflow_status,
            revision_number: rec.revision_number ?? 1,
            return_remarks: rec.return_remarks || null,
            last_returned_by_name: rec.last_returned_by_name || null,
            last_returned_by_role: rec.last_returned_by_role || null,
            last_returned_at: rec.last_returned_at || null,
            resubmitted_at: rec.resubmitted_at || null,
          });
        }
      }
    }

    if (isManager) {
      const { count: retSampleCount } = await supabase
        .from('laboratory_request_samples')
        .select('id', { count: 'exact', head: true })
        .or('chemical_testing_status.eq.returned,mechanical_testing_status.eq.returned');
      counts.returned_tests = retSampleCount || 0;
    }

    const requests = pageRequests.map((r: any) => ({
      ...r,
      samples: (samplesByReq.get(r.id) || []).map((s: any) =>
        isManager
          ? {
              ...s,
              chemical_record_summary: recordSummaryBySampleCat.get(`${s.id}:chemical`) || null,
              mechanical_record_summary: recordSummaryBySampleCat.get(`${s.id}:mechanical`) || null,
            }
          : s
      ),
    }));

    // Database-level filtered My Assigned Work for Testers (never hidden by All Requests pagination)
    let myAssignedRequests: any[] = [];
    if (auth.role === 'tester') {
      const uid = auth.session.sub;
      const { data: mySamples } = await supabase
        .from('laboratory_request_samples')
        .select('*')
        .or(`chemical_tester_id.eq.${uid},mechanical_tester_id.eq.${uid},assigned_tester_id.eq.${uid}`)
        .order('created_at', { ascending: true });

      const assignedSamples = mySamples || [];
      counts.my_assigned = countTesterPendingAssignments(assignedSamples, uid);

      const myReqIds = Array.from(new Set(assignedSamples.map((s: any) => s.request_id)));
      if (myReqIds.length > 0) {
        const { data: parentReqs } = await supabase
          .from('laboratory_service_requests')
          .select('*')
          .in('id', myReqIds)
          .order('created_at', { ascending: false });

        const mySamplesByReq = new Map<string, any[]>();
        for (const s of assignedSamples) {
          const list = mySamplesByReq.get(s.request_id) || [];
          list.push(s);
          mySamplesByReq.set(s.request_id, list);
        }
        myAssignedRequests = (parentReqs || []).map((r: any) => ({
          ...r,
          samples: mySamplesByReq.get(r.id) || [],
        }));
      }
    }

    // Idempotent reconciliation only for completed-sample assigned requests on this page
    for (const r of requests) {
      if (
        r.status === 'assigned' &&
        Array.isArray(r.samples) &&
        r.samples.length > 0 &&
        r.samples.every((s: any) => s.allocation_status === 'completed')
      ) {
        const { data: compRes, error: compErr } = await supabase.rpc('ct_try_complete_service_request', {
          p_request_id: r.id,
        });
        if (!compErr && compRes?.completed) {
          r.status = 'completed';
          counts.assigned = Math.max(0, counts.assigned - 1);
          counts.completed += 1;
        }
      }
    }

    const competencyByName = new Map<string, string>();
    for (const c of compRes.data || []) {
      const key = String(c.staff_name || '').trim().toLowerCase();
      if (key) competencyByName.set(key, c.qualified_tests || 'Competent');
    }

    return noStoreJson({
      success: true,
      requests: scope === 'my_assigned' ? myAssignedRequests : requests,
      myAssignedRequests,
      pagination: buildPaginationMeta(page, pageSize, reqRes.count ?? requests.length),
      testers: (testersRes.data || []).map((t: any) => {
        const fullName = t.full_name || t.email?.split('@')[0] || 'Tester';
        const compTests = competencyByName.get(fullName.trim().toLowerCase()) || null;
        return {
          user_id: t.user_id,
          full_name: fullName,
          email: t.email,
          qualified_tests: compTests,
        };
      }),
      counts,
    });
  } catch (err: any) {
    console.error('GET /api/laboratory-requests error:', err);
    return noStoreJson({ success: false, error: err?.message || 'Internal server error' }, { status: 500 });
  }
}

// POST /api/laboratory-requests - Create a new Test Request + Samples atomically
export async function POST(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['tester']);
    if (!auth.ok) return auth.response;

    const body = await request.json().catch(() => ({}));
    const requestDate = String(body?.request_date || '').trim();
    const customerName = String(body?.customer_name || '').trim();
    const department = String(body?.department || '').trim();
    const requesterType = body?.requester_type === 'external' ? 'external' : 'internal';
    const labAddress = String(body?.lab_address || DEFAULT_CHITTORTECH_LAB_ADDRESS).trim();
    const sampleDetails = String(body?.sample_details || 'Weekly Dispatch Sample').trim();
    const samples = Array.isArray(body?.samples) ? body.samples : [];

    if (!requestDate || !customerName || !department) {
      return noStoreJson(
        { success: false, error: 'Date of Test Request, Customer / Requester Name, and Department are mandatory.' },
        { status: 400 }
      );
    }

    if (samples.length === 0) {
      return noStoreJson(
        { success: false, error: 'Please add at least one product sample with requested testing parameters.' },
        { status: 400 }
      );
    }

    const validProductSet = new Set<string>(CEMENT_PRODUCT_TYPES);
    const normalizedSamples: any[] = [];
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      if (!validProductSet.has(String(s?.product_type || ''))) {
        return noStoreJson(
          { success: false, error: `Sample ${i + 1}: Invalid product type.` },
          { status: 400 }
        );
      }
      const mech = Array.isArray(s?.mechanical_tests) ? s.mechanical_tests.filter((x: any) => typeof x === 'string') : [];
      const chem = Array.isArray(s?.chemical_tests) ? s.chemical_tests.filter((x: any) => typeof x === 'string') : [];
      if (mech.length === 0 && chem.length === 0) {
        return noStoreJson(
          { success: false, error: `Sample ${i + 1} (${s.product_type}): Select at least one Mechanical or Chemical test.` },
          { status: 400 }
        );
      }
      normalizedSamples.push({
        product_type: s.product_type,
        sample_lab_id: s.sample_lab_id ? String(s.sample_lab_id).trim() : null,
        sample_quantity_kg:
          s.sample_quantity_kg !== undefined && s.sample_quantity_kg !== null && String(s.sample_quantity_kg).trim() !== ''
            ? Number(s.sample_quantity_kg)
            : null,
        mechanical_tests: mech,
        chemical_tests: chem,
      });
    }

    const bisWeek =
      Number.isInteger(Number(body?.bis_week_number)) &&
        Number(body.bis_week_number) >= 1 &&
        Number(body.bis_week_number) <= 53
        ? Number(body.bis_week_number)
        : computeBisWeekNumber(requestDate);

    const requestNumber = generateServiceRequestNumber();
    const requestPayload = {
      request_number: requestNumber,
      request_date: requestDate,
      lab_address: labAddress,
      bis_week_number: bisWeek,
      requester_type: requesterType,
      customer_name: customerName,
      department,
      customer_contact: body?.customer_contact ? String(body.customer_contact).trim() : null,
      sample_details: sampleDetails,
      test_witness_required: Boolean(body?.test_witness_required),
      remnant_return_required: Boolean(body?.remnant_return_required),
      conformity_statement_required: Boolean(body?.conformity_statement_required),
      customer_acknowledgement: body?.customer_acknowledgement ? String(body.customer_acknowledgement).trim() : null,
      customer_ack_date: body?.customer_ack_date ? String(body.customer_ack_date).trim() : null,
      created_by_id: auth.session.sub,
      created_by_name: auth.session.fullName || 'QA User',
      created_by_role: auth.role,
    };

    const supabase = getSupabase();
    const { data: rpcRes, error: rpcErr } = await supabase.rpc('ct_create_laboratory_service_request', {
      p_request: requestPayload,
      p_samples: normalizedSamples,
    });

    if (rpcErr) {
      if (rpcErr.code === 'PGRST202' || rpcErr.message?.includes('ct_create_laboratory_service_request')) {
        return noStoreJson(
          {
            success: false,
            error:
              'Laboratory Requests migration has not been applied yet. Please execute supabase/laboratory_requests_migration.sql in Supabase SQL Editor.',
          },
          { status: 503 }
        );
      }
      console.error('POST /api/laboratory-requests RPC error:', rpcErr);
      return noStoreJson({ success: false, error: rpcErr.message }, { status: 500 });
    }

    if (!rpcRes?.ok) {
      return noStoreJson({ success: false, error: rpcRes?.error || 'Failed to create test request.' }, { status: 400 });
    }

    if (rpcRes.request?.id) {
      await insertAuditLog({
        supabase,
        recordId: rpcRes.request.id,
        sampleId: requestNumber,
        action: 'CREATE',
        actorRole: auth.role,
        changedById: auth.session.sub,
        changedByName: auth.session.fullName || 'QA User',
        changedByEmail: auth.session.email || null,
        oldValues: null,
        newValues: { request_number: requestNumber, customer_name: customerName, samples_count: normalizedSamples.length },
        reason: `Laboratory Service Request ${requestNumber} submitted (${requesterType})`,
      });
    }

    return noStoreJson({
      success: true,
      request: {
        ...rpcRes.request,
        samples: rpcRes.samples || [],
      },
    });
  } catch (err: any) {
    console.error('POST /api/laboratory-requests exception:', err);
    return noStoreJson({ success: false, error: err?.message || 'Internal server error' }, { status: 500 });
  }
}

