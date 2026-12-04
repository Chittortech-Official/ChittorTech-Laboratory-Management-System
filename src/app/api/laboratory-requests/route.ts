import { createClient } from '@supabase/supabase-js';
import { requireActiveUserSession } from '@/lib/auth/session';
import { noStoreJson } from '@/lib/auth/adminGuard';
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
      };
      for (const r of reqRows || []) {
        if (r.status in counts) {
          counts[r.status as keyof typeof counts] += 1;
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

    // Fetch requests, samples, active testers, and staff competency in parallel
    const [reqRes, sampleRes, testersRes, compRes] = await Promise.all([
      supabase
        .from('laboratory_service_requests')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200),
      supabase
        .from('laboratory_request_samples')
        .select('*')
        .order('created_at', { ascending: true }),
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
      if (reqRes.error.code === 'PGRST205') {
        return noStoreJson({
          success: true,
          tableMissing: true,
          requests: [],
          testers: [],
          counts: { pending_review: 0, clarification_required: 0, approved: 0, assigned: 0, completed: 0, rejected: 0, my_assigned: 0 },
        });
      }
      return noStoreJson({ success: false, error: reqRes.error.message }, { status: 500 });
    }

    const samplesByReq = new Map<string, any[]>();
    for (const s of sampleRes.data || []) {
      const list = samplesByReq.get(s.request_id) || [];
      list.push(s);
      samplesByReq.set(s.request_id, list);
    }

    const requests = (reqRes.data || []).map((r: any) => ({
      ...r,
      samples: samplesByReq.get(r.id) || [],
    }));

    // Idempotent reconciliation: if an assigned request already has all samples completed
    // (e.g., transient RPC failure after final QA approval), safely retry completion check.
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
        }
      }
    }

    const counts = {
      pending_review: 0,
      clarification_required: 0,
      approved: 0,
      assigned: 0,
      completed: 0,
      rejected: 0,
      my_assigned: 0,
    };

    for (const r of requests) {
      if (r.status in counts) counts[r.status as keyof typeof counts] += 1;
      if (auth.role === 'tester') {
        const uid = auth.session.sub;
        counts.my_assigned += countTesterPendingAssignments(r.samples || [], uid);
      }
    }

    const competencyByName = new Map<string, string>();
    for (const c of compRes.data || []) {
      const key = String(c.staff_name || '').trim().toLowerCase();
      if (key) competencyByName.set(key, c.qualified_tests || 'Competent');
    }

    return noStoreJson({
      success: true,
      requests,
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

