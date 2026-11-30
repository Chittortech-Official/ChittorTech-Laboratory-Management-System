'use client';

import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye, FlaskConical, Lock, Printer, Save, Send } from 'lucide-react';
import type { CementProductType, LaboratoryRecord } from '@/types';
import {
  calculateChemicalBenchResults,
  numOrNull,
  validateBenchSubmission,
  type ChemicalBenchObservations,
} from '@/lib/laboratory/benchDataEngine';
import { useConfirmationModal } from '@/contexts/ConfirmationModalContext';
import { broadcastWorkflowSync } from '@/lib/realtime/workflowSync';
import { FractionFormula } from './BenchFormula';
import { SectionReviewModal, SectionStatusBadge, type SectionStatus } from './SectionReviewModal';
import { useBenchKeyboardNav } from './useBenchKeyboardNav';
import { readLocalDraftBackup, useBenchAutosave } from './useBenchAutosave';
import { DraftSaveIndicator } from './DraftSaveIndicator';
import { BenchPrintPreviewModal } from './BenchPrintPreviewModal';

interface ChemicalBenchFormProps {
  sampleId: string;
  requestNumber: string;
  sampleCode: string;
  productType: CementProductType;
  sampleDescription?: string | null;
  sampleDate?: string | null;
  testerName: string;
  formType: 'chemical_opc' | 'chemical_ppc';
  requestedTests: string[];
  existingRecord?: LaboratoryRecord | null;
  onSaved: () => void;
}

function toInputVal(v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  return String(v);
}

function buildInitialObservations(
  existingRecord?: LaboratoryRecord | null
): ChemicalBenchObservations {
  const raw = (existingRecord?.bench_observations as any)?.raw || {};
  return {
    testing_start_date:
      raw.testing_start_date ||
      existingRecord?.testing_start_date ||
      new Date().toISOString().slice(0, 10),
    testing_completed_date:
      raw.testing_completed_date || existingRecord?.testing_completed_date || '',
    loi_sample_wt: numOrNull(raw.loi_sample_wt),
    loi_w1: numOrNull(raw.loi_w1),
    loi_w2: numOrNull(raw.loi_w2),
    loi_w3: numOrNull(raw.loi_w3),
    ir_so3_sample_wt: numOrNull(raw.ir_so3_sample_wt),
    ir_w1: numOrNull(raw.ir_w1),
    ir_w2: numOrNull(raw.ir_w2),
    so3_w1: numOrNull(raw.so3_w1),
    so3_w2: numOrNull(raw.so3_w2),
    cl_sample_wt: numOrNull(raw.cl_sample_wt),
    cl_v1_agno3: numOrNull(raw.cl_v1_agno3),
    cl_n1_agno3: numOrNull(raw.cl_n1_agno3),
    cl_v2_nh4scn: numOrNull(raw.cl_v2_nh4scn),
    cl_n2_nh4scn: numOrNull(raw.cl_n2_nh4scn),
    main_sample_wt: numOrNull(raw.main_sample_wt),
    sio2_no_hf_w1: numOrNull(raw.sio2_no_hf_w1),
    sio2_no_hf_w2: numOrNull(raw.sio2_no_hf_w2),
    sio2_with_hf_w1: numOrNull(raw.sio2_with_hf_w1),
    sio2_with_hf_w2: numOrNull(raw.sio2_with_hf_w2),
    sio2_convention: raw.sio2_convention || 'with_hf',
    fe_br: numOrNull(raw.fe_br),
    fe_edta_molarity: numOrNull(raw.fe_edta_molarity) ?? 0.01,
    fe_stock_vol: numOrNull(raw.fe_stock_vol) ?? 250,
    fe_aliquot_vol: numOrNull(raw.fe_aliquot_vol) ?? 25,
    al_edta_iron: numOrNull(raw.al_edta_iron),
    al_excess_edta: numOrNull(raw.al_excess_edta),
    al_back_edta: numOrNull(raw.al_back_edta),
    al_tot_bino3: numOrNull(raw.al_tot_bino3),
    al_e_factor: numOrNull(raw.al_e_factor) ?? 1,
    al_edta_molarity: numOrNull(raw.al_edta_molarity) ?? 0.01,
    al_stock_vol: numOrNull(raw.al_stock_vol) ?? 250,
    al_aliquot_vol: numOrNull(raw.al_aliquot_vol) ?? 25,
    cao_br: numOrNull(raw.cao_br),
    cao_edta_molarity: numOrNull(raw.cao_edta_molarity) ?? 0.01,
    cao_stock_vol: numOrNull(raw.cao_stock_vol) ?? 250,
    cao_aliquot_vol: numOrNull(raw.cao_aliquot_vol) ?? 10,
    ppc_mgo_sample_wt_after_loi: numOrNull(raw.ppc_mgo_sample_wt_after_loi),
    mgo_br: numOrNull(raw.mgo_br),
    mgo_edta_molarity: numOrNull(raw.mgo_edta_molarity) ?? 0.01,
    mgo_stock_vol: numOrNull(raw.mgo_stock_vol) ?? 250,
    mgo_aliquot_vol: numOrNull(raw.mgo_aliquot_vol) ?? 10,
    confirmations: {
      mgo_factor_confirmed: Boolean(raw.confirmations?.mgo_factor_confirmed),
      sio2_convention_confirmed: Boolean(raw.confirmations?.sio2_convention_confirmed),
      ppc_perf_plus_confirmed: Boolean(raw.confirmations?.ppc_perf_plus_confirmed),
    },
  };
}

const SIO2_LABELS: Record<string, string> = {
  with_hf: 'With HF Residue',
  without_hf: 'Without HF Residue',
  difference: 'HF Volatilization Difference',
};

export const ChemicalBenchForm: React.FC<ChemicalBenchFormProps> = ({
  sampleId,
  requestNumber,
  sampleCode,
  productType,
  sampleDescription,
  sampleDate,
  testerName,
  formType,
  requestedTests,
  existingRecord,
  onSaved,
}) => {
  const { showSuccess, showError } = useConfirmationModal();
  const initialBackup = useMemo(
    () => readLocalDraftBackup<ChemicalBenchObservations & { reviewed_sections?: Record<string, boolean> }>(
      sampleId,
      formType,
      existingRecord?.updated_at
    ),
    [existingRecord?.updated_at, formType, sampleId]
  );
  const [obs, setObs] = useState<ChemicalBenchObservations>(() =>
    initialBackup ? { ...buildInitialObservations(existingRecord), ...initialBackup } : buildInitialObservations(existingRecord)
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
  const isOpc = formType === 'chemical_opc';
  const calc = useMemo(() => calculateChemicalBenchResults(formType, obs), [formType, obs]);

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
    formType,
    observations: obs,
    reviewedSections,
    initialUpdatedAt: existingRecord?.updated_at,
    isReadOnly,
  });

  const setNum = (sectionId: string, field: keyof ChemicalBenchObservations, value: string) => {
    markSectionDirty(sectionId);
    setObs((prev) => ({ ...prev, [field]: numOrNull(value) }));
  };

  const getSectionStatus = (sectionId: string, values: unknown[]): SectionStatus => {
    if (reviewedSections[sectionId]) return 'reviewed';
    const hasAny = values.some((v) => v !== null && v !== undefined && v !== '');
    return hasAny ? 'in_progress' : 'not_started';
  };

  const handleSaveOrSubmit = async (action: 'save_draft' | 'submit') => {
    if (action === 'submit') {
      const check = validateBenchSubmission({
        formType,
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
          formType,
          action,
          expectedUpdatedAt: lastUpdatedAtRef.current,
          observations: { ...obs, reviewed_sections: reviewedSections },
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showError({ title: 'Save Failed', message: data.error || 'Unable to save chemical bench data.' });
        return;
      }

      markManualSaved(data.record?.updated_at);
      broadcastWorkflowSync('requests');
      if (action === 'submit') broadcastWorkflowSync('approvals');

      showSuccess({
        title: action === 'submit' ? 'Results Submitted for Review' : 'Draft Saved',
        message:
          action === 'submit'
            ? `${isOpc ? 'Chemical Analysis — OPC' : 'Chemical Analysis — PPC'} for sample ${sampleCode} submitted to Technical Manager.`
            : 'Ongoing observations saved as draft.',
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
  const secTitleCls = 'text-[13px] font-bold text-slate-800 flex items-center gap-2';
  const secBorder = (incomplete: boolean, defaultCls = 'border-slate-200 bg-white') =>
    highlightIncomplete && incomplete ? 'border-2 border-rose-500 ring-1 ring-rose-300 bg-rose-50/20' : defaultCls;
  const confIncomplete =
    (reqSet.has('mgo') && !obs.confirmations?.mgo_factor_confirmed) ||
    (isOpc && reqSet.has('sio2') && !obs.confirmations?.sio2_convention_confirmed) ||
    (!isOpc && productType === 'PPC perf. +' && !obs.confirmations?.ppc_perf_plus_confirmed);

  const firstMissing = (pairs: [string, number | null][]): string | undefined => {
    for (const [k, v] of pairs) {
      if (v === null) return k;
    }
    return undefined;
  };

  const canPrint = useMemo(
    () =>
      isReadOnly ||
      validateBenchSubmission({
        formType,
        productType,
        requestedTests,
        observations: obs,
      }).valid,
    [formType, isReadOnly, obs, productType, requestedTests]
  );

  return (
    <div ref={formRootRef} className="space-y-3">
      {/* Compact Header & Testing Dates */}
      <div
        data-bench-section="dates"
        onKeyDown={(e) =>
          handleEnterKey(
            e,
            'dates',
            'Testing Dates',
            () => ({ valid: true }),
            () => []
          )
        }
        className={`rounded-lg border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 ${secBorder(!obs.testing_start_date || !obs.testing_completed_date)}`}
      >
        <div className="flex items-center gap-2">
          <FlaskConical className="w-4 h-4 text-blue-600 shrink-0" />
          <div>
            <h4 className="text-[14px] font-bold text-slate-900 leading-tight">
              {isOpc ? 'Chemical Analysis — OPC' : 'Chemical Analysis — PPC'}
            </h4>
            <p className="text-[11px] text-slate-500">
              Method: IS 4032 EDTA Complexometric &amp; Gravimetric &bull; Press <kbd className="px-1 py-0.2 bg-slate-100 border border-slate-300 rounded text-[10px]">Enter</kbd> to advance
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

      {/* 1. LOI */}
      {reqSet.has('loi') && (
        <div
          data-bench-section="loi"
          onKeyDown={(e) =>
            handleEnterKey(
              e,
              'loi',
              'Loss on Ignition (LOI)',
              () => {
                const miss = firstMissing([
                  ['loi_w1', obs.loi_w1],
                  ['loi_w2', obs.loi_w2],
                  ['loi_w3', obs.loi_w3],
                ]);
                if (miss) return { valid: false, firstInvalidField: miss };
                if ((obs.loi_w2 ?? 0) <= (obs.loi_w1 ?? 0)) return { valid: false, firstInvalidField: 'loi_w2' };
                return { valid: calc.loi !== null, firstInvalidField: 'loi_w3' };
              },
              () => [
                { label: 'Sample Wt (g)', value: toInputVal(obs.loi_sample_wt) || '—' },
                { label: 'W₁ Empty (g)', value: toInputVal(obs.loi_w1) },
                { label: 'W₂ + Sample (g)', value: toInputVal(obs.loi_w2) },
                { label: 'W₃ Ignited (g)', value: toInputVal(obs.loi_w3) },
                { label: 'Calculated LOI (%)', value: calc.loi !== null ? `${calc.loi.toFixed(2)}%` : '—', isResult: true },
              ]
            )
          }
          className={`rounded-lg border p-3 space-y-2 ${secBorder(calc.loi === null || calc.loi < 0 || calc.loi > 100)}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
            <div className="flex items-center gap-2">
              <h5 className={secTitleCls}>1. Loss on Ignition (LOI) &mdash; %</h5>
              <SectionStatusBadge status={getSectionStatus('loi', [obs.loi_sample_wt, obs.loi_w1, obs.loi_w2, obs.loi_w3])} />
            </div>
            <FractionFormula
              prefix="LOI (%)"
              numerator={<>(W<sub>2</sub> &minus; W<sub>3</sub>) &times; 100</>}
              denominator={<>W<sub>2</sub> &minus; W<sub>1</sub></>}
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            <div>
              <label className={lblCls}>Sample Wt (g)</label>
              <input type="number" step="0.0001" data-field="loi_sample_wt" disabled={isReadOnly} value={toInputVal(obs.loi_sample_wt)} onChange={(e) => setNum('loi', 'loi_sample_wt', e.target.value)} className={fieldCls('loi_sample_wt')} />
            </div>
            <div>
              <label className={lblCls}>W<sub>1</sub> Empty Crucible (g)</label>
              <input type="number" step="0.0001" data-field="loi_w1" disabled={isReadOnly} value={toInputVal(obs.loi_w1)} onChange={(e) => setNum('loi', 'loi_w1', e.target.value)} className={fieldCls('loi_w1')} />
            </div>
            <div>
              <label className={lblCls}>W<sub>2</sub> Crucible + Sample (g)</label>
              <input type="number" step="0.0001" data-field="loi_w2" disabled={isReadOnly} value={toInputVal(obs.loi_w2)} onChange={(e) => setNum('loi', 'loi_w2', e.target.value)} className={fieldCls('loi_w2')} />
            </div>
            <div>
              <label className={lblCls}>W<sub>3</sub> After Ignition (g)</label>
              <input type="number" step="0.0001" data-field="loi_w3" disabled={isReadOnly} value={toInputVal(obs.loi_w3)} onChange={(e) => setNum('loi', 'loi_w3', e.target.value)} className={fieldCls('loi_w3')} />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-sky-800 mb-0.5">LOI Result (%)</label>
              <input readOnly value={calc.loi !== null ? calc.loi.toFixed(2) : '—'} className={calcCls} />
            </div>
          </div>
        </div>
      )}

      {/* 2. IR & SO3 */}
      {(reqSet.has('ir') || reqSet.has('so3')) && (
        <div className="bg-white rounded-lg border border-slate-200 p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
            <h5 className={secTitleCls}>2. Insoluble Residue (IR) &amp; Sulphur Trioxide (SO<sub>3</sub>)</h5>
            <div className="flex flex-wrap items-center gap-2">
              {reqSet.has('ir') && (
                <FractionFormula prefix="IR (%)" numerator={<>(W<sub>2</sub> &minus; W<sub>1</sub>) &times; 100</>} denominator="Sample Wt" />
              )}
              {reqSet.has('so3') && (
                <FractionFormula prefix={<>SO<sub>3</sub> (%)</>} numerator={<>(W<sub>2</sub> &minus; W<sub>1</sub>) &times; 34.3</>} denominator="Sample Wt" />
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-end">
            <div
              data-bench-section="ir_so3_wt"
              onKeyDown={(e) =>
                handleEnterKey(e, 'ir_so3_wt', 'IR & SO₃ Sample Weight', () => ({ valid: true }), () => [])
              }
              className="lg:col-span-2"
            >
              <label className={lblCls}>Sample Wt (g)</label>
              <input type="number" step="0.0001" data-field="ir_so3_sample_wt" disabled={isReadOnly} value={toInputVal(obs.ir_so3_sample_wt)} onChange={(e) => { markSectionDirty('ir'); markSectionDirty('so3'); setNum('ir_so3_wt', 'ir_so3_sample_wt', e.target.value); }} className={fieldCls('ir_so3_sample_wt')} />
            </div>

            {reqSet.has('ir') && (
              <div
                data-bench-section="ir"
                onKeyDown={(e) =>
                  handleEnterKey(
                    e,
                    'ir',
                    'Insoluble Residue (IR)',
                    () => {
                      const miss = firstMissing([
                        ['ir_so3_sample_wt', obs.ir_so3_sample_wt],
                        ['ir_w1', obs.ir_w1],
                        ['ir_w2', obs.ir_w2],
                      ]);
                      if (miss) return { valid: false, firstInvalidField: miss };
                      return { valid: calc.ir !== null, firstInvalidField: 'ir_w2' };
                    },
                    () => [
                      { label: 'Sample Wt (g)', value: toInputVal(obs.ir_so3_sample_wt) },
                      { label: 'W₁ Empty (g)', value: toInputVal(obs.ir_w1) },
                      { label: 'W₂ Ignited (g)', value: toInputVal(obs.ir_w2) },
                      { label: 'IR Result (%)', value: calc.ir !== null ? `${calc.ir.toFixed(2)}%` : '—', isResult: true },
                    ]
                  )
                }
                className={`lg:col-span-5 p-2 rounded border space-y-1.5 ${secBorder(calc.ir === null || calc.ir < 0 || calc.ir > 100, 'bg-slate-50/70 border-slate-200')}`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-700">Insoluble Residue (IR)</span>
                  <SectionStatusBadge status={getSectionStatus('ir', [obs.ir_w1, obs.ir_w2])} />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className={lblCls}>IR W<sub>1</sub> Cru. (g)</label>
                    <input type="number" step="0.0001" data-field="ir_w1" disabled={isReadOnly} value={toInputVal(obs.ir_w1)} onChange={(e) => setNum('ir', 'ir_w1', e.target.value)} className={fieldCls('ir_w1')} />
                  </div>
                  <div>
                    <label className={lblCls}>IR W<sub>2</sub> Ign. (g)</label>
                    <input type="number" step="0.0001" data-field="ir_w2" disabled={isReadOnly} value={toInputVal(obs.ir_w2)} onChange={(e) => setNum('ir', 'ir_w2', e.target.value)} className={fieldCls('ir_w2')} />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-sky-800 mb-0.5">IR (%)</label>
                    <input readOnly value={calc.ir !== null ? calc.ir.toFixed(2) : '—'} className={calcCls} />
                  </div>
                </div>
              </div>
            )}

            {reqSet.has('so3') && (
              <div
                data-bench-section="so3"
                onKeyDown={(e) =>
                  handleEnterKey(
                    e,
                    'so3',
                    'Sulphur Trioxide (SO₃)',
                    () => {
                      const miss = firstMissing([
                        ['ir_so3_sample_wt', obs.ir_so3_sample_wt],
                        ['so3_w1', obs.so3_w1],
                        ['so3_w2', obs.so3_w2],
                      ]);
                      if (miss) return { valid: false, firstInvalidField: miss };
                      return { valid: calc.so3 !== null, firstInvalidField: 'so3_w2' };
                    },
                    () => [
                      { label: 'Sample Wt (g)', value: toInputVal(obs.ir_so3_sample_wt) },
                      { label: 'W₁ Empty (g)', value: toInputVal(obs.so3_w1) },
                      { label: 'W₂ Ignited (g)', value: toInputVal(obs.so3_w2) },
                      { label: 'SO₃ Result (%)', value: calc.so3 !== null ? `${calc.so3.toFixed(2)}%` : '—', isResult: true },
                    ]
                  )
                }
                className={`lg:col-span-5 p-2 rounded border space-y-1.5 ${secBorder(calc.so3 === null || calc.so3 < 0 || calc.so3 > 100, 'bg-slate-50/70 border-slate-200')}`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-700">Sulphur Trioxide (SO<sub>3</sub>)</span>
                  <SectionStatusBadge status={getSectionStatus('so3', [obs.so3_w1, obs.so3_w2])} />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className={lblCls}>SO<sub>3</sub> W<sub>1</sub> Cru. (g)</label>
                    <input type="number" step="0.0001" data-field="so3_w1" disabled={isReadOnly} value={toInputVal(obs.so3_w1)} onChange={(e) => setNum('so3', 'so3_w1', e.target.value)} className={fieldCls('so3_w1')} />
                  </div>
                  <div>
                    <label className={lblCls}>SO<sub>3</sub> W<sub>2</sub> Ign. (g)</label>
                    <input type="number" step="0.0001" data-field="so3_w2" disabled={isReadOnly} value={toInputVal(obs.so3_w2)} onChange={(e) => setNum('so3', 'so3_w2', e.target.value)} className={fieldCls('so3_w2')} />
                  </div>
                  <div>
                    <label className="block text-[12px] font-semibold text-sky-800 mb-0.5">SO<sub>3</sub> (%)</label>
                    <input readOnly value={calc.so3 !== null ? calc.so3.toFixed(2) : '—'} className={calcCls} />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. Chloride */}
      {reqSet.has('chloride') && (
        <div
          data-bench-section="chloride"
          onKeyDown={(e) =>
            handleEnterKey(
              e,
              'chloride',
              'Chloride (Cl⁻)',
              () => {
                const miss = firstMissing([
                  ['cl_sample_wt', obs.cl_sample_wt],
                  ['cl_v1_agno3', obs.cl_v1_agno3],
                  ['cl_n1_agno3', obs.cl_n1_agno3],
                  ['cl_v2_nh4scn', obs.cl_v2_nh4scn],
                  ['cl_n2_nh4scn', obs.cl_n2_nh4scn],
                ]);
                if (miss) return { valid: false, firstInvalidField: miss };
                return { valid: calc.chloride !== null, firstInvalidField: 'cl_n2_nh4scn' };
              },
              () => [
                { label: 'Sample Wt (g)', value: toInputVal(obs.cl_sample_wt) },
                { label: 'V₁ AgNO₃ (ml)', value: toInputVal(obs.cl_v1_agno3) },
                { label: 'V₂ NH₄SCN (ml)', value: toInputVal(obs.cl_v2_nh4scn) },
                { label: 'Chloride (%)', value: calc.chloride !== null ? `${calc.chloride.toFixed(4)}%` : '—', isResult: true },
              ]
            )
          }
          className={`rounded-lg border p-3 space-y-2 ${secBorder(calc.chloride === null || calc.chloride < 0 || calc.chloride > 100)}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
            <div className="flex items-center gap-2">
              <h5 className={secTitleCls}>3. Chloride (Cl<sup>&minus;</sup>) &mdash; %</h5>
              <SectionStatusBadge status={getSectionStatus('chloride', [obs.cl_sample_wt, obs.cl_v1_agno3, obs.cl_v2_nh4scn])} />
            </div>
            <FractionFormula
              prefix={<>Cl<sup>&minus;</sup> (%)</>}
              numerator={<>[(V<sub>1</sub> &times; N<sub>1</sub>) &minus; (V<sub>2</sub> &times; N<sub>2</sub>)] &times; 3.546</>}
              denominator="Sample Wt"
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
            <div>
              <label className={lblCls}>Sample Wt (g)</label>
              <input type="number" step="0.0001" data-field="cl_sample_wt" disabled={isReadOnly} value={toInputVal(obs.cl_sample_wt)} onChange={(e) => setNum('chloride', 'cl_sample_wt', e.target.value)} className={fieldCls('cl_sample_wt')} />
            </div>
            <div>
              <label className={lblCls}>V<sub>1</sub> AgNO<sub>3</sub> (ml)</label>
              <input type="number" step="0.01" data-field="cl_v1_agno3" disabled={isReadOnly} value={toInputVal(obs.cl_v1_agno3)} onChange={(e) => setNum('chloride', 'cl_v1_agno3', e.target.value)} className={fieldCls('cl_v1_agno3')} />
            </div>
            <div>
              <label className={lblCls}>N<sub>1</sub> AgNO<sub>3</sub> (N)</label>
              <input type="number" step="0.0001" data-field="cl_n1_agno3" disabled={isReadOnly} value={toInputVal(obs.cl_n1_agno3)} onChange={(e) => setNum('chloride', 'cl_n1_agno3', e.target.value)} className={fieldCls('cl_n1_agno3')} />
            </div>
            <div>
              <label className={lblCls}>V<sub>2</sub> NH<sub>4</sub>SCN B.R. (ml)</label>
              <input type="number" step="0.01" data-field="cl_v2_nh4scn" disabled={isReadOnly} value={toInputVal(obs.cl_v2_nh4scn)} onChange={(e) => setNum('chloride', 'cl_v2_nh4scn', e.target.value)} className={fieldCls('cl_v2_nh4scn')} />
            </div>
            <div>
              <label className={lblCls}>N<sub>2</sub> NH<sub>4</sub>SCN (N)</label>
              <input type="number" step="0.0001" data-field="cl_n2_nh4scn" disabled={isReadOnly} value={toInputVal(obs.cl_n2_nh4scn)} onChange={(e) => setNum('chloride', 'cl_n2_nh4scn', e.target.value)} className={fieldCls('cl_n2_nh4scn')} />
            </div>
            <div>
              <label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Cl<sup>&minus;</sup> Result (%)</label>
              <input readOnly value={calc.chloride !== null ? calc.chloride.toFixed(4) : '—'} className={calcCls} />
            </div>
          </div>
        </div>
      )}

      {/* 4. OPC Oxides */}
      {isOpc && (reqSet.has('sio2') || reqSet.has('fe2o3') || reqSet.has('al2o3') || reqSet.has('cao') || reqSet.has('mgo')) && (
        <div className="bg-white rounded-lg border border-slate-200 p-3 space-y-3">
          <div
            data-bench-section="main_wt"
            onKeyDown={(e) =>
              handleEnterKey(e, 'main_wt', 'Oxide Sample Weight', () => ({ valid: true }), () => [])
            }
            className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2"
          >
            <h5 className={secTitleCls}>
              4. Oxide Analysis (SiO<sub>2</sub>, Fe<sub>2</sub>O<sub>3</sub>, Al<sub>2</sub>O<sub>3</sub>, CaO, MgO)
            </h5>
            <div className="flex items-center gap-2">
              <label className="text-[12px] font-medium text-slate-600">
                Main Sample Wt (g) <span className="text-rose-500">*</span>
              </label>
              <input
                type="number"
                step="0.0001"
                data-field="main_sample_wt"
                disabled={isReadOnly}
                value={toInputVal(obs.main_sample_wt)}
                onChange={(e) => {
                  markSectionDirty('sio2');
                  markSectionDirty('fe2o3');
                  markSectionDirty('al2o3');
                  markSectionDirty('cao');
                  markSectionDirty('mgo');
                  setNum('main_wt', 'main_sample_wt', e.target.value);
                }}
                className={`${fieldCls('main_sample_wt')} !w-32`}
              />
            </div>
          </div>

          {/* SiO2 */}
          {reqSet.has('sio2') && (
            <div
              data-bench-section="sio2"
              onKeyDown={(e) =>
                handleEnterKey(
                  e,
                  'sio2',
                  'Silicon Dioxide (SiO₂)',
                  () => {
                    if (obs.main_sample_wt === null) return { valid: false, firstInvalidField: 'main_sample_wt' };
                    return { valid: calc.sio2 !== null, firstInvalidField: 'sio2_with_hf_w2' };
                  },
                  () => [
                    { label: 'No-HF (%)', value: calc.sio2_without_hf !== null ? `${calc.sio2_without_hf.toFixed(2)}%` : '—' },
                    { label: 'With-HF (%)', value: calc.sio2_with_hf !== null ? `${calc.sio2_with_hf.toFixed(2)}%` : '—' },
                    { label: 'Reported SiO₂ (%)', value: calc.sio2 !== null ? `${calc.sio2.toFixed(2)}%` : '—', isResult: true },
                  ]
                )
              }
              className={`p-2.5 rounded space-y-2 border ${secBorder(calc.sio2 === null || calc.sio2 < 0 || calc.sio2 > 100, 'border-slate-200 bg-slate-50/70')}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[12px] font-bold text-slate-800">Silicon Dioxide (SiO<sub>2</sub>)</span>
                  <SectionStatusBadge status={getSectionStatus('sio2', [obs.sio2_no_hf_w1, obs.sio2_with_hf_w1])} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <FractionFormula prefix={<>SiO<sub>2</sub> (%)</>} numerator={<>(W<sub>2</sub> &minus; W<sub>1</sub>) &times; 100</>} denominator="Sample Wt" />
                  <select
                    disabled={isReadOnly}
                    value={obs.sio2_convention || 'with_hf'}
                    onChange={(e) => { markSectionDirty('sio2'); setObs((p) => ({ ...p, sio2_convention: e.target.value as any })); }}
                    className="h-8 px-2 text-[12px] rounded border border-slate-300 bg-white font-medium text-slate-800"
                  >
                    <option value="with_hf">Report: With HF Residue</option>
                    <option value="without_hf">Report: Without HF Residue</option>
                    <option value="difference">Report: HF Volatilization Difference</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                <div><label className={lblCls}>No-HF W<sub>1</sub> (g)</label><input type="number" step="0.0001" data-field="sio2_no_hf_w1" disabled={isReadOnly} value={toInputVal(obs.sio2_no_hf_w1)} onChange={(e) => setNum('sio2', 'sio2_no_hf_w1', e.target.value)} className={fieldCls('sio2_no_hf_w1')} /></div>
                <div><label className={lblCls}>No-HF W<sub>2</sub> (g)</label><input type="number" step="0.0001" data-field="sio2_no_hf_w2" disabled={isReadOnly} value={toInputVal(obs.sio2_no_hf_w2)} onChange={(e) => setNum('sio2', 'sio2_no_hf_w2', e.target.value)} className={fieldCls('sio2_no_hf_w2')} /></div>
                <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">No-HF (%)</label><input readOnly value={calc.sio2_without_hf !== null ? calc.sio2_without_hf.toFixed(2) : '—'} className={calcCls} /></div>
                <div><label className={lblCls}>With-HF W<sub>1</sub> (g)</label><input type="number" step="0.0001" data-field="sio2_with_hf_w1" disabled={isReadOnly} value={toInputVal(obs.sio2_with_hf_w1)} onChange={(e) => setNum('sio2', 'sio2_with_hf_w1', e.target.value)} className={fieldCls('sio2_with_hf_w1')} /></div>
                <div><label className={lblCls}>With-HF W<sub>2</sub> (g)</label><input type="number" step="0.0001" data-field="sio2_with_hf_w2" disabled={isReadOnly} value={toInputVal(obs.sio2_with_hf_w2)} onChange={(e) => setNum('sio2', 'sio2_with_hf_w2', e.target.value)} className={fieldCls('sio2_with_hf_w2')} /></div>
                <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">With-HF (%)</label><input readOnly value={calc.sio2_with_hf !== null ? calc.sio2_with_hf.toFixed(2) : '—'} className={calcCls} /></div>
                <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">HF Diff (%)</label><input readOnly value={calc.sio2_hf_difference !== null ? calc.sio2_hf_difference.toFixed(2) : '—'} className={calcCls} /></div>
                <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Reported SiO<sub>2</sub> (%)</label><input readOnly value={calc.sio2 !== null ? calc.sio2.toFixed(2) : '—'} className={calcCls} /></div>
              </div>
            </div>
          )}

          {/* Fe2O3 */}
          {reqSet.has('fe2o3') && (
            <div
              data-bench-section="fe2o3"
              onKeyDown={(e) =>
                handleEnterKey(
                  e,
                  'fe2o3',
                  'Ferric Oxide (Fe₂O₃)',
                  () => {
                    if (obs.main_sample_wt === null) return { valid: false, firstInvalidField: 'main_sample_wt' };
                    const miss = firstMissing([['fe_br', obs.fe_br]]);
                    if (miss) return { valid: false, firstInvalidField: miss };
                    return { valid: calc.fe2o3 !== null, firstInvalidField: 'fe_br' };
                  },
                  () => [
                    { label: 'B.R. (ml)', value: toInputVal(obs.fe_br) },
                    { label: 'Dilution (D)', value: String(calc.fe_dilution_factor ?? '—') },
                    { label: 'Fe₂O₃ (%)', value: calc.fe2o3 !== null ? `${calc.fe2o3.toFixed(2)}%` : '—', isResult: true },
                  ]
                )
              }
              className={`p-2.5 rounded space-y-2 border ${secBorder(calc.fe2o3 === null || calc.fe2o3 < 0 || calc.fe2o3 > 100, 'border-slate-200 bg-slate-50/70')}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[12px] font-bold text-slate-800">Ferric Oxide (Fe<sub>2</sub>O<sub>3</sub>)</span>
                  <SectionStatusBadge status={getSectionStatus('fe2o3', [obs.fe_br])} />
                </div>
                <FractionFormula prefix={<>Fe<sub>2</sub>O<sub>3</sub> (%)</>} numerator={<>B.R. &times; 0.07985 &times; M<sub>EDTA</sub> &times; 100 &times; D</>} denominator="Sample Wt" />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                <div><label className={lblCls}>Fe<sub>2</sub>O<sub>3</sub> B.R. (ml)</label><input type="number" step="0.01" data-field="fe_br" disabled={isReadOnly} value={toInputVal(obs.fe_br)} onChange={(e) => setNum('fe2o3', 'fe_br', e.target.value)} className={fieldCls('fe_br')} /></div>
                <div><label className={lblCls}>EDTA Molarity (M)</label><input type="number" step="0.0001" data-field="fe_edta_molarity" disabled={isReadOnly} value={toInputVal(obs.fe_edta_molarity)} onChange={(e) => setNum('fe2o3', 'fe_edta_molarity', e.target.value)} className={fieldCls('fe_edta_molarity')} /></div>
                <div><label className={lblCls}>Stock Vol (ml)</label><input type="number" step="1" data-field="fe_stock_vol" disabled={isReadOnly} value={toInputVal(obs.fe_stock_vol)} onChange={(e) => setNum('fe2o3', 'fe_stock_vol', e.target.value)} className={fieldCls('fe_stock_vol')} /></div>
                <div><label className={lblCls}>Aliquot Vol (ml)</label><input type="number" step="1" data-field="fe_aliquot_vol" disabled={isReadOnly} value={toInputVal(obs.fe_aliquot_vol)} onChange={(e) => setNum('fe2o3', 'fe_aliquot_vol', e.target.value)} className={fieldCls('fe_aliquot_vol')} /></div>
                <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Dilution (D)</label><input readOnly value={calc.fe_dilution_factor ?? '—'} className={calcCls} /></div>
                <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Fe<sub>2</sub>O<sub>3</sub> (%)</label><input readOnly value={calc.fe2o3 !== null ? calc.fe2o3.toFixed(2) : '—'} className={calcCls} /></div>
              </div>
            </div>
          )}

          {/* Al2O3 */}
          {reqSet.has('al2o3') && (
            <div
              data-bench-section="al2o3"
              onKeyDown={(e) =>
                handleEnterKey(
                  e,
                  'al2o3',
                  'Aluminium Oxide (Al₂O₃)',
                  () => {
                    if (obs.main_sample_wt === null) return { valid: false, firstInvalidField: 'main_sample_wt' };
                    const miss = firstMissing([
                      ['al_edta_iron', obs.al_edta_iron],
                      ['al_excess_edta', obs.al_excess_edta],
                      ['al_back_edta', obs.al_back_edta],
                      ['al_tot_bino3', obs.al_tot_bino3],
                    ]);
                    if (miss) return { valid: false, firstInvalidField: miss };
                    return { valid: calc.al2o3 !== null, firstInvalidField: 'al_tot_bino3' };
                  },
                  () => [
                    { label: 'Tot EDTA (ml)', value: String(calc.al_tot_edta ?? '—') },
                    { label: 'Net B.R. (ml)', value: String(calc.al_br ?? '—') },
                    { label: 'Al₂O₃ (%)', value: calc.al2o3 !== null ? `${calc.al2o3.toFixed(2)}%` : '—', isResult: true },
                  ]
                )
              }
              className={`p-2.5 rounded space-y-2 border ${secBorder(calc.al2o3 === null || calc.al2o3 < 0 || calc.al2o3 > 100, 'border-slate-200 bg-slate-50/70')}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[12px] font-bold text-slate-800">Aluminium Oxide (Al<sub>2</sub>O<sub>3</sub>)</span>
                  <SectionStatusBadge status={getSectionStatus('al2o3', [obs.al_edta_iron, obs.al_excess_edta, obs.al_tot_bino3])} />
                </div>
                <FractionFormula prefix={<>Al<sub>2</sub>O<sub>3</sub> (%)</>} numerator={<>B.R. &times; 0.05098 &times; M<sub>EDTA</sub> &times; 100 &times; D</>} denominator="Sample Wt" />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                <div><label className={lblCls}>EDTA Iron (ml)</label><input type="number" step="0.01" data-field="al_edta_iron" disabled={isReadOnly} value={toInputVal(obs.al_edta_iron)} onChange={(e) => setNum('al2o3', 'al_edta_iron', e.target.value)} className={fieldCls('al_edta_iron')} /></div>
                <div><label className={lblCls}>Excess EDTA (ml)</label><input type="number" step="0.01" data-field="al_excess_edta" disabled={isReadOnly} value={toInputVal(obs.al_excess_edta)} onChange={(e) => setNum('al2o3', 'al_excess_edta', e.target.value)} className={fieldCls('al_excess_edta')} /></div>
                <div><label className={lblCls}>Back EDTA (ml)</label><input type="number" step="0.01" data-field="al_back_edta" disabled={isReadOnly} value={toInputVal(obs.al_back_edta)} onChange={(e) => setNum('al2o3', 'al_back_edta', e.target.value)} className={fieldCls('al_back_edta')} /></div>
                <div><label className={lblCls}>Tot BiNO<sub>3</sub> (ml)</label><input type="number" step="0.01" data-field="al_tot_bino3" disabled={isReadOnly} value={toInputVal(obs.al_tot_bino3)} onChange={(e) => setNum('al2o3', 'al_tot_bino3', e.target.value)} className={fieldCls('al_tot_bino3')} /></div>
                <div><label className={lblCls}>Factor E (BiNO<sub>3</sub>)</label><input type="number" step="0.001" data-field="al_e_factor" disabled={isReadOnly} value={toInputVal(obs.al_e_factor)} onChange={(e) => setNum('al2o3', 'al_e_factor', e.target.value)} className={fieldCls('al_e_factor')} /></div>
                <div><label className={lblCls}>EDTA Molarity (M)</label><input type="number" step="0.0001" data-field="al_edta_molarity" disabled={isReadOnly} value={toInputVal(obs.al_edta_molarity)} onChange={(e) => setNum('al2o3', 'al_edta_molarity', e.target.value)} className={fieldCls('al_edta_molarity')} /></div>
                <div><label className={lblCls}>Stock Vol (ml)</label><input type="number" step="1" data-field="al_stock_vol" disabled={isReadOnly} value={toInputVal(obs.al_stock_vol)} onChange={(e) => setNum('al2o3', 'al_stock_vol', e.target.value)} className={fieldCls('al_stock_vol')} /></div>
                <div><label className={lblCls}>Aliquot Vol (ml)</label><input type="number" step="1" data-field="al_aliquot_vol" disabled={isReadOnly} value={toInputVal(obs.al_aliquot_vol)} onChange={(e) => setNum('al2o3', 'al_aliquot_vol', e.target.value)} className={fieldCls('al_aliquot_vol')} /></div>
                <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Tot EDTA (ml)</label><input readOnly value={calc.al_tot_edta ?? '—'} className={calcCls} /></div>
                <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Net B.R. (ml)</label><input readOnly value={calc.al_br ?? '—'} className={calcCls} /></div>
                <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Dilution (D)</label><input readOnly value={calc.al_dilution_factor ?? '—'} className={calcCls} /></div>
                <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Al<sub>2</sub>O<sub>3</sub> (%)</label><input readOnly value={calc.al2o3 !== null ? calc.al2o3.toFixed(2) : '—'} className={calcCls} /></div>
              </div>
            </div>
          )}

          {/* CaO */}
          {(reqSet.has('cao') || reqSet.has('mgo')) && (
            <div
              data-bench-section="cao"
              onKeyDown={(e) =>
                handleEnterKey(
                  e,
                  'cao',
                  'Calcium Oxide (CaO)',
                  () => {
                    if (obs.main_sample_wt === null) return { valid: false, firstInvalidField: 'main_sample_wt' };
                    const miss = firstMissing([['cao_br', obs.cao_br]]);
                    if (miss) return { valid: false, firstInvalidField: miss };
                    return { valid: calc.cao !== null, firstInvalidField: 'cao_br' };
                  },
                  () => [
                    { label: 'CaO B.R. (ml)', value: toInputVal(obs.cao_br) },
                    { label: 'Dilution (D)', value: String(calc.cao_dilution_factor ?? '—') },
                    { label: 'CaO (%)', value: calc.cao !== null ? `${calc.cao.toFixed(2)}%` : '—', isResult: true },
                  ]
                )
              }
              className={`p-2.5 rounded space-y-2 border ${secBorder(reqSet.has('cao') ? (calc.cao === null || calc.cao < 0 || calc.cao > 100) : obs.cao_br === null, 'border-slate-200 bg-slate-50/70')}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[12px] font-bold text-slate-800">
                    Calcium Oxide (CaO) {!reqSet.has('cao') && '(Intermediate B.R. for MgO)'}
                  </span>
                  <SectionStatusBadge status={getSectionStatus('cao', [obs.cao_br])} />
                </div>
                <FractionFormula prefix="CaO (%)" numerator={<>B.R. &times; 0.05608 &times; M<sub>EDTA</sub> &times; 100 &times; D</>} denominator="Sample Wt" />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                <div><label className={lblCls}>CaO B.R. (ml)</label><input type="number" step="0.01" data-field="cao_br" disabled={isReadOnly} value={toInputVal(obs.cao_br)} onChange={(e) => { markSectionDirty('mgo'); setNum('cao', 'cao_br', e.target.value); }} className={fieldCls('cao_br')} /></div>
                <div><label className={lblCls}>EDTA Molarity (M)</label><input type="number" step="0.0001" data-field="cao_edta_molarity" disabled={isReadOnly} value={toInputVal(obs.cao_edta_molarity)} onChange={(e) => setNum('cao', 'cao_edta_molarity', e.target.value)} className={fieldCls('cao_edta_molarity')} /></div>
                <div><label className={lblCls}>Stock Vol (ml)</label><input type="number" step="1" data-field="cao_stock_vol" disabled={isReadOnly} value={toInputVal(obs.cao_stock_vol)} onChange={(e) => setNum('cao', 'cao_stock_vol', e.target.value)} className={fieldCls('cao_stock_vol')} /></div>
                <div><label className={lblCls}>Aliquot Vol (ml)</label><input type="number" step="1" data-field="cao_aliquot_vol" disabled={isReadOnly} value={toInputVal(obs.cao_aliquot_vol)} onChange={(e) => setNum('cao', 'cao_aliquot_vol', e.target.value)} className={fieldCls('cao_aliquot_vol')} /></div>
                <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Dilution (D)</label><input readOnly value={calc.cao_dilution_factor ?? '—'} className={calcCls} /></div>
                {reqSet.has('cao') && (
                  <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">CaO (%)</label><input readOnly value={calc.cao !== null ? calc.cao.toFixed(2) : '—'} className={calcCls} /></div>
                )}
              </div>
            </div>
          )}

          {/* MgO (OPC) */}
          {reqSet.has('mgo') && (
            <div
              data-bench-section="mgo"
              onKeyDown={(e) =>
                handleEnterKey(
                  e,
                  'mgo',
                  'Magnesium Oxide (MgO)',
                  () => {
                    if (obs.main_sample_wt === null) return { valid: false, firstInvalidField: 'main_sample_wt' };
                    const miss = firstMissing([
                      ['mgo_br', obs.mgo_br],
                      ['cao_br', obs.cao_br],
                    ]);
                    if (miss) return { valid: false, firstInvalidField: miss };
                    return { valid: calc.mgo !== null, firstInvalidField: 'mgo_br' };
                  },
                  () => [
                    { label: 'MgO B.R. (ml)', value: toInputVal(obs.mgo_br) },
                    { label: 'CaO B.R. (ml)', value: toInputVal(obs.cao_br) },
                    { label: 'MgO (%)', value: calc.mgo !== null ? `${calc.mgo.toFixed(2)}%` : '—', isResult: true },
                  ]
                )
              }
              className={`p-2.5 rounded space-y-2 border ${secBorder(calc.mgo === null || calc.mgo < 0 || calc.mgo > 100, 'border-slate-200 bg-slate-50/70')}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[12px] font-bold text-slate-800">Magnesium Oxide (MgO)</span>
                  <SectionStatusBadge status={getSectionStatus('mgo', [obs.mgo_br])} />
                </div>
                <FractionFormula prefix="MgO (%)" numerator={<>(B.R.<sub>MgO</sub> &minus; B.R.<sub>CaO</sub>) &times; 0.04032 &times; M<sub>EDTA</sub> &times; 100 &times; D</>} denominator="Sample Wt" />
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
                <div><label className={lblCls}>MgO B.R. (ml)</label><input type="number" step="0.01" data-field="mgo_br" disabled={isReadOnly} value={toInputVal(obs.mgo_br)} onChange={(e) => setNum('mgo', 'mgo_br', e.target.value)} className={fieldCls('mgo_br')} /></div>
                <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">CaO B.R. (ml)</label><input readOnly value={obs.cao_br ?? '—'} className={calcCls} /></div>
                <div><label className={lblCls}>EDTA Molarity (M)</label><input type="number" step="0.0001" data-field="mgo_edta_molarity" disabled={isReadOnly} value={toInputVal(obs.mgo_edta_molarity)} onChange={(e) => setNum('mgo', 'mgo_edta_molarity', e.target.value)} className={fieldCls('mgo_edta_molarity')} /></div>
                <div><label className={lblCls}>Stock Vol (ml)</label><input type="number" step="1" data-field="mgo_stock_vol" disabled={isReadOnly} value={toInputVal(obs.mgo_stock_vol)} onChange={(e) => setNum('mgo', 'mgo_stock_vol', e.target.value)} className={fieldCls('mgo_stock_vol')} /></div>
                <div><label className={lblCls}>Aliquot Vol (ml)</label><input type="number" step="1" data-field="mgo_aliquot_vol" disabled={isReadOnly} value={toInputVal(obs.mgo_aliquot_vol)} onChange={(e) => setNum('mgo', 'mgo_aliquot_vol', e.target.value)} className={fieldCls('mgo_aliquot_vol')} /></div>
                <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">Dilution (D)</label><input readOnly value={calc.mgo_dilution_factor ?? '—'} className={calcCls} /></div>
                <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">MgO (%)</label><input readOnly value={calc.mgo !== null ? calc.mgo.toFixed(2) : '—'} className={calcCls} /></div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5. PPC MgO */}
      {!isOpc && reqSet.has('mgo') && (
        <div
          data-bench-section="mgo"
          onKeyDown={(e) =>
            handleEnterKey(
              e,
              'mgo',
              'Magnesium Oxide (MgO) — PPC',
              () => {
                const miss = firstMissing([
                  ['ppc_mgo_sample_wt_after_loi', obs.ppc_mgo_sample_wt_after_loi],
                  ['cao_br', obs.cao_br],
                  ['mgo_br', obs.mgo_br],
                ]);
                if (miss) return { valid: false, firstInvalidField: miss };
                return { valid: calc.mgo !== null, firstInvalidField: 'mgo_br' };
              },
              () => [
                { label: 'Wt After LOI (g)', value: toInputVal(obs.ppc_mgo_sample_wt_after_loi) },
                { label: 'CaO B.R. (ml)', value: toInputVal(obs.cao_br) },
                { label: 'MgO B.R. (ml)', value: toInputVal(obs.mgo_br) },
                { label: 'MgO (%)', value: calc.mgo !== null ? `${calc.mgo.toFixed(2)}%` : '—', isResult: true },
              ]
            )
          }
          className={`rounded-lg border p-3 space-y-2 ${secBorder(calc.mgo === null || calc.mgo < 0 || calc.mgo > 100)}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
            <div>
              <div className="flex items-center gap-2">
                <h5 className={secTitleCls}>4. Magnesium Oxide (MgO) &mdash; PPC (IS 4032 Clause 7.2.1.1)</h5>
                <SectionStatusBadge status={getSectionStatus('mgo', [obs.ppc_mgo_sample_wt_after_loi, obs.cao_br, obs.mgo_br])} />
              </div>
              <p className="text-[11px] text-amber-700">
                Uses sample weight <strong>after LOI</strong> and requires intermediate <strong>CaO Burette Reading (ml)</strong>.
              </p>
            </div>
            <FractionFormula prefix="MgO (%)" numerator={<>(B.R.<sub>MgO</sub> &minus; B.R.<sub>CaO</sub>) &times; 0.04032 &times; M<sub>EDTA</sub> &times; 100 &times; D</>} denominator={<>Sample Wt<sub>after LOI</sub></>} />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-7 gap-2">
            <div><label className={lblCls}>Wt After LOI (g)</label><input type="number" step="0.0001" data-field="ppc_mgo_sample_wt_after_loi" disabled={isReadOnly} value={toInputVal(obs.ppc_mgo_sample_wt_after_loi)} onChange={(e) => setNum('mgo', 'ppc_mgo_sample_wt_after_loi', e.target.value)} className={fieldCls('ppc_mgo_sample_wt_after_loi')} /></div>
            <div><label className={lblCls}>CaO B.R. (ml)</label><input type="number" step="0.01" data-field="cao_br" disabled={isReadOnly} value={toInputVal(obs.cao_br)} onChange={(e) => setNum('mgo', 'cao_br', e.target.value)} className={fieldCls('cao_br')} /></div>
            <div><label className={lblCls}>MgO B.R. (ml)</label><input type="number" step="0.01" data-field="mgo_br" disabled={isReadOnly} value={toInputVal(obs.mgo_br)} onChange={(e) => setNum('mgo', 'mgo_br', e.target.value)} className={fieldCls('mgo_br')} /></div>
            <div><label className={lblCls}>EDTA Molarity (M)</label><input type="number" step="0.0001" data-field="mgo_edta_molarity" disabled={isReadOnly} value={toInputVal(obs.mgo_edta_molarity)} onChange={(e) => setNum('mgo', 'mgo_edta_molarity', e.target.value)} className={fieldCls('mgo_edta_molarity')} /></div>
            <div><label className={lblCls}>Stock Vol (ml)</label><input type="number" step="1" data-field="mgo_stock_vol" disabled={isReadOnly} value={toInputVal(obs.mgo_stock_vol)} onChange={(e) => setNum('mgo', 'mgo_stock_vol', e.target.value)} className={fieldCls('mgo_stock_vol')} /></div>
            <div><label className={lblCls}>Aliquot Vol (ml)</label><input type="number" step="1" data-field="mgo_aliquot_vol" disabled={isReadOnly} value={toInputVal(obs.mgo_aliquot_vol)} onChange={(e) => setNum('mgo', 'mgo_aliquot_vol', e.target.value)} className={fieldCls('mgo_aliquot_vol')} /></div>
            <div><label className="block text-[12px] font-semibold text-sky-800 mb-0.5">MgO (%)</label><input readOnly value={calc.mgo !== null ? calc.mgo.toFixed(2) : '—'} className={calcCls} /></div>
          </div>
        </div>
      )}

      {/* Method Confirmations */}
      {(reqSet.has('mgo') || (isOpc && reqSet.has('sio2')) || (!isOpc && productType === 'PPC perf. +')) && (
        <div className={`rounded-lg border px-3.5 py-2.5 space-y-1.5 ${secBorder(confIncomplete, 'border-amber-200 bg-amber-50/70')}`}>
          <div className="flex items-center gap-1.5 text-[12px] font-bold text-amber-900">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
            Formula &amp; Method Confirmations (Required Before Submission)
          </div>
          {reqSet.has('mgo') && (
            <label className="flex items-center gap-2 text-[12px] text-amber-900 cursor-pointer">
              <input type="checkbox" disabled={isReadOnly} checked={Boolean(obs.confirmations?.mgo_factor_confirmed)} onChange={(e) => setObs((p) => ({ ...p, confirmations: { ...p.confirmations, mgo_factor_confirmed: e.target.checked } }))} />
              <span>Confirm MgO EDTA factor is <strong>0.04032</strong> (original sheet omits decimal point).</span>
            </label>
          )}
          {isOpc && reqSet.has('sio2') && (
            <label className="flex items-center gap-2 text-[12px] text-amber-900 cursor-pointer">
              <input type="checkbox" disabled={isReadOnly} checked={Boolean(obs.confirmations?.sio2_convention_confirmed)} onChange={(e) => setObs((p) => ({ ...p, confirmations: { ...p.confirmations, sio2_convention_confirmed: e.target.checked } }))} />
              <span>Confirm SiO<sub>2</sub> reporting convention: <strong>{SIO2_LABELS[obs.sio2_convention || 'with_hf']}</strong>.</span>
            </label>
          )}
          {!isOpc && productType === 'PPC perf. +' && (
            <label className="flex items-center gap-2 text-[12px] text-amber-900 cursor-pointer">
              <input type="checkbox" disabled={isReadOnly} checked={Boolean(obs.confirmations?.ppc_perf_plus_confirmed)} onChange={(e) => setObs((p) => ({ ...p, confirmations: { ...p.confirmations, ppc_perf_plus_confirmed: e.target.checked } }))} />
              <span>Confirm PPC Chemical Bench Sheet is applicable to <strong>PPC perf. +</strong> per IS 1489 (Part 1).</span>
            </label>
          )}
        </div>
      )}

      {/* Compact Preview */}
      {showPreview && (
        <div className="bg-sky-50/50 rounded-lg border border-sky-200 p-3 space-y-1.5">
          <div className="text-[12px] font-bold text-sky-900 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-sky-700" />
            Calculated Results Summary
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2 text-xs">
            {reqSet.has('loi') && <div className="px-2 py-1 bg-white rounded border border-sky-200">LOI: <strong>{calc.loi ?? '—'}%</strong></div>}
            {reqSet.has('ir') && <div className="px-2 py-1 bg-white rounded border border-sky-200">IR: <strong>{calc.ir ?? '—'}%</strong></div>}
            {reqSet.has('so3') && <div className="px-2 py-1 bg-white rounded border border-sky-200">SO<sub>3</sub>: <strong>{calc.so3 ?? '—'}%</strong></div>}
            {reqSet.has('chloride') && <div className="px-2 py-1 bg-white rounded border border-sky-200">Cl<sup>&minus;</sup>: <strong>{calc.chloride ?? '—'}%</strong></div>}
            {isOpc && reqSet.has('sio2') && <div className="px-2 py-1 bg-white rounded border border-sky-200">SiO<sub>2</sub>: <strong>{calc.sio2 ?? '—'}%</strong></div>}
            {isOpc && reqSet.has('fe2o3') && <div className="px-2 py-1 bg-white rounded border border-sky-200">Fe<sub>2</sub>O<sub>3</sub>: <strong>{calc.fe2o3 ?? '—'}%</strong></div>}
            {isOpc && reqSet.has('al2o3') && <div className="px-2 py-1 bg-white rounded border border-sky-200">Al<sub>2</sub>O<sub>3</sub>: <strong>{calc.al2o3 ?? '—'}%</strong></div>}
            {isOpc && reqSet.has('cao') && <div className="px-2 py-1 bg-white rounded border border-sky-200">CaO: <strong>{calc.cao ?? '—'}%</strong></div>}
            {reqSet.has('mgo') && <div className="px-2 py-1 bg-white rounded border border-sky-200">MgO: <strong>{calc.mgo ?? '—'}%</strong></div>}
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
        formType={formType}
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
