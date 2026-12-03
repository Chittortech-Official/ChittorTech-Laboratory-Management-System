import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { calculateEquivalentAlkali } from '@/lib/laboratory/exportService';
import { calculateBoguePhases, calculateCoalMetrics } from '@/lib/laboratory/bogueEngine';
import { insertAuditLog } from '@/lib/laboratory/auditHelper';
import { requireActiveUserSession } from '@/lib/auth/session';
import {
  canEditOrDeleteLabRecord,
  generateApplicationRef,
  normalizeWorkflowStatus,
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

function toNum(v: any): number | null {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(v);
  return isNaN(n) ? null : n;
}

// GET /api/daily-sheet?userId=...&date=YYYY-MM-DD
export async function GET(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['tester', 'technical_manager', 'qa_manager']);
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(request.url);
    const date = searchParams.get('date');
    const shift = searchParams.get('shift');

    if (!date) {
      return NextResponse.json({ success: false, error: 'date is required' }, { status: 400 });
    }

    const isManager = auth.role === 'technical_manager' || auth.role === 'qa_manager';
    const scopedUserId = isManager ? null : auth.session.sub;

    const supabase = getSupabase();

    let chemQuery = supabase.from('laboratory_records').select('*').eq('test_date', date);
    let mechQuery = supabase.from('mechanical_test_records').select('*').eq('test_date', date);
    let coalQuery = supabase.from('coal_test_records').select('*').eq('test_date', date);

    if (shift) {
      chemQuery = chemQuery.eq('shift', shift);
    }

    if (scopedUserId) {
      chemQuery = chemQuery.eq('user_id', scopedUserId);
      mechQuery = mechQuery.eq('user_id', scopedUserId);
      coalQuery = coalQuery.eq('user_id', scopedUserId);
    }

    const [chemRes, mechRes, coalRes] = await Promise.all([chemQuery, mechQuery, coalQuery]);

    return NextResponse.json({
      success: true,
      chemical: (chemRes.data || []).filter((r: any) => r.is_deleted !== true),
      mechanical: (mechRes.data || []).filter((r: any) => r.is_deleted !== true),
      coal: (coalRes.data || []).filter((r: any) => r.is_deleted !== true),
      mechanicalTableMissing: mechRes.error?.code === 'PGRST205',
      coalTableMissing: coalRes.error?.code === 'PGRST205',
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message || 'Internal server error' }, { status: 500 });
  }
}

// POST /api/daily-sheet - Save/Upsert entire daily sheet (Tester only; Draft or Submit for Technical Review)
export async function POST(request: Request) {
  try {
    const auth = await requireActiveUserSession(request, ['tester']);
    if (!auth.ok) return auth.response;

    const user_id = auth.session.sub;
    const changed_by_name = auth.session.fullName || 'QA Tester';
    const changed_by_email = auth.session.email || null;

    const body = await request.json();
    const {
      test_date,
      shift = 'General',
      intent = 'draft',
      chemicalEntries = [],
      mechanicalEntries = [],
      coalEntries = [],
    } = body;

    if (!test_date) {
      return NextResponse.json({ success: false, error: 'test_date is mandatory' }, { status: 400 });
    }

    const isSubmitting = intent === 'submit';
    const nowIso = new Date().toISOString();

    const supabase = getSupabase();
    let savedChemCount = 0;
    let savedMechCount = 0;
    let savedCoalCount = 0;
    const warnings: string[] = [];
    const chemIdByCategory: Record<string, string> = {};
    let primaryRecordId: string | null = null;

    // 1. Save / Upsert Chemical Analysis entries (by user_id + test_date + category)
    for (const entry of chemicalEntries) {
      const k2o = toNum(entry.k2o);
      const na2o = toNum(entry.na2o);
      const free_lime = toNum(entry.free_lime);
      const bogue = calculateBoguePhases({
        lime: toNum(entry.lime),
        silica: toNum(entry.silica),
        alumina: toNum(entry.alumina),
        iron: toNum(entry.iron),
        so3: toNum(entry.so3),
        magnesia: toNum(entry.magnesia),
        k2o,
        na2o,
        free_lime,
      });

      const basePayload = {
        user_id,
        test_date,
        category: entry.category,
        sample_id: (entry.sample_id || 'NA').trim() || 'NA',
        shift,
        loi: toNum(entry.loi),
        ir: toNum(entry.ir),
        so3: toNum(entry.so3),
        silica: toNum(entry.silica),
        alumina: toNum(entry.alumina),
        iron: toNum(entry.iron),
        lime: toNum(entry.lime),
        magnesia: toNum(entry.magnesia),
        chloride: toNum(entry.chloride),
        notes: entry.notes || null,
        updated_at: new Date().toISOString(),
      };

      const fullPayload = {
        ...basePayload,
        k2o,
        na2o,
        na2o_eq: calculateEquivalentAlkali(na2o, k2o),
        free_lime,
        cv: bogue.cv,
        lv: bogue.lv,
      };

      let existing: any = null;
      if (entry.record_id && typeof entry.record_id === 'string') {
        const { data: byId } = await supabase
          .from('laboratory_records')
          .select('*')
          .eq('id', entry.record_id)
          .eq('user_id', user_id);
        existing = (byId || []).find((r: any) => r.is_deleted !== true) || null;
      } else {
        const { data: byComposite } = await supabase
          .from('laboratory_records')
          .select('*')
          .eq('user_id', user_id)
          .eq('test_date', test_date)
          .eq('shift', shift)
          .eq('category', entry.category);
        const nonDeleted = (byComposite || []).filter((r: any) => r.is_deleted !== true);
        const incomingSampleId = String(entry.sample_id || 'NA').trim();
        existing =
          nonDeleted.find((r: any) => String(r.sample_id || 'NA').trim() === incomingSampleId) ||
          (incomingSampleId === 'NA' ? nonDeleted[0] : null) ||
          null;
      }

      if (existing) {
        const prevStatus = normalizeWorkflowStatus(existing);
        if (!entry.record_id && prevStatus === 'returned_for_correction') {
          const refLabel = existing.application_ref || existing.id.slice(0, 8);
          warnings.push(
            `${entry.category}: Returned application ${refLabel} already exists for sample "${basePayload.sample_id}". Open it from Dashboard > Pending Corrections to correct & resubmit, or use a different Sample ID.`
          );
          continue;
        }
        const perm = canEditOrDeleteLabRecord(existing, user_id, auth.role, 'edit');
        if (!perm.allowed) {
          warnings.push(`${entry.category}: ${perm.error}`);
          continue;
        }

        const prevRev = Number(existing.revision_number ?? 1);
        const isResubmit = prevStatus === 'returned_for_correction' && isSubmitting;
        const nextRev = isResubmit ? prevRev + 1 : prevRev;
        const nextStatus = isSubmitting ? 'pending_technical_review' : prevStatus;
        const appRef = existing.application_ref || generateApplicationRef(existing.id);

        const updatePayload = {
          ...fullPayload,
          ...(isSubmitting
            ? {
                workflow_status: nextStatus,
                revision_number: nextRev,
                application_ref: appRef,
                submitted_by_id: user_id,
                submitted_by_name: changed_by_name,
                submitted_at: nowIso,
                ...(isResubmit ? { defect_details: null } : {}),
                tech_approved_revision: null,
                qa_approved_revision: null,
              }
            : {
                tech_approved_revision: null,
                qa_approved_revision: null,
              }),
        };

        let { data, error } = await supabase
          .from('laboratory_records')
          .update(updatePayload)
          .eq('id', existing.id)
          .select()
          .single();

        if (error && (error.code === '42703' || error.code === 'PGRST204') && error.message?.includes('defect_details')) {
          const { defect_details: _ignoredDefect, ...withoutDefectDetails } = updatePayload as Record<string, any>;
          const retryDefect = await supabase
            .from('laboratory_records')
            .update(withoutDefectDetails)
            .eq('id', existing.id)
            .select()
            .single();
          data = retryDefect.data;
          error = retryDefect.error;
        } else if (error && error.code === '42703') {
          const retry = await supabase
            .from('laboratory_records')
            .update(basePayload)
            .eq('id', existing.id)
            .select()
            .single();
          data = retry.data;
          error = retry.error;
        }

        if (!error && data) {
          savedChemCount++;
          chemIdByCategory[entry.category] = data.id;
          if (!primaryRecordId) primaryRecordId = data.id;
          await supabase
            .from('laboratory_approval_events')
            .insert([
              {
                record_id: existing.id,
                application_ref: appRef,
                sample_id: data.sample_id,
                revision_number: nextRev,
                event_type: isResubmit ? 'RESUBMITTED' : isSubmitting ? 'SUBMITTED' : prevStatus === 'returned_for_correction' ? 'CORRECTED' : 'DRAFT_UPDATED',
                actor_id: user_id,
                actor_name: changed_by_name,
                actor_role: auth.role,
                previous_status: prevStatus,
                new_status: nextStatus,
                remarks: isSubmitting ? 'Submitted via Daily Testing Sheet' : 'Saved via Daily Testing Sheet',
                snapshot: data,
              },
            ])
            .then(() => undefined, () => undefined);

          await insertAuditLog({
            supabase,
            recordId: existing.id,
            sampleId: data.sample_id,
            action: isResubmit ? 'RECORD_RESUBMITTED' : isSubmitting ? 'RECORD_SUBMITTED' : 'UPDATE',
            actorRole: auth.role,
            changedById: user_id,
            changedByName: changed_by_name,
            changedByEmail: changed_by_email,
            oldValues: existing,
            newValues: data,
            reason: isSubmitting ? 'Submitted for technical review via Daily Testing Sheet' : 'Updated via Daily Testing Sheet',
          });
        }
      } else {
        const insertPayload = {
          ...fullPayload,
          workflow_status: isSubmitting ? 'pending_technical_review' : 'draft',
          revision_number: 1,
          ...(isSubmitting
            ? {
                submitted_by_id: user_id,
                submitted_by_name: changed_by_name,
                submitted_at: nowIso,
              }
            : {}),
        };

        let { data, error } = await supabase
          .from('laboratory_records')
          .insert([insertPayload])
          .select()
          .single();

        if (error && error.code === '42703') {
          const retry = await supabase
            .from('laboratory_records')
            .insert([basePayload])
            .select()
            .single();
          data = retry.data;
          error = retry.error;
        }

        if (!error && data) {
          savedChemCount++;
          chemIdByCategory[entry.category] = data.id;
          if (!primaryRecordId) primaryRecordId = data.id;
          const appRef = data.application_ref || generateApplicationRef(data.id);
          if (!data.application_ref && 'workflow_status' in data) {
            await supabase.from('laboratory_records').update({ application_ref: appRef }).eq('id', data.id);
          }

          await supabase
            .from('laboratory_approval_events')
            .insert([
              {
                record_id: data.id,
                application_ref: appRef,
                sample_id: data.sample_id,
                revision_number: 1,
                event_type: isSubmitting ? 'SUBMITTED' : 'DRAFT_CREATED',
                actor_id: user_id,
                actor_name: changed_by_name,
                actor_role: auth.role,
                previous_status: isSubmitting ? 'draft' : null,
                new_status: isSubmitting ? 'pending_technical_review' : 'draft',
                remarks: isSubmitting ? 'Submitted via Daily Testing Sheet' : 'Draft saved via Daily Testing Sheet',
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
            changedById: user_id,
            changedByName: changed_by_name,
            changedByEmail: changed_by_email,
            oldValues: null,
            newValues: data,
            reason: isSubmitting ? 'Submitted for technical review via Daily Testing Sheet' : 'Initial Daily Testing Sheet draft',
          });
        }
      }
    }

    // 2. Save / Upsert Mechanical Analysis entries
    for (const m of mechanicalEntries) {
      const linkedRecordId = chemIdByCategory[m.category] || primaryRecordId;
      const payload = {
        user_id,
        test_date,
        category: m.category,
        shift,
        ...(linkedRecordId ? { linked_record_id: linkedRecordId } : {}),
        residue_45: toNum(m.residue_45),
        residue_90: toNum(m.residue_90),
        residue_212: toNum(m.residue_212),
        nc_pct: toNum(m.nc_pct),
        blaine_m2_kg: toNum(m.blaine_m2_kg),
        ist_min: toNum(m.ist_min) !== null ? Math.round(Number(m.ist_min)) : null,
        fst_min: toNum(m.fst_min) !== null ? Math.round(Number(m.fst_min)) : null,
        soundness_le_chat: toNum(m.soundness_le_chat),
        soundness_autoclv: toNum(m.soundness_autoclv),
        cs_1d: toNum(m.cs_1d),
        cs_3d: toNum(m.cs_3d),
        cs_7d: toNum(m.cs_7d),
        cs_28d: toNum(m.cs_28d),
        updated_at: new Date().toISOString(),
      };

      const { data: existingMech, error: mechLookupErr } = await supabase
        .from('mechanical_test_records')
        .select('*')
        .eq('user_id', user_id)
        .eq('test_date', test_date)
        .eq('category', m.category)
        .maybeSingle();

      if (mechLookupErr?.code === 'PGRST205') {
        warnings.push('mechanical_test_records table not created yet (run supabase/daily_sheet_migration.sql)');
        break;
      }

      if (existingMech) {
        const mechPerm = canEditOrDeleteLabRecord(existingMech, user_id, auth.role, 'edit');
        if (!mechPerm.allowed) {
          warnings.push(`Mechanical (${m.category}): ${mechPerm.error}`);
          continue;
        }
        const { error } = await supabase
          .from('mechanical_test_records')
          .update({
            ...payload,
            ...(isSubmitting ? { workflow_status: 'pending_technical_review' } : {}),
          })
          .eq('id', existingMech.id);
        if (!error) savedMechCount++;
      } else {
        const { error } = await supabase
          .from('mechanical_test_records')
          .insert([
            {
              ...payload,
              workflow_status: isSubmitting ? 'pending_technical_review' : 'draft',
              revision_number: 1,
            },
          ]);
        if (!error) savedMechCount++;
      }
    }

    // 3. Save / Upsert Coal Analysis entries
    for (const c of coalEntries) {
      const im = toNum(c.im_pct);
      const vm = toNum(c.vm_pct);
      const ash = toNum(c.ash_pct);
      const gcv = toNum(c.gcv);
      const { fc, uhv } = calculateCoalMetrics(im, vm, ash);

      const payload = {
        user_id,
        test_date,
        coal_stream: c.coal_stream,
        ...(primaryRecordId ? { linked_record_id: primaryRecordId } : {}),
        im_pct: im,
        vm_pct: vm,
        ash_pct: ash,
        gcv,
        fc_pct: toNum(c.fc_pct) ?? fc,
        uhv: toNum(c.uhv) ?? uhv,
        updated_at: new Date().toISOString(),
      };

      const { data: existingCoal, error: coalLookupErr } = await supabase
        .from('coal_test_records')
        .select('*')
        .eq('user_id', user_id)
        .eq('test_date', test_date)
        .eq('coal_stream', c.coal_stream)
        .maybeSingle();

      if (coalLookupErr?.code === 'PGRST205') {
        warnings.push('coal_test_records table not created yet (run supabase/daily_sheet_migration.sql)');
        break;
      }

      if (existingCoal) {
        const coalPerm = canEditOrDeleteLabRecord(existingCoal, user_id, auth.role, 'edit');
        if (!coalPerm.allowed) {
          warnings.push(`Coal (${c.coal_stream}): ${coalPerm.error}`);
          continue;
        }
        const { error } = await supabase
          .from('coal_test_records')
          .update({
            ...payload,
            ...(isSubmitting ? { workflow_status: 'pending_technical_review' } : {}),
          })
          .eq('id', existingCoal.id);
        if (!error) savedCoalCount++;
      } else {
        const { error } = await supabase
          .from('coal_test_records')
          .insert([
            {
              ...payload,
              workflow_status: isSubmitting ? 'pending_technical_review' : 'draft',
              revision_number: 1,
            },
          ]);
        if (!error) savedCoalCount++;
      }
    }

    return NextResponse.json({
      success: true,
      savedChemCount,
      savedMechCount,
      savedCoalCount,
      warnings,
    });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message || 'Internal server error' }, { status: 500 });
  }
}

