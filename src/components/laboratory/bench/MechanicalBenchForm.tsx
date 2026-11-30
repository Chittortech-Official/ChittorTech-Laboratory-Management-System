'use client';

import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye, Hammer, Lock, Plus, Printer, Save, Send } from 'lucide-react';
import type { CementProductType, LaboratoryRecord } from '@/types';
import {
  calculateMechanicalBenchResults,
  numOrNull,
  validateBenchSubmission,
  type MechanicalBenchObservations,
} from '@/lib/laboratory/benchDataEngine';
import { useConfirmationModal } from '@/contexts/ConfirmationModalContext';
import { broadcastWorkflowSync } from '@/lib/realtime/workflowSync';
import { FractionFormula, InlineFormula } from './BenchFormula';
import { SectionReviewModal, SectionStatusBadge, type SectionStatus } from './SectionReviewModal';
import { useBenchKeyboardNav } from './useBenchKeyboardNav';
import { readLocalDraftBackup, useBenchAutosave } from './useBenchAutosave';
import { DraftSaveIndicator } from './DraftSaveIndicator';
import { BenchPrintPreviewModal } from './BenchPrintPreviewModal';

interface MechanicalBenchFormProps {
  sampleId: string;
  requestNumber: string;
  sampleCode: string;
  productType: CementProductType;
  sampleDescription?: string | null;
  sampleDate?: string | null;
  testerName: string;
  requestedTests: string[];
  existingRecord?: LaboratoryRecord | null;
  onSaved: () => void;
}

function toInputVal(v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  return String(v);
}

function buildInitialMechObs(existingRecord?: LaboratoryRecord | null): MechanicalBenchObservations {
  const raw = (existingRecord?.bench_observations as any)?.raw || {};
  return {
    testing_start_date:
      raw.testing_start_date ||
      existingRecord?.testing_start_date ||
      new Date().toISOString().slice(0, 10),
    testing_completed_date:
      raw.testing_completed_date || existingRecord?.testing_completed_date || '',
    consistency_replicates:
      Array.isArray(raw.consistency_replicates) && raw.consistency_replicates.length > 0
        ? raw.consistency_replicates
        : [{ sample_wt_g: 400, water_taken_ml: null, plunger_penetration_mm: null }],
    fineness_replicates:
      Array.isArray(raw.fineness_replicates) && raw.fineness_replicates.length > 0
        ? raw.fineness_replicates
        : [{ sample_wt_g: null, observed_time_sec: null, apparatus_constant_k: null, cement_density_r: null }],
    setting_time_sample_wt_g: numOrNull(raw.setting_time_sample_wt_g) ?? 400,
    setting_time_replicates:
      Array.isArray(raw.setting_time_replicates) && raw.setting_time_replicates.length > 0
        ? raw.setting_time_replicates
        : [{ water_added_dt: '', initial_needle_dt: '', final_needle_dt: '' }],
    le_chatelier_sample_wt_g: numOrNull(raw.le_chatelier_sample_wt_g) ?? 150,
    le_chatelier_sign: raw.le_chatelier_sign || 'x2_minus_x1',
    le_chatelier_replicates:
      Array.isArray(raw.le_chatelier_replicates) && raw.le_chatelier_replicates.length > 0
        ? raw.le_chatelier_replicates
        : [{ x1_before_mm: null, x2_after_mm: null }],
    autoclave_sample_wt_g: numOrNull(raw.autoclave_sample_wt_g) ?? 400,
    autoclave_replicates:
      Array.isArray(raw.autoclave_replicates) && raw.autoclave_replicates.length > 0
        ? raw.autoclave_replicates
        : [{ x1_ref_before: null, x2_spec_before: null, x3_ref_after: null, x4_spec_after: null }],
    cs_sand_wt_g: numOrNull(raw.cs_sand_wt_g) ?? 600,
    cs_cement_wt_g: numOrNull(raw.cs_cement_wt_g) ?? 200,
    cs_specimen_prep_dt: raw.cs_specimen_prep_dt || '',
    cs_cube_length_mm: numOrNull(raw.cs_cube_length_mm) ?? 70.6,
    cs_cube_width_mm: numOrNull(raw.cs_cube_width_mm) ?? 70.6,
    cs_3d_actual_dt: raw.cs_3d_actual_dt || '',
    cs_3d_loads_kn: Array.isArray(raw.cs_3d_loads_kn) ? raw.cs_3d_loads_kn : [null, null, null],
    cs_7d_actual_dt: raw.cs_7d_actual_dt || '',
    cs_7d_loads_kn: Array.isArray(raw.cs_7d_loads_kn) ? raw.cs_7d_loads_kn : [null, null, null],
    cs_28d_actual_dt: raw.cs_28d_actual_dt || '',
    cs_28d_loads_kn: Array.isArray(raw.cs_28d_loads_kn) ? raw.cs_28d_loads_kn : [null, null, null],
    confirmations: {
      fineness_density_confirmed: Boolean(raw.confirmations?.fineness_density_confirmed),
      water_pct_conversion_confirmed: Boolean(raw.confirmations?.water_pct_conversion_confirmed),
      le_chatelier_sign_confirmed: Boolean(raw.confirmations?.le_chatelier_sign_confirmed),
    },
  };
}

const SIGN_LABELS: Record<string, string> = {
  x2_minus_x1: 'After − Before (x₂ − x₁)',
  x1_minus_x2: 'Before − After (x₁ − x₂)',
};

export const MechanicalBenchForm: React.FC<MechanicalBenchFormProps> = ({
  sampleId,
  requestNumber,
  sampleCode,
  productType,
  sampleDescription,
  sampleDate,
  testerName,
  requestedTests,
  existingRecord,
  onSaved,
}) => {
  const { showSuccess, showError } = useConfirmationModal();
  const initialBackup = useMemo(
    () => readLocalDraftBackup<MechanicalBenchObservations & { reviewed_sections?: Record<string, boolean> }>(
      sampleId,
      'mechanical',
      existingRecord?.updated_at
    ),
    [existingRecord?.updated_at, sampleId]
  );
  const [obs, setObs] = useState<MechanicalBenchObservations>(() =>
    initialBackup ? { ...buildInitialMechObs(existingRecord), ...initialBackup } : buildInitialMechObs(existingRecord)
  );
  const [busy, setBusy] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [highlightIncomplete, setHighlightIncomplete] = useState(false);

  const initialReviewed = useMemo(
    () =>
      initialBackup?.reviewed_sections ||
      ((existingRecord?.bench_observations as any)?.raw?.reviewed_sections as Record<string, boolean> | undefined) ||
      {},
    [existingRecord?.bench_observations, initialBackup?.reviewed_sections]
  );

  const {
    formRootRef,
    reviewedSections,
    invalidFieldName,
    pendingReview,
    markSectionDirty,
    handleEnterKey,
    confirmPendingReview,
    cancelPendingReview,
  } = useBenchKeyboardNav(initialReviewed);

  const reqSet = useMemo(() => new Set(requestedTests), [requestedTests]);
  const calc = useMemo(() => calculateMechanicalBenchResults(obs), [obs]);

  const needsConsistency =
    reqSet.has('normal_consistency') ||
    reqSet.has('initial_setting_time') ||
    reqSet.has('final_setting_time') ||
    reqSet.has('soundness_le_chatelier') ||
    reqSet.has('soundness_autoclave') ||
    reqSet.has('cs_72h') ||
    reqSet.has('cs_168h') ||
    reqSet.has('cs_672h');

  const needsSetting = reqSet.has('initial_setting_time') || reqSet.has('final_setting_time');
  const needsWaterNorm =
    needsSetting || reqSet.has('soundness_le_chatelier') || reqSet.has('soundness_autoclave');
  const needsCs = reqSet.has('cs_72h') || reqSet.has('cs_168h') || reqSet.has('cs_672h');

  const wfStatus = existingRecord?.workflow_status || 'draft';
  const isReadOnly =
    Boolean(existingRecord?.is_locked) ||
    wfStatus === 'finalized' ||
    wfStatus === 'pending_technical_review' ||
    wfStatus === 'pending_qa_approval';

  const {
    autosaveState,
    lastSavedIST,
    saveError,
    lastUpdatedAtRef,
    flushSave,
    markManualSaved,
  } = useBenchAutosave({
    sampleId,
    formType: 'mechanical',
    observations: obs,
    reviewedSections,
    initialUpdatedAt: existingRecord?.updated_at,
    isReadOnly,
  });

  const getSectionStatus = (sectionId: string, values: unknown[]): SectionStatus => {
    if (reviewedSections[sectionId]) return 'reviewed';
    const hasAny = values.some((v) => v !== null && v !== undefined && v !== '');
    return hasAny ? 'in_progress' : 'not_started';
  };

  const handleSaveOrSubmit = async (action: 'save_draft' | 'submit') => {
    if (action === 'submit') {
      const check = validateBenchSubmission({
        formType: 'mechanical',
        productType,
        requestedTests,
        observations: obs,
      });
      if (!check.valid) {
        setHighlightIncomplete(true);
        showError({
          title: `Incomplete Items (${check.errors.length})`,
          message: check.errors.map((e, idx) => `${idx + 1}. ${e}`).join('\n'),
        });
        return;
      }
      setHighlightIncomplete(false);
    }

    setBusy(true);
    try {
      const res = await fetch('/api/bench-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sampleId,
          formType: 'mechanical',
          action,
          expectedUpdatedAt: lastUpdatedAtRef.current,
          observations: { ...obs, reviewed_sections: reviewedSections },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showError({ title: 'Save Failed', message: data.error || 'Unable to save mechanical bench data.' });
        return;
      }

      markManualSaved(data.record?.updated_at);
      broadcastWorkflowSync('requests');
      if (action === 'submit') broadcastWorkflowSync('approvals');

      showSuccess({
        title: action === 'submit' ? 'Mechanical Results Submitted' : 'Draft Saved',
        message:
          action === 'submit'
            ? `Mechanical Testing for sample ${sampleCode} submitted to Technical Manager.`
            : 'Mechanical testing progress saved as draft.',
      });
      onSaved();
    } catch (err: any) {
      showError({ title: 'Network Error', message: err?.message || 'Unable to connect to bench data API.' });
    } finally {
      setBusy(false);
    }
  };

  const fieldCls = (name: string) =>
    `h-8 w-full px-2.5 py-1 text-xs rounded border font-mono focus:outline-none focus:ring-1 disabled:bg-slate-50 disabled:text-slate-500 ${
      invalidFieldName === name
        ? 'border-rose-500 bg-rose-50/40 text-rose-900 ring-2 ring-rose-400'
        : 'border-slate-300 bg-white text-slate-900 focus:ring-blue-500 focus:border-blue-500'
    }`;
  const calcCls =
    'h-8 w-full px-2.5 py-1 text-xs rounded border border-sky-200 bg-sky-50 text-sky-900 font-mono font-semibold';
  const lblCls = 'block text-[12px] font-medium text-slate-600 mb-0.5 whitespace-nowrap';
  const secTitleCls = 'text-[13px] font-bold text-slate-800';
  const secBorder = (incomplete: boolean, defaultCls = 'border-slate-200 bg-white') =>
    highlightIncomplete && incomplete ? 'border-2 border-rose-500 ring-1 ring-rose-300 bg-rose-50/20' : defaultCls;
  const confIncomplete =
    (reqSet.has('fineness_blaine') && !obs.confirmations?.fineness_density_confirmed) ||
    (needsWaterNorm && !obs.confirmations?.water_pct_conversion_confirmed) ||
    (reqSet.has('soundness_le_chatelier') && !obs.confirmations?.le_chatelier_sign_confirmed);
  const csIncomplete =
    !obs.cs_specimen_prep_dt ||
    !obs.cs_cube_length_mm ||
    !obs.cs_cube_width_mm ||
    (reqSet.has('cs_72h') && (calc.cs_3d_avg_mpa === null || !obs.cs_3d_actual_dt)) ||
    (reqSet.has('cs_168h') && (calc.cs_7d_avg_mpa === null || !obs.cs_7d_actual_dt)) ||
    (reqSet.has('cs_672h') && (calc.cs_28d_avg_mpa === null || !obs.cs_28d_actual_dt));

  const canPrint = useMemo(
    () =>
      isReadOnly ||
      validateBenchSubmission({
        formType: 'mechanical',
        productType,
        requestedTests,
        observations: obs,
      }).valid,
    [isReadOnly, obs, productType, requestedTests]
  );

  return (
    <div ref={formRootRef} className="space-y-3">
      {/* Compact Header & Testing Dates */}
      <div
        data-bench-section="mech_dates"
        onKeyDown={(e) => handleEnterKey(e, 'mech_dates', 'Testing Dates', () => ({ valid: true }), () => [])}
        className={`rounded-lg border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 ${secBorder(!obs.testing_start_date || !obs.testing_completed_date)}`}
      >
        <div className="flex items-center gap-2">
          <Hammer className="w-4 h-4 text-blue-600 shrink-0" />
          <div>
            <h4 className="text-[14px] font-bold text-slate-900 leading-tight">Mechanical Testing</h4>
            <p className="text-[11px] text-slate-500">
              IS 4031 Physical &amp; Strength Bench Data &bull; Press <kbd className="px-1 bg-slate-100 border border-slate-300 rounded text-[10px]">Enter</kbd> to advance
            </p>
          </div>
          {isReadOnly ? (
            <span className="ml-2 inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
              <Lock className="w-3 h-3" /> Read-Only
            </span>
          ) : (
            <DraftSaveIndicator state={autosaveState} lastSavedIST={lastSavedIST} error={saveError} onRetry={flushSave} />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="w-40">
            <label className={lblCls}>Testing Start Date <span className="text-rose-500">*</span></label>
            <input type="date" data-field="testing_start_date" disabled={isReadOnly} value={obs.testing_start_date} onChange={(e) => setObs((p) => ({ ...p, testing_start_date: e.target.value }))} className={fieldCls('testing_start_date')} />
          </div>
          <div className="w-40">
            <label className={lblCls}>Testing Completed Date <span className="text-rose-500">*</span></label>
            <input type="date" data-field="testing_completed_date" disabled={isReadOnly} value={obs.testing_completed_date} onChange={(e) => setObs((p) => ({ ...p, testing_completed_date: e.target.value }))} className={fieldCls('testing_completed_date')} />
          </div>
        </div>
      </div>

      {/* 1. Normal Consistency */}
      {needsConsistency && (
        <div
          data-bench-section="normal_consistency"
          onKeyDown={(e) =>
            handleEnterKey(
              e,
              'normal_consistency',
              'Normal Consistency',
              () => {
                const r0 = obs.consistency_replicates[0];
                if (!r0 || r0.sample_wt_g === null) return { valid: false, firstInvalidField: 'nc_wt_0' };
                if (r0.water_taken_ml === null) return { valid: false, firstInvalidField: 'nc_water_0' };
                return { valid: calc.consistency_avg_pct !== null, firstInvalidField: 'nc_water_0' };
              },
              () => [
                { label: 'Sample Wt (g)', value: toInputVal(obs.consistency_replicates[0]?.sample_wt_g) },
                { label: 'Water Taken (ml)', value: toInputVal(obs.consistency_replicates[0]?.water_taken_ml) },
                { label: 'Avg Consistency (%)', value: calc.consistency_avg_pct !== null ? `${calc.consistency_avg_pct}%` : '—', isResult: true },
              ]
            )
          }
          className={`rounded-lg border p-3 space-y-2 ${secBorder(calc.consistency_avg_pct === null)}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
            <div className="flex items-center gap-2">
              <h5 className={secTitleCls}>1. Normal Consistency (%)</h5>
              <SectionStatusBadge
                status={getSectionStatus(
                  'normal_consistency',
                  obs.consistency_replicates.flatMap((r) => [r.water_taken_ml, r.plunger_penetration_mm])
                )}
              />
            </div>
            <div className="flex items-center gap-2">
              <FractionFormula prefix="Consistency (%)" numerator={<>Water Taken (ml) &times; 100</>} denominator="Sample Wt (g)" />
              {!isReadOnly && obs.consistency_replicates.length < 4 && (
                <button
                  type="button"
                  onClick={() => {
                    markSectionDirty('normal_consistency');
                    setObs((p) => ({
                      ...p,
                      consistency_replicates: [
                        ...p.consistency_replicates,
                        { sample_wt_g: 400, water_taken_ml: null, plunger_penetration_mm: null },
                      ],
                    }));
                  }}
                  className="h-8 inline-flex items-center gap-1 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[12px] font-semibold text-slate-700"
                >
                  <Plus className="w-3 h-3" /> Rep
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="py-1.5 px-2">Rep</th>
                  <th className="py-1.5 px-2">Sample Wt (g)</th>
                  <th className="py-1.5 px-2">Water Taken (ml)</th>
                  <th className="py-1.5 px-2">Plunger Penetration (mm)</th>
                  <th className="py-1.5 px-2 text-sky-800">Consistency (%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {obs.consistency_replicates.map((rep, idx) => (
                  <tr key={idx}>
                    <td className="py-1.5 px-2 font-semibold text-slate-600">#{idx + 1}</td>
                    <td className="py-1.5 px-2">
                      <input type="number" step="0.1" data-field={`nc_wt_${idx}`} disabled={isReadOnly} value={toInputVal(rep.sample_wt_g)} onChange={(e) => {
                        markSectionDirty('normal_consistency');
                        const next = [...obs.consistency_replicates];
                        next[idx] = { ...next[idx], sample_wt_g: numOrNull(e.target.value) };
                        setObs((p) => ({ ...p, consistency_replicates: next }));
                      }} className={fieldCls(`nc_wt_${idx}`)} />
                    </td>
                    <td className="py-1.5 px-2">
                      <input type="number" step="0.1" data-field={`nc_water_${idx}`} disabled={isReadOnly} value={toInputVal(rep.water_taken_ml)} onChange={(e) => {
                        markSectionDirty('normal_consistency');
                        const next = [...obs.consistency_replicates];
                        next[idx] = { ...next[idx], water_taken_ml: numOrNull(e.target.value) };
                        setObs((p) => ({ ...p, consistency_replicates: next }));
                      }} className={fieldCls(`nc_water_${idx}`)} />
                    </td>
                    <td className="py-1.5 px-2">
                      <input type="number" step="0.1" data-field={`nc_pen_${idx}`} disabled={isReadOnly} value={toInputVal(rep.plunger_penetration_mm)} onChange={(e) => {
                        markSectionDirty('normal_consistency');
                        const next = [...obs.consistency_replicates];
                        next[idx] = { ...next[idx], plunger_penetration_mm: numOrNull(e.target.value) };
                        setObs((p) => ({ ...p, consistency_replicates: next }));
                      }} className={fieldCls(`nc_pen_${idx}`)} />
                    </td>
                    <td className="py-1.5 px-2">
                      <input readOnly value={calc.consistency_values[idx] ?? '—'} className={calcCls} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="text-[12px] text-slate-700">
            Average Consistency: <strong className="font-mono text-sky-900">{calc.consistency_avg_pct !== null ? `${calc.consistency_avg_pct}%` : '—'}</strong>
          </div>
        </div>
      )}

      {/* 2. Fineness */}
      {reqSet.has('fineness_blaine') && (
        <div
          data-bench-section="fineness_blaine"
          onKeyDown={(e) =>
            handleEnterKey(
              e,
              'fineness_blaine',
              'Fineness by Air Permeability',
              () => {
                const r0 = obs.fineness_replicates[0];
                if (!r0 || r0.observed_time_sec === null) return { valid: false, firstInvalidField: 'fin_t_0' };
                if (r0.apparatus_constant_k === null) return { valid: false, firstInvalidField: 'fin_k_0' };
                if (r0.cement_density_r === null) return { valid: false, firstInvalidField: 'fin_r_0' };
                return { valid: calc.fineness_avg_m2_kg !== null, firstInvalidField: 'fin_r_0' };
              },
              () => [
                { label: 'Observed Time (s)', value: toInputVal(obs.fineness_replicates[0]?.observed_time_sec) },
                { label: 'Constant K', value: toInputVal(obs.fineness_replicates[0]?.apparatus_constant_k) },
                { label: 'Density r', value: toInputVal(obs.fineness_replicates[0]?.cement_density_r) },
                { label: 'Avg Fineness (m²/kg)', value: calc.fineness_avg_m2_kg !== null ? `${calc.fineness_avg_m2_kg} m²/kg` : '—', isResult: true },
              ]
            )
          }
          className={`rounded-lg border p-3 space-y-2 ${secBorder(calc.fineness_avg_m2_kg === null)}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
            <div className="flex items-center gap-2">
              <h5 className={secTitleCls}>2. Fineness by Air Permeability (m<sup>2</sup>/kg)</h5>
              <SectionStatusBadge
                status={getSectionStatus(
                  'fineness_blaine',
                  obs.fineness_replicates.flatMap((r) => [r.observed_time_sec, r.apparatus_constant_k, r.cement_density_r])
                )}
              />
            </div>
            <div className="flex items-center gap-2">
              <FractionFormula
                prefix={<>Fineness S (m<sup>2</sup>/kg)</>}
                numerator={<>(521.08 &times; K &times; &radic;t) &times; 0.1</>}
                denominator={<>Cement Density r (g/cm<sup>3</sup>)</>}
              />
              {!isReadOnly && obs.fineness_replicates.length < 4 && (
                <button
                  type="button"
                  onClick={() => {
                    markSectionDirty('fineness_blaine');
                    setObs((p) => ({
                      ...p,
                      fineness_replicates: [
                        ...p.fineness_replicates,
                        { sample_wt_g: null, observed_time_sec: null, apparatus_constant_k: null, cement_density_r: null },
                      ],
                    }));
                  }}
                  className="h-8 inline-flex items-center gap-1 px-2.5 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[12px] font-semibold text-slate-700"
                >
                  <Plus className="w-3 h-3" /> Rep
                </button>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="py-1.5 px-2">Rep</th>
                  <th className="py-1.5 px-2">Sample Wt (g)</th>
                  <th className="py-1.5 px-2">Observed Time t (s)</th>
                  <th className="py-1.5 px-2">Apparatus Const. K</th>
                  <th className="py-1.5 px-2">Density r (g/cm<sup>3</sup>)</th>
                  <th className="py-1.5 px-2 text-sky-800">Fineness (m<sup>2</sup>/kg)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {obs.fineness_replicates.map((rep, idx) => (
                  <tr key={idx}>
                    <td className="py-1.5 px-2 font-semibold text-slate-600">#{idx + 1}</td>
                    <td className="py-1.5 px-2"><input type="number" step="0.001" data-field={`fin_wt_${idx}`} disabled={isReadOnly} value={toInputVal(rep.sample_wt_g)} onChange={(e) => { markSectionDirty('fineness_blaine'); const next = [...obs.fineness_replicates]; next[idx] = { ...next[idx], sample_wt_g: numOrNull(e.target.value) }; setObs((p) => ({ ...p, fineness_replicates: next })); }} className={fieldCls(`fin_wt_${idx}`)} /></td>
                    <td className="py-1.5 px-2"><input type="number" step="0.1" data-field={`fin_t_${idx}`} disabled={isReadOnly} value={toInputVal(rep.observed_time_sec)} onChange={(e) => { markSectionDirty('fineness_blaine'); const next = [...obs.fineness_replicates]; next[idx] = { ...next[idx], observed_time_sec: numOrNull(e.target.value) }; setObs((p) => ({ ...p, fineness_replicates: next })); }} className={fieldCls(`fin_t_${idx}`)} /></td>
                    <td className="py-1.5 px-2"><input type="number" step="0.0001" data-field={`fin_k_${idx}`} disabled={isReadOnly} value={toInputVal(rep.apparatus_constant_k)} onChange={(e) => { markSectionDirty('fineness_blaine'); const next = [...obs.fineness_replicates]; next[idx] = { ...next[idx], apparatus_constant_k: numOrNull(e.target.value) }; setObs((p) => ({ ...p, fineness_replicates: next })); }} className={fieldCls(`fin_k_${idx}`)} /></td>
                    <td className="py-1.5 px-2"><input type="number" step="0.01" data-field={`fin_r_${idx}`} disabled={isReadOnly} value={toInputVal(rep.cement_density_r)} onChange={(e) => { markSectionDirty('fineness_blaine'); const next = [...obs.fineness_replicates]; next[idx] = { ...next[idx], cement_density_r: numOrNull(e.target.value) }; setObs((p) => ({ ...p, fineness_replicates: next })); }} className={fieldCls(`fin_r_${idx}`)} /></td>
                    <td className="py-1.5 px-2"><input readOnly value={calc.fineness_values[idx] ?? '—'} className={calcCls} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="text-[12px] text-slate-700">
            Average Fineness: <strong className="font-mono text-sky-900">{calc.fineness_avg_m2_kg !== null ? `${calc.fineness_avg_m2_kg} m²/kg` : '—'}</strong>
          </div>
        </div>
      )}

      {/* 3. Initial & Final Setting Time */}
      {needsSetting && (
        <div
          data-bench-section="setting_time"
          onKeyDown={(e) =>
            handleEnterKey(
              e,
              'setting_time',
              'Initial & Final Setting Time',
              () => {
                const r0 = obs.setting_time_replicates[0];
                if (!r0?.water_added_dt) return { valid: false, firstInvalidField: 'set_x_0' };
                if (reqSet.has('initial_setting_time') && !r0?.initial_needle_dt) return { valid: false, firstInvalidField: 'set_y_0' };
                if (reqSet.has('final_setting_time') && !r0?.final_needle_dt) return { valid: false, firstInvalidField: 'set_z_0' };
                return { valid: true };
              },
              () => [
                { label: 'Water Req. (ml)', value: String(calc.setting_water_required_ml ?? '—') },
                { label: 'Initial Setting (min)', value: calc.initial_setting_avg_min !== null ? `${calc.initial_setting_avg_min} min` : '—', isResult: true },
                { label: 'Final Setting (min)', value: calc.final_setting_avg_min !== null ? `${calc.final_setting_avg_min} min` : '—', isResult: true },
              ]
            )
          }
          className={`rounded-lg border p-3 space-y-2 ${secBorder(!obs.setting_time_replicates[0]?.water_added_dt || (reqSet.has('initial_setting_time') && calc.initial_setting_avg_min === null) || (reqSet.has('final_setting_time') && calc.final_setting_avg_min === null))}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
            <div className="flex items-center gap-2">
              <h5 className={secTitleCls}>3. Initial &amp; Final Setting Time (min)</h5>
              <SectionStatusBadge
                status={getSectionStatus(
                  'setting_time',
                  obs.setting_time_replicates.flatMap((r) => [r.water_added_dt, r.initial_needle_dt, r.final_needle_dt])
                )}
              />
            </div>
            <FractionFormula prefix="Water Required (ml)" numerator={<>Consistency (%) &times; 0.85 &times; Sample Wt</>} denominator="100" />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 items-end">
            <div>
              <label className={lblCls}>Sample Wt (g)</label>
              <input type="number" step="1" data-field="setting_wt" disabled={isReadOnly} value={toInputVal(obs.setting_time_sample_wt_g)} onChange={(e) => { markSectionDirty('setting_time'); setObs((p) => ({ ...p, setting_time_sample_wt_g: numOrNull(e.target.value) })); }} className={fieldCls('setting_wt')} />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Water Req. (ml)</label>
              <input readOnly value={calc.setting_water_required_ml ?? '—'} className={calcCls} />
            </div>
          </div>

          {obs.setting_time_replicates.map((rep, idx) => (
            <div key={idx} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5 p-2 rounded bg-slate-50/70 border border-slate-200">
              <div><label className={lblCls}>Water Added (X)</label><input type="datetime-local" data-field={`set_x_${idx}`} disabled={isReadOnly} value={rep.water_added_dt} onChange={(e) => { markSectionDirty('setting_time'); const next = [...obs.setting_time_replicates]; next[idx] = { ...next[idx], water_added_dt: e.target.value }; setObs((p) => ({ ...p, setting_time_replicates: next })); }} className={fieldCls(`set_x_${idx}`)} /></div>
              <div><label className={lblCls}>Initial Needle (Y)</label><input type="datetime-local" data-field={`set_y_${idx}`} disabled={isReadOnly} value={rep.initial_needle_dt} onChange={(e) => { markSectionDirty('setting_time'); const next = [...obs.setting_time_replicates]; next[idx] = { ...next[idx], initial_needle_dt: e.target.value }; setObs((p) => ({ ...p, setting_time_replicates: next })); }} className={fieldCls(`set_y_${idx}`)} /></div>
              <div><label className={lblCls}>Final Needle (Z)</label><input type="datetime-local" data-field={`set_z_${idx}`} disabled={isReadOnly} value={rep.final_needle_dt} onChange={(e) => { markSectionDirty('setting_time'); const next = [...obs.setting_time_replicates]; next[idx] = { ...next[idx], final_needle_dt: e.target.value }; setObs((p) => ({ ...p, setting_time_replicates: next })); }} className={fieldCls(`set_z_${idx}`)} /></div>
              <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Initial (Y &minus; X min)</label><input readOnly value={calc.initial_setting_values_min[idx] ?? '—'} className={calcCls} /></div>
              <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Final (Z &minus; X min)</label><input readOnly value={calc.final_setting_values_min[idx] ?? '—'} className={calcCls} /></div>
            </div>
          ))}
        </div>
      )}

      {/* 4. Le-Chatelier & 5. Autoclave Soundness */}
      {(reqSet.has('soundness_le_chatelier') || reqSet.has('soundness_autoclave')) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {reqSet.has('soundness_le_chatelier') && (
            <div
              data-bench-section="soundness_le_chatelier"
              onKeyDown={(e) =>
                handleEnterKey(
                  e,
                  'soundness_le_chatelier',
                  'Le-Chatelier Soundness',
                  () => {
                    const r0 = obs.le_chatelier_replicates[0];
                    if (!r0 || r0.x1_before_mm === null) return { valid: false, firstInvalidField: 'le_x1_0' };
                    if (r0.x2_after_mm === null) return { valid: false, firstInvalidField: 'le_x2_0' };
                    return { valid: calc.le_chatelier_avg_mm !== null, firstInvalidField: 'le_x2_0' };
                  },
                  () => [
                    { label: 'Before x₁ (mm)', value: toInputVal(obs.le_chatelier_replicates[0]?.x1_before_mm) },
                    { label: 'After x₂ (mm)', value: toInputVal(obs.le_chatelier_replicates[0]?.x2_after_mm) },
                    { label: 'Expansion (mm)', value: calc.le_chatelier_avg_mm !== null ? `${calc.le_chatelier_avg_mm} mm` : '—', isResult: true },
                  ]
                )
              }
              className={`rounded-lg border p-3 space-y-2 ${secBorder(calc.le_chatelier_avg_mm === null)}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
                <div className="flex items-center gap-2">
                  <h5 className={secTitleCls}>4. Le-Chatelier Soundness (mm)</h5>
                  <SectionStatusBadge
                    status={getSectionStatus(
                      'soundness_le_chatelier',
                      obs.le_chatelier_replicates.flatMap((r) => [r.x1_before_mm, r.x2_after_mm])
                    )}
                  />
                </div>
                <select
                  disabled={isReadOnly}
                  value={obs.le_chatelier_sign || 'x2_minus_x1'}
                  onChange={(e) => { markSectionDirty('soundness_le_chatelier'); setObs((p) => ({ ...p, le_chatelier_sign: e.target.value as any })); }}
                  className="h-8 px-2 text-[12px] rounded border border-slate-300 bg-white font-medium"
                >
                  <option value="x2_minus_x1">After &minus; Before (x₂ &minus; x₁)</option>
                  <option value="x1_minus_x2">Before &minus; After (x₁ &minus; x₂)</option>
                </select>
              </div>
              <FractionFormula prefix="Water (ml)" numerator={<>Consistency (%) &times; 0.78 &times; Sample Wt</>} denominator="100" />
              <div className="grid grid-cols-2 gap-2">
                <div><label className={lblCls}>Sample Wt (g)</label><input type="number" step="1" data-field="le_wt" disabled={isReadOnly} value={toInputVal(obs.le_chatelier_sample_wt_g)} onChange={(e) => { markSectionDirty('soundness_le_chatelier'); setObs((p) => ({ ...p, le_chatelier_sample_wt_g: numOrNull(e.target.value) })); }} className={fieldCls('le_wt')} /></div>
                <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Water Req. (ml)</label><input readOnly value={calc.le_chatelier_water_required_ml ?? '—'} className={calcCls} /></div>
              </div>
              {obs.le_chatelier_replicates.map((rep, idx) => (
                <div key={idx} className="grid grid-cols-3 gap-2">
                  <div><label className={lblCls}>Before x<sub>1</sub> (mm)</label><input type="number" step="0.1" data-field={`le_x1_${idx}`} disabled={isReadOnly} value={toInputVal(rep.x1_before_mm)} onChange={(e) => { markSectionDirty('soundness_le_chatelier'); const next = [...obs.le_chatelier_replicates]; next[idx] = { ...next[idx], x1_before_mm: numOrNull(e.target.value) }; setObs((p) => ({ ...p, le_chatelier_replicates: next })); }} className={fieldCls(`le_x1_${idx}`)} /></div>
                  <div><label className={lblCls}>After x<sub>2</sub> (mm)</label><input type="number" step="0.1" data-field={`le_x2_${idx}`} disabled={isReadOnly} value={toInputVal(rep.x2_after_mm)} onChange={(e) => { markSectionDirty('soundness_le_chatelier'); const next = [...obs.le_chatelier_replicates]; next[idx] = { ...next[idx], x2_after_mm: numOrNull(e.target.value) }; setObs((p) => ({ ...p, le_chatelier_replicates: next })); }} className={fieldCls(`le_x2_${idx}`)} /></div>
                  <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Expansion (mm)</label><input readOnly value={calc.le_chatelier_values_mm[idx] ?? '—'} className={calcCls} /></div>
                </div>
              ))}
            </div>
          )}

          {reqSet.has('soundness_autoclave') && (
            <div
              data-bench-section="soundness_autoclave"
              onKeyDown={(e) =>
                handleEnterKey(
                  e,
                  'soundness_autoclave',
                  'Autoclave Soundness',
                  () => {
                    const r0 = obs.autoclave_replicates[0];
                    if (!r0 || r0.x1_ref_before === null) return { valid: false, firstInvalidField: 'auto_x1_0' };
                    if (r0.x2_spec_before === null) return { valid: false, firstInvalidField: 'auto_x2_0' };
                    if (r0.x3_ref_after === null) return { valid: false, firstInvalidField: 'auto_x3_0' };
                    if (r0.x4_spec_after === null) return { valid: false, firstInvalidField: 'auto_x4_0' };
                    return { valid: calc.autoclave_avg_pct !== null, firstInvalidField: 'auto_x4_0' };
                  },
                  () => [
                    { label: 'Water Req. (ml)', value: String(calc.autoclave_water_required_ml ?? '—') },
                    { label: 'Expansion (%)', value: calc.autoclave_avg_pct !== null ? `${calc.autoclave_avg_pct}%` : '—', isResult: true },
                  ]
                )
              }
              className={`rounded-lg border p-3 space-y-2 ${secBorder(calc.autoclave_avg_pct === null)}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
                <div className="flex items-center gap-2">
                  <h5 className={secTitleCls}>5. Autoclave Soundness (%)</h5>
                  <SectionStatusBadge
                    status={getSectionStatus(
                      'soundness_autoclave',
                      obs.autoclave_replicates.flatMap((r) => [r.x1_ref_before, r.x2_spec_before, r.x3_ref_after, r.x4_spec_after])
                    )}
                  />
                </div>
              </div>
              <FractionFormula prefix="Expansion (%)" numerator={<>[(X<sub>1</sub> &minus; X<sub>2</sub>) &minus; (X<sub>3</sub> &minus; X<sub>4</sub>)] &times; 0.002 &times; 100</>} denominator="250" />
              <div className="grid grid-cols-2 gap-2">
                <div><label className={lblCls}>Sample Wt (g)</label><input type="number" step="1" data-field="auto_wt" disabled={isReadOnly} value={toInputVal(obs.autoclave_sample_wt_g)} onChange={(e) => { markSectionDirty('soundness_autoclave'); setObs((p) => ({ ...p, autoclave_sample_wt_g: numOrNull(e.target.value) })); }} className={fieldCls('auto_wt')} /></div>
                <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Water Req. (ml)</label><input readOnly value={calc.autoclave_water_required_ml ?? '—'} className={calcCls} /></div>
              </div>
              {obs.autoclave_replicates.map((rep, idx) => (
                <div key={idx} className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <div><label className={lblCls}>Ref Before X<sub>1</sub></label><input type="number" step="0.001" data-field={`auto_x1_${idx}`} disabled={isReadOnly} value={toInputVal(rep.x1_ref_before)} onChange={(e) => { markSectionDirty('soundness_autoclave'); const next = [...obs.autoclave_replicates]; next[idx] = { ...next[idx], x1_ref_before: numOrNull(e.target.value) }; setObs((p) => ({ ...p, autoclave_replicates: next })); }} className={fieldCls(`auto_x1_${idx}`)} /></div>
                  <div><label className={lblCls}>Spec Before X<sub>2</sub></label><input type="number" step="0.001" data-field={`auto_x2_${idx}`} disabled={isReadOnly} value={toInputVal(rep.x2_spec_before)} onChange={(e) => { markSectionDirty('soundness_autoclave'); const next = [...obs.autoclave_replicates]; next[idx] = { ...next[idx], x2_spec_before: numOrNull(e.target.value) }; setObs((p) => ({ ...p, autoclave_replicates: next })); }} className={fieldCls(`auto_x2_${idx}`)} /></div>
                  <div><label className={lblCls}>Ref After X<sub>3</sub></label><input type="number" step="0.001" data-field={`auto_x3_${idx}`} disabled={isReadOnly} value={toInputVal(rep.x3_ref_after)} onChange={(e) => { markSectionDirty('soundness_autoclave'); const next = [...obs.autoclave_replicates]; next[idx] = { ...next[idx], x3_ref_after: numOrNull(e.target.value) }; setObs((p) => ({ ...p, autoclave_replicates: next })); }} className={fieldCls(`auto_x3_${idx}`)} /></div>
                  <div><label className={lblCls}>Spec After X<sub>4</sub></label><input type="number" step="0.001" data-field={`auto_x4_${idx}`} disabled={isReadOnly} value={toInputVal(rep.x4_spec_after)} onChange={(e) => { markSectionDirty('soundness_autoclave'); const next = [...obs.autoclave_replicates]; next[idx] = { ...next[idx], x4_spec_after: numOrNull(e.target.value) }; setObs((p) => ({ ...p, autoclave_replicates: next })); }} className={fieldCls(`auto_x4_${idx}`)} /></div>
                  <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Expansion (%)</label><input readOnly value={calc.autoclave_values_pct[idx] ?? '—'} className={calcCls} /></div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 6. Compressive Strength */}
      {needsCs && (
        <div className={`rounded-lg border p-3 space-y-2.5 ${secBorder(csIncomplete)}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
            <h5 className={secTitleCls}>6. Compressive Strength (MPa)</h5>
            <div className="flex flex-wrap items-center gap-2">
              <InlineFormula><span>Water (ml) = [(Consistency / 4) + 3] &times; 8</span></InlineFormula>
              <FractionFormula prefix="Strength (MPa)" numerator="Load (kN) &times; 1000" denominator={<>Cube Area (mm<sup>2</sup>)</>} />
            </div>
          </div>

          <div
            data-bench-section="cs_prep"
            onKeyDown={(e) => handleEnterKey(e, 'cs_prep', 'Specimen Preparation', () => ({ valid: true }), () => [])}
            className="grid grid-cols-2 sm:grid-cols-6 gap-2.5"
          >
            <div><label className={lblCls}>Sand Wt (g)</label><input type="number" step="0.1" data-field="cs_sand_wt" disabled={isReadOnly} value={toInputVal(obs.cs_sand_wt_g)} onChange={(e) => setObs((p) => ({ ...p, cs_sand_wt_g: numOrNull(e.target.value) }))} className={fieldCls('cs_sand_wt')} /></div>
            <div><label className={lblCls}>Cement Wt (g)</label><input type="number" step="0.1" data-field="cs_cement_wt" disabled={isReadOnly} value={toInputVal(obs.cs_cement_wt_g)} onChange={(e) => setObs((p) => ({ ...p, cs_cement_wt_g: numOrNull(e.target.value) }))} className={fieldCls('cs_cement_wt')} /></div>
            <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Water Req. (ml)</label><input readOnly value={calc.cs_water_required_ml ?? '—'} className={calcCls} /></div>
            <div>
              <label className={lblCls}>Cube Dim (mm)</label>
              <div className="flex gap-1">
                <input type="number" step="0.1" data-field="cs_len" disabled={isReadOnly} value={toInputVal(obs.cs_cube_length_mm)} onChange={(e) => setObs((p) => ({ ...p, cs_cube_length_mm: numOrNull(e.target.value) }))} className={fieldCls('cs_len')} />
                <input type="number" step="0.1" data-field="cs_wid" disabled={isReadOnly} value={toInputVal(obs.cs_cube_width_mm)} onChange={(e) => setObs((p) => ({ ...p, cs_cube_width_mm: numOrNull(e.target.value) }))} className={fieldCls('cs_wid')} />
              </div>
            </div>
            <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Area (mm<sup>2</sup>)</label><input readOnly value={calc.cs_cube_area_mm2 ?? '—'} className={calcCls} /></div>
            <div><label className={lblCls}>Specimen Prep Time</label><input type="datetime-local" data-field="cs_prep_dt" disabled={isReadOnly} value={obs.cs_specimen_prep_dt} onChange={(e) => setObs((p) => ({ ...p, cs_specimen_prep_dt: e.target.value }))} className={fieldCls('cs_prep_dt')} /></div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600">
                  <th className="py-1.5 px-2">Testing Age &amp; Status</th>
                  <th className="py-1.5 px-2">Due Date</th>
                  <th className="py-1.5 px-2">Actual Tested</th>
                  <th className="py-1.5 px-2">Cube 1 (kN / MPa)</th>
                  <th className="py-1.5 px-2">Cube 2 (kN / MPa)</th>
                  <th className="py-1.5 px-2">Cube 3 (kN / MPa)</th>
                  <th className="py-1.5 px-2 text-sky-800">Avg (MPa)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(
                  [
                    { key: 'cs_72h', title: '3 Days (72 ± 1 h)', due: calc.cs_3d_due_dt, actualField: 'cs_3d_actual_dt' as const, loadsField: 'cs_3d_loads_kn' as const, strengths: calc.cs_3d_strengths_mpa, avg: calc.cs_3d_avg_mpa },
                    { key: 'cs_168h', title: '7 Days (168 ± 2 h)', due: calc.cs_7d_due_dt, actualField: 'cs_7d_actual_dt' as const, loadsField: 'cs_7d_loads_kn' as const, strengths: calc.cs_7d_strengths_mpa, avg: calc.cs_7d_avg_mpa },
                    { key: 'cs_672h', title: '28 Days (672 ± 4 h)', due: calc.cs_28d_due_dt, actualField: 'cs_28d_actual_dt' as const, loadsField: 'cs_28d_loads_kn' as const, strengths: calc.cs_28d_strengths_mpa, avg: calc.cs_28d_avg_mpa },
                  ] as const
                ).map((age) => {
                  if (!reqSet.has(age.key)) return null;
                  const loads = obs[age.loadsField];
                  const secStatus = getSectionStatus(age.key, [obs[age.actualField], ...loads]);
                  const rowIncomplete = !obs[age.actualField] || age.avg === null;

                  return (
                    <tr
                      key={age.key}
                      data-bench-section={age.key}
                      className={highlightIncomplete && rowIncomplete ? 'bg-rose-50/60 outline outline-2 outline-rose-500 rounded' : ''}
                      onKeyDown={(e) =>
                        handleEnterKey(
                          e,
                          age.key,
                          `Compressive Strength — ${age.title}`,
                          () => {
                            if (!obs[age.actualField]) return { valid: false, firstInvalidField: `${age.key}_actual` };
                            for (let i = 0; i < 3; i++) {
                              if (loads[i] === null) return { valid: false, firstInvalidField: `${age.key}_cube_${i}` };
                            }
                            return { valid: age.avg !== null, firstInvalidField: `${age.key}_cube_2` };
                          },
                          () => [
                            { label: 'Cube 1 (MPa)', value: String(age.strengths[0] ?? '—') },
                            { label: 'Cube 2 (MPa)', value: String(age.strengths[1] ?? '—') },
                            { label: 'Cube 3 (MPa)', value: String(age.strengths[2] ?? '—') },
                            { label: 'Avg Strength', value: age.avg !== null ? `${age.avg.toFixed(2)} MPa` : '—', isResult: true },
                          ]
                        )
                      }
                    >
                      <td className="py-1.5 px-2 whitespace-nowrap space-y-1">
                        <div className="font-semibold text-slate-800">{age.title}</div>
                        <SectionStatusBadge status={secStatus} />
                      </td>
                      <td className="py-1.5 px-2 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                        {age.due ? age.due.replace('T', ' ') : '—'}
                      </td>
                      <td className="py-1.5 px-2">
                        <input
                          type="datetime-local"
                          data-field={`${age.key}_actual`}
                          disabled={isReadOnly}
                          value={obs[age.actualField]}
                          onChange={(e) => { markSectionDirty(age.key); setObs((p) => ({ ...p, [age.actualField]: e.target.value })); }}
                          className={fieldCls(`${age.key}_actual`)}
                        />
                      </td>
                      {[0, 1, 2].map((cubeIdx) => (
                        <td key={cubeIdx} className="py-1.5 px-2">
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              step="0.1"
                              data-field={`${age.key}_cube_${cubeIdx}`}
                              disabled={isReadOnly}
                              value={toInputVal(loads[cubeIdx])}
                              onChange={(e) => {
                                markSectionDirty(age.key);
                                const next = [...loads] as [number | null, number | null, number | null];
                                next[cubeIdx] = numOrNull(e.target.value);
                                setObs((p) => ({ ...p, [age.loadsField]: next }));
                              }}
                              className={`${fieldCls(`${age.key}_cube_${cubeIdx}`)} !w-20`}
                            />
                            <span className="text-[11px] font-mono text-sky-800 whitespace-nowrap">
                              {age.strengths[cubeIdx] ?? '—'}
                            </span>
                          </div>
                        </td>
                      ))}
                      <td className="py-1.5 px-2">
                        <input readOnly value={age.avg !== null ? age.avg.toFixed(2) : '—'} className={`${calcCls} !w-20`} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Formula Confirmations */}
      {(reqSet.has('fineness_blaine') || needsWaterNorm || reqSet.has('soundness_le_chatelier')) && (
        <div className={`rounded-lg border px-3.5 py-2.5 space-y-1.5 ${secBorder(confIncomplete, 'border-amber-200 bg-amber-50/70')}`}>
          <div className="flex items-center gap-1.5 text-[12px] font-bold text-amber-900">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            Formula &amp; Constant Confirmations (Required Before Submission)
          </div>
          {reqSet.has('fineness_blaine') && (
            <label className="flex items-center gap-2 text-[12px] text-amber-900 cursor-pointer">
              <input type="checkbox" disabled={isReadOnly} checked={Boolean(obs.confirmations?.fineness_density_confirmed)} onChange={(e) => setObs((p) => ({ ...p, confirmations: { ...p.confirmations, fineness_density_confirmed: e.target.checked } }))} />
              <span>Confirm entered Cement Density (r) and Fineness formula S = [(521.08 &times; K &times; &radic;t) &times; 0.1] / r.</span>
            </label>
          )}
          {needsWaterNorm && (
            <label className="flex items-center gap-2 text-[12px] text-amber-900 cursor-pointer">
              <input type="checkbox" disabled={isReadOnly} checked={Boolean(obs.confirmations?.water_pct_conversion_confirmed)} onChange={(e) => setObs((p) => ({ ...p, confirmations: { ...p.confirmations, water_pct_conversion_confirmed: e.target.checked } }))} />
              <span>Confirm percentage-to-decimal normalization (Consistency / 100) in water requirement calculations.</span>
            </label>
          )}
          {reqSet.has('soundness_le_chatelier') && (
            <label className="flex items-center gap-2 text-[12px] text-amber-900 cursor-pointer">
              <input type="checkbox" disabled={isReadOnly} checked={Boolean(obs.confirmations?.le_chatelier_sign_confirmed)} onChange={(e) => setObs((p) => ({ ...p, confirmations: { ...p.confirmations, le_chatelier_sign_confirmed: e.target.checked } }))} />
              <span>Confirm Le-Chatelier expansion sign convention: <strong>{SIGN_LABELS[obs.le_chatelier_sign || 'x2_minus_x1']}</strong>.</span>
            </label>
          )}
        </div>
      )}

      {/* Preview Panel */}
      {showPreview && (
        <div className="bg-sky-50/50 rounded-lg border border-sky-200 p-3 space-y-1.5">
          <div className="text-[12px] font-bold text-sky-900 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-sky-700" />
            Calculated Mechanical Results Summary
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2 text-xs">
            {needsConsistency && <div className="px-2 py-1 bg-white rounded border border-sky-200">Consistency: <strong>{calc.consistency_avg_pct ?? '—'}%</strong></div>}
            {reqSet.has('fineness_blaine') && <div className="px-2 py-1 bg-white rounded border border-sky-200">Fineness: <strong>{calc.fineness_avg_m2_kg ?? '—'} m<sup>2</sup>/kg</strong></div>}
            {reqSet.has('initial_setting_time') && <div className="px-2 py-1 bg-white rounded border border-sky-200">Initial Set: <strong>{calc.initial_setting_avg_min ?? '—'} min</strong></div>}
            {reqSet.has('final_setting_time') && <div className="px-2 py-1 bg-white rounded border border-sky-200">Final Set: <strong>{calc.final_setting_avg_min ?? '—'} min</strong></div>}
            {reqSet.has('soundness_le_chatelier') && <div className="px-2 py-1 bg-white rounded border border-sky-200">Le-Chatelier: <strong>{calc.le_chatelier_avg_mm ?? '—'} mm</strong></div>}
            {reqSet.has('soundness_autoclave') && <div className="px-2 py-1 bg-white rounded border border-sky-200">Autoclave: <strong>{calc.autoclave_avg_pct ?? '—'}%</strong></div>}
            {reqSet.has('cs_72h') && <div className="px-2 py-1 bg-white rounded border border-sky-200">3D: <strong>{calc.cs_3d_avg_mpa ?? '—'} MPa</strong></div>}
            {reqSet.has('cs_168h') && <div className="px-2 py-1 bg-white rounded border border-sky-200">7D: <strong>{calc.cs_7d_avg_mpa ?? '—'} MPa</strong></div>}
            {reqSet.has('cs_672h') && <div className="px-2 py-1 bg-white rounded border border-sky-200">28D: <strong>{calc.cs_28d_avg_mpa ?? '—'} MPa</strong></div>}
          </div>
        </div>
      )}

      {/* Action Footer */}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <button
          type="button"
          disabled={!canPrint}
          title={canPrint ? 'Open A4 Print Preview' : 'Complete all required observations and confirmations to print'}
          onClick={() => setShowPrintModal(true)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Printer className="w-3.5 h-3.5" />
          Print Test Record
        </button>
        {!isReadOnly && (
          <>
            <button type="button" onClick={() => setShowPreview((v) => !v)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700">
              <Eye className="w-3.5 h-3.5" />
              {showPreview ? 'Hide Preview' : 'Preview Results'}
            </button>
            <button type="button" disabled={busy} onClick={() => handleSaveOrSubmit('save_draft')} className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded border border-blue-200 bg-blue-50 hover:bg-blue-100 text-xs font-semibold text-blue-700 disabled:opacity-60">
              <Save className="w-3.5 h-3.5" />
              Save Draft
            </button>
            <button type="button" disabled={busy} onClick={() => handleSaveOrSubmit('submit')} className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white shadow-2xs disabled:opacity-60">
              <Send className="w-3.5 h-3.5" />
              Submit Results for Review
            </button>
          </>
        )}
      </div>

      <BenchPrintPreviewModal
        open={showPrintModal}
        onClose={() => setShowPrintModal(false)}
        formType="mechanical"
        requestNumber={requestNumber}
        sampleCode={sampleCode}
        productType={productType}
        sampleDescription={sampleDescription}
        sampleDate={sampleDate}
        testerName={testerName}
        requestedTests={requestedTests}
        observations={obs}
        existingRecord={existingRecord}
      />

      <SectionReviewModal
        open={Boolean(pendingReview)}
        sectionTitle={pendingReview?.sectionTitle || ''}
        summaryItems={pendingReview?.summaryItems || []}
        onReviewEdit={cancelPendingReview}
        onConfirmContinue={confirmPendingReview}
      />
    </div>
  );
};
