'use client';

import React, { useMemo, useState } from 'react';
import { Printer, X } from 'lucide-react';
import type { BenchFormType, CementProductType, LaboratoryRecord } from '@/types';
import {
  calculateChemicalBenchResults,
  calculateMechanicalBenchResults,
  type ChemicalBenchObservations,
  type MechanicalBenchObservations,
} from '@/lib/laboratory/benchDataEngine';
import { DEFAULT_CHITTORTECH_LAB_ADDRESS } from '@/lib/laboratory/serviceRequestConstants';
import { formatDateDDMMYYYY } from '@/lib/laboratory/exportService';
import { formatWeight4 } from './WeightInput';

interface BenchPrintPreviewModalProps {
  open: boolean;
  onClose: () => void;
  formType: BenchFormType;
  requestNumber: string;
  sampleCode: string;
  productType: CementProductType;
  sampleDescription?: string | null;
  sampleDate?: string | null;
  testerName: string;
  requestedTests: string[];
  observations: Record<string, any>;
  existingRecord?: LaboratoryRecord | null;
}

function formatISTDateTime(iso?: string | Date | null): string {
  if (!iso) return '—';
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function formatStatusLabel(status?: string | null): string {
  if (!status || status === 'draft') return 'Draft (Unsubmitted)';
  if (status === 'pending_technical_review') return 'Pending Technical Review';
  if (status === 'pending_qa_approval') return 'Pending QA Approval';
  if (status === 'returned_for_correction') return 'Returned for Correction';
  if (status === 'finalized') return 'Finalized & Locked (QA Approved)';
  return status.replace(/_/g, ' ');
}

export const BenchPrintPreviewModal: React.FC<BenchPrintPreviewModalProps> = ({
  open,
  onClose,
  formType,
  requestNumber,
  sampleCode,
  productType,
  sampleDescription,
  sampleDate,
  testerName,
  requestedTests,
  observations,
  existingRecord,
}) => {
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>(
    formType === 'mechanical' ? 'landscape' : 'portrait'
  );

  const reqSet = useMemo(() => new Set(requestedTests), [requestedTests]);
  const isChem = formType === 'chemical_opc' || formType === 'chemical_ppc';
  const isOpc = formType === 'chemical_opc';

  const chemCalc = useMemo(
    () =>
      isChem
        ? calculateChemicalBenchResults(formType, observations as Partial<ChemicalBenchObservations>)
        : null,
    [formType, isChem, observations]
  );

  const mechCalc = useMemo(
    () =>
      formType === 'mechanical'
        ? calculateMechanicalBenchResults(observations as Partial<MechanicalBenchObservations>)
        : null,
    [formType, observations]
  );

  if (!open) return null;

  const wfStatus = existingRecord?.workflow_status || 'draft';
  const isFinalApproved = wfStatus === 'finalized';
  const printTimestamp = formatISTDateTime(new Date());

  const formTitle =
    formType === 'chemical_opc'
      ? 'Laboratory Bench Data Record — Chemical Analysis (OPC)'
      : formType === 'chemical_ppc'
      ? 'Laboratory Bench Data Record — Chemical Analysis (PPC)'
      : 'Laboratory Bench Data Record — Mechanical Testing';

  const testMethod = isChem
    ? 'IS 4032:1985 (RA 2019) — Chemical Analysis of Hydraulic Cement'
    : 'IS 4031 (Parts 2, 3, 4, 5 & 6) — Physical & Mechanical Testing of Cement';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex flex-col items-center justify-start overflow-y-auto p-4 sm:p-6">
      {/* Dynamic Print CSS: hides all dashboard chrome and formats A4 page */}
      <style>{`
        @media print {
          @page {
            size: A4 ${orientation};
            margin: 10mm;
          }
          body * {
            visibility: hidden !important;
          }
          #ct-bench-print-sheet,
          #ct-bench-print-sheet * {
            visibility: visible !important;
          }
          #ct-bench-print-sheet {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            width: 100% !important;
            box-shadow: none !important;
            border: none !important;
            margin: 0 !important;
            padding: 0 !important;
          }
          .ct-print-avoid-break {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
          }
          .ct-no-print {
            display: none !important;
          }
        }
      `}</style>

      {/* Preview Toolbar (hidden when printing) */}
      <div className="ct-no-print w-full max-w-5xl bg-white rounded-lg border border-slate-200 shadow-md px-4 py-2.5 mb-4 flex flex-wrap items-center justify-between gap-3 sticky top-0 z-10">
        <div className="flex items-center gap-2">
          <Printer className="w-4 h-4 text-blue-600" />
          <span className="text-xs font-bold text-slate-900">A4 Print Preview</span>
          <span className="text-[11px] text-slate-500">&bull; {formTitle}</span>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded border border-slate-200 overflow-hidden text-xs">
            <button
              type="button"
              onClick={() => setOrientation('portrait')}
              className={`px-2.5 py-1 font-semibold ${
                orientation === 'portrait' ? 'bg-blue-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              Portrait
            </button>
            <button
              type="button"
              onClick={() => setOrientation('landscape')}
              className={`px-2.5 py-1 font-semibold ${
                orientation === 'landscape' ? 'bg-blue-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              Landscape
            </button>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / Save as PDF
          </button>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
          >
            <X className="w-3.5 h-3.5" />
            Close
          </button>
        </div>
      </div>

      {/* Printable A4 Sheet */}
      <div
        id="ct-bench-print-sheet"
        className={`bg-white border border-slate-300 shadow-lg text-slate-900 p-6 space-y-4 w-full ${
          orientation === 'landscape' ? 'max-w-[1120px]' : 'max-w-[820px]'
        }`}
      >
        {/* ChittorTech Header */}
        <div className="border-b-2 border-slate-800 pb-3 flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-base font-extrabold tracking-tight text-slate-900">
              ChittorTech QA Laboratories
            </div>
            <div className="text-[11px] text-slate-600">{DEFAULT_CHITTORTECH_LAB_ADDRESS}</div>
            <div className="text-xs font-bold text-blue-900 mt-1">{formTitle}</div>
          </div>
          <div className="text-right text-[11px] text-slate-600 space-y-0.5">
            <div><strong>Printed On:</strong> {printTimestamp} IST</div>
            <div><strong>Approval Status:</strong> {formatStatusLabel(wfStatus)}</div>
          </div>
        </div>

        {/* Unapproved Watermark Banner */}
        {!isFinalApproved && (
          <div className="border-2 border-rose-600 bg-rose-50 px-3 py-2 text-center">
            <div className="text-xs font-extrabold tracking-wider text-rose-800 uppercase">
              UNAPPROVED &mdash; FOR INTERNAL REVIEW ONLY
            </div>
            <div className="text-[10px] text-rose-700">
              This printed bench data record has not received final QA Manager approval and is not an official test certificate.
            </div>
          </div>
        )}

        {/* Sample & Request Metadata Table */}
        <table className="w-full border-collapse border border-slate-300 text-[11px] ct-print-avoid-break">
          <tbody>
            <tr>
              <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold w-1/6">Request Number</td>
              <td className="border border-slate-300 px-2.5 py-1.5 font-mono font-bold w-1/3">{requestNumber}</td>
              <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold w-1/6">Sample Code</td>
              <td className="border border-slate-300 px-2.5 py-1.5 font-mono font-bold w-1/3">{sampleCode}</td>
            </tr>
            <tr>
              <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold">Product Name</td>
              <td className="border border-slate-300 px-2.5 py-1.5 font-semibold">{productType}</td>
              <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold">Sample Description</td>
              <td className="border border-slate-300 px-2.5 py-1.5">{sampleDescription || '—'}</td>
            </tr>
            <tr>
              <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold">Tester / Chemist</td>
              <td className="border border-slate-300 px-2.5 py-1.5">{testerName}</td>
              <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold">Sample Date</td>
              <td className="border border-slate-300 px-2.5 py-1.5">{formatDateDDMMYYYY(sampleDate)}</td>
            </tr>
            <tr>
              <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold">Testing Start Date</td>
              <td className="border border-slate-300 px-2.5 py-1.5">{formatDateDDMMYYYY(observations.testing_start_date)}</td>
              <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold">Testing Completed</td>
              <td className="border border-slate-300 px-2.5 py-1.5">{formatDateDDMMYYYY(observations.testing_completed_date)}</td>
            </tr>
            <tr>
              <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold">Test Method</td>
              <td className="border border-slate-300 px-2.5 py-1.5" colSpan={3}>{testMethod}</td>
            </tr>
          </tbody>
        </table>

        {/* Chemical Bench Data Table (OPC & PPC) */}
        {isChem && chemCalc && (
          <table className="w-full border-collapse border border-slate-300 text-[11px]">
            <thead>
              <tr className="bg-slate-100 text-slate-800 font-bold">
                <th className="border border-slate-300 px-2 py-1.5 text-left">Parameter</th>
                <th className="border border-slate-300 px-2 py-1.5 text-left">Recorded Raw Observations &amp; Intermediates</th>
                <th className="border border-slate-300 px-2 py-1.5 text-left">Formula</th>
                <th className="border border-slate-300 px-2 py-1.5 text-right">Final Result</th>
              </tr>
            </thead>
            <tbody>
              {reqSet.has('loi') && (
                <tr className="ct-print-avoid-break">
                  <td className="border border-slate-300 px-2 py-1.5 font-semibold">Loss on Ignition (LOI)</td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono">
                    Wt: {formatWeight4(observations.loi_sample_wt)} g | W₁: {formatWeight4(observations.loi_w1)} g | W₂: {formatWeight4(observations.loi_w2)} g | W₃: {formatWeight4(observations.loi_w3)} g
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">((W₂ &minus; W₃) &times; 100) / (W₂ &minus; W₁)</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-bold">{chemCalc.loi !== null ? `${chemCalc.loi.toFixed(2)} %` : '—'}</td>
                </tr>
              )}
              {reqSet.has('ir') && (
                <tr className="ct-print-avoid-break">
                  <td className="border border-slate-300 px-2 py-1.5 font-semibold">Insoluble Residue (IR)</td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono">
                    Sample Wt: {formatWeight4(observations.ir_so3_sample_wt)} g | W₁: {formatWeight4(observations.ir_w1)} g | W₂: {formatWeight4(observations.ir_w2)} g
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">((W₂ &minus; W₁) &times; 100) / Wt</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-bold">{chemCalc.ir !== null ? `${chemCalc.ir.toFixed(2)} %` : '—'}</td>
                </tr>
              )}
              {reqSet.has('so3') && (
                <tr className="ct-print-avoid-break">
                  <td className="border border-slate-300 px-2 py-1.5 font-semibold">Sulphur Trioxide (SO₃)</td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono">
                    Sample Wt: {formatWeight4(observations.ir_so3_sample_wt)} g | W₁: {formatWeight4(observations.so3_w1)} g | W₂: {formatWeight4(observations.so3_w2)} g
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">((W₂ &minus; W₁) &times; 34.3) / Wt</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-bold">{chemCalc.so3 !== null ? `${chemCalc.so3.toFixed(2)} %` : '—'}</td>
                </tr>
              )}
              {reqSet.has('chloride') && (
                <tr className="ct-print-avoid-break">
                  <td className="border border-slate-300 px-2 py-1.5 font-semibold">Chloride (Cl⁻)</td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono">
                    Wt: {formatWeight4(observations.cl_sample_wt)} g | V₁: {observations.cl_v1_agno3 ?? '—'} ml (N₁={observations.cl_n1_agno3 ?? '—'}) | V₂: {observations.cl_v2_nh4scn ?? '—'} ml (N₂={observations.cl_n2_nh4scn ?? '—'})
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">[((V₁&times;N₁)&minus;(V₂&times;N₂)) &times; 3.546] / Wt</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-bold">{chemCalc.chloride !== null ? `${chemCalc.chloride.toFixed(4)} %` : '—'}</td>
                </tr>
              )}
              {isOpc && reqSet.has('sio2') && (
                <tr className="ct-print-avoid-break">
                  <td className="border border-slate-300 px-2 py-1.5 font-semibold">Silicon Dioxide (SiO₂)</td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono">
                    Wt: {formatWeight4(observations.main_sample_wt)} g | No-HF: {chemCalc.sio2_without_hf ?? '—'}% (W₁={formatWeight4(observations.sio2_no_hf_w1)}, W₂={formatWeight4(observations.sio2_no_hf_w2)}) | With-HF: {chemCalc.sio2_with_hf ?? '—'}% (W₁={formatWeight4(observations.sio2_with_hf_w1)}, W₂={formatWeight4(observations.sio2_with_hf_w2)})
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">((W₂ &minus; W₁) &times; 100) / Wt ({observations.sio2_convention || 'with_hf'})</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-bold">{chemCalc.sio2 !== null ? `${chemCalc.sio2.toFixed(2)} %` : '—'}</td>
                </tr>
              )}
              {isOpc && reqSet.has('fe2o3') && (
                <tr className="ct-print-avoid-break">
                  <td className="border border-slate-300 px-2 py-1.5 font-semibold">Ferric Oxide (Fe₂O₃)</td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono">
                    Wt: {formatWeight4(observations.main_sample_wt)} g | B.R.: {observations.fe_br ?? '—'} ml | M: {observations.fe_edta_molarity ?? '—'} | D: {chemCalc.fe_dilution_factor ?? '—'}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">(B.R. &times; 0.07985 &times; M &times; 100 &times; D) / Wt</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-bold">{chemCalc.fe2o3 !== null ? `${chemCalc.fe2o3.toFixed(2)} %` : '—'}</td>
                </tr>
              )}
              {isOpc && reqSet.has('al2o3') && (
                <tr className="ct-print-avoid-break">
                  <td className="border border-slate-300 px-2 py-1.5 font-semibold">Aluminium Oxide (Al₂O₃)</td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono">
                    Tot EDTA: {chemCalc.al_tot_edta ?? '—'} ml (Fe={observations.al_edta_iron ?? '—'}, Exc={observations.al_excess_edta ?? '—'}, Back={observations.al_back_edta ?? '—'}) | BiNO₃: {observations.al_tot_bino3 ?? '—'} ml (E={observations.al_e_factor ?? '—'}) | Net B.R.: {chemCalc.al_br ?? '—'} ml | D: {chemCalc.al_dilution_factor ?? '—'}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">(B.R. &times; 0.05098 &times; M &times; 100 &times; D) / Wt</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-bold">{chemCalc.al2o3 !== null ? `${chemCalc.al2o3.toFixed(2)} %` : '—'}</td>
                </tr>
              )}
              {isOpc && reqSet.has('cao') && (
                <tr className="ct-print-avoid-break">
                  <td className="border border-slate-300 px-2 py-1.5 font-semibold">Calcium Oxide (CaO)</td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono">
                    Wt: {formatWeight4(observations.main_sample_wt)} g | B.R.: {observations.cao_br ?? '—'} ml | M: {observations.cao_edta_molarity ?? '—'} | D: {chemCalc.cao_dilution_factor ?? '—'}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">(B.R. &times; 0.05608 &times; M &times; 100 &times; D) / Wt</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-bold">{chemCalc.cao !== null ? `${chemCalc.cao.toFixed(2)} %` : '—'}</td>
                </tr>
              )}
              {reqSet.has('mgo') && (
                <tr className="ct-print-avoid-break">
                  <td className="border border-slate-300 px-2 py-1.5 font-semibold">Magnesium Oxide (MgO)</td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono">
                    Wt{!isOpc ? ' (After LOI)' : ''}: {formatWeight4(isOpc ? observations.main_sample_wt : observations.ppc_mgo_sample_wt_after_loi)} g | MgO B.R.: {observations.mgo_br ?? '—'} ml | CaO B.R.: {observations.cao_br ?? '—'} ml | M: {observations.mgo_edta_molarity ?? '—'} | D: {chemCalc.mgo_dilution_factor ?? '—'}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">((B.R.MgO &minus; B.R.CaO) &times; 0.04032 &times; M &times; 100 &times; D) / Wt</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-bold">{chemCalc.mgo !== null ? `${chemCalc.mgo.toFixed(2)} %` : '—'}</td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {/* Mechanical Bench Data Table */}
        {formType === 'mechanical' && mechCalc && (
          <table className="w-full border-collapse border border-slate-300 text-[11px]">
            <thead>
              <tr className="bg-slate-100 text-slate-800 font-bold">
                <th className="border border-slate-300 px-2 py-1.5 text-left">Parameter</th>
                <th className="border border-slate-300 px-2 py-1.5 text-left">Recorded Raw Observations &amp; Replicates</th>
                <th className="border border-slate-300 px-2 py-1.5 text-left">Formula</th>
                <th className="border border-slate-300 px-2 py-1.5 text-right">Final Result</th>
              </tr>
            </thead>
            <tbody>
              {mechCalc.consistency_avg_pct !== null && (
                <tr className="ct-print-avoid-break">
                  <td className="border border-slate-300 px-2 py-1.5 font-semibold">Normal Consistency</td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono">
                    {(observations.consistency_replicates || []).map((r: any, i: number) =>
                      `#${i + 1}: Wt=${formatWeight4(r.sample_wt_g)}g, Water=${r.water_taken_ml ?? '—'}ml, Pen=${r.plunger_penetration_mm ?? '—'}mm (${mechCalc.consistency_values[i] ?? '—'}%)`
                    ).join(' | ')}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">(Water &times; 100) / Sample Wt</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-bold">{mechCalc.consistency_avg_pct}%</td>
                </tr>
              )}
              {reqSet.has('fineness_blaine') && (
                <tr className="ct-print-avoid-break">
                  <td className="border border-slate-300 px-2 py-1.5 font-semibold">Fineness (Air Permeability)</td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono">
                    {(observations.fineness_replicates || []).map((r: any, i: number) =>
                      `#${i + 1}: t=${r.observed_time_sec ?? '—'}s, K=${r.apparatus_constant_k ?? '—'}, r=${r.cement_density_r ?? '—'} (${mechCalc.fineness_values[i] ?? '—'})`
                    ).join(' | ')}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">[(521.08 &times; K &times; &radic;t) &times; 0.1] / r</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-bold">{mechCalc.fineness_avg_m2_kg ?? '—'} m²/kg</td>
                </tr>
              )}
              {(reqSet.has('initial_setting_time') || reqSet.has('final_setting_time')) && (
                <tr className="ct-print-avoid-break">
                  <td className="border border-slate-300 px-2 py-1.5 font-semibold">Initial &amp; Final Setting Time</td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono">
                    Water Req: {mechCalc.setting_water_required_ml ?? '—'} ml | {(observations.setting_time_replicates || []).map((r: any, i: number) =>
                      `#${i + 1}: X=${r.water_added_dt || '—'}, Y=${r.initial_needle_dt || '—'}, Z=${r.final_needle_dt || '—'}`
                    ).join(' | ')}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">Initial = Y &minus; X; Final = Z &minus; X</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-bold">
                    IST: {mechCalc.initial_setting_avg_min ?? '—'} min<br />
                    FST: {mechCalc.final_setting_avg_min ?? '—'} min
                  </td>
                </tr>
              )}
              {reqSet.has('soundness_le_chatelier') && (
                <tr className="ct-print-avoid-break">
                  <td className="border border-slate-300 px-2 py-1.5 font-semibold">Le-Chatelier Soundness</td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono">
                    Water Req: {mechCalc.le_chatelier_water_required_ml ?? '—'} ml | {(observations.le_chatelier_replicates || []).map((r: any, i: number) =>
                      `#${i + 1}: x₁=${r.x1_before_mm ?? '—'}, x₂=${r.x2_after_mm ?? '—'} (${mechCalc.le_chatelier_values_mm[i] ?? '—'} mm)`
                    ).join(' | ')}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">{observations.le_chatelier_sign === 'x1_minus_x2' ? 'x₁ − x₂' : 'x₂ − x₁'}</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-bold">{mechCalc.le_chatelier_avg_mm ?? '—'} mm</td>
                </tr>
              )}
              {reqSet.has('soundness_autoclave') && (
                <tr className="ct-print-avoid-break">
                  <td className="border border-slate-300 px-2 py-1.5 font-semibold">Autoclave Soundness</td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono">
                    Water Req: {mechCalc.autoclave_water_required_ml ?? '—'} ml | {(observations.autoclave_replicates || []).map((r: any, i: number) =>
                      `#${i + 1}: X₁=${r.x1_ref_before ?? '—'}, X₂=${r.x2_spec_before ?? '—'}, X₃=${r.x3_ref_after ?? '—'}, X₄=${r.x4_spec_after ?? '—'}`
                    ).join(' | ')}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">[((X₁&minus;X₂)&minus;(X₃&minus;X₄)) &times; 0.002 &times; 100] / 250</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-bold">{mechCalc.autoclave_avg_pct ?? '—'} %</td>
                </tr>
              )}
              {(reqSet.has('cs_72h') || reqSet.has('cs_168h') || reqSet.has('cs_672h')) && (
                <tr className="ct-print-avoid-break">
                  <td className="border border-slate-300 px-2 py-1.5 font-semibold">Compressive Strength</td>
                  <td className="border border-slate-300 px-2 py-1.5 font-mono space-y-0.5">
                    <div>Sand: {formatWeight4(observations.cs_sand_wt_g)}g, Cement: {formatWeight4(observations.cs_cement_wt_g)}g, Water: {mechCalc.cs_water_required_ml ?? '—'}ml, Area: {mechCalc.cs_cube_area_mm2 ?? '—'} mm²</div>
                    {reqSet.has('cs_72h') && <div>3D (72±1h): Loads=[{(observations.cs_3d_loads_kn || []).join(', ')}] kN → [{mechCalc.cs_3d_strengths_mpa.join(', ')}] MPa (Avg: {mechCalc.cs_3d_avg_mpa ?? '—'} MPa)</div>}
                    {reqSet.has('cs_168h') && <div>7D (168±2h): Loads=[{(observations.cs_7d_loads_kn || []).join(', ')}] kN → [{mechCalc.cs_7d_strengths_mpa.join(', ')}] MPa (Avg: {mechCalc.cs_7d_avg_mpa ?? '—'} MPa)</div>}
                    {reqSet.has('cs_672h') && <div>28D (672±4h): Loads=[{(observations.cs_28d_loads_kn || []).join(', ')}] kN → [{mechCalc.cs_28d_strengths_mpa.join(', ')}] MPa (Avg: {mechCalc.cs_28d_avg_mpa ?? '—'} MPa)</div>}
                  </td>
                  <td className="border border-slate-300 px-2 py-1.5">(Load kN &times; 1000) / Area mm²</td>
                  <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-bold">
                    {reqSet.has('cs_72h') && <div>3D: {mechCalc.cs_3d_avg_mpa ?? '—'} MPa</div>}
                    {reqSet.has('cs_168h') && <div>7D: {mechCalc.cs_7d_avg_mpa ?? '—'} MPa</div>}
                    {reqSet.has('cs_672h') && <div>28D: {mechCalc.cs_28d_avg_mpa ?? '—'} MPa</div>}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {/* Analysed By / Checked By / Approved By Footer with Physical Signature Space */}
        <div className="grid grid-cols-3 gap-3 pt-4 border-t border-slate-300 text-[11px] ct-print-avoid-break">
          <div className="border border-slate-300 rounded p-2.5 flex flex-col justify-between min-h-[104px]">
            <div>
              <div className="text-slate-500 font-semibold uppercase text-[10px]">Analysed By (Tester)</div>
              <div className="font-bold text-slate-900 mt-0.5">{existingRecord?.submitted_by_name || testerName}</div>
              <div className="text-slate-500 text-[10px]">
                {existingRecord?.submitted_at ? formatISTDateTime(existingRecord.submitted_at) : 'Pending Submission'}
              </div>
            </div>
            <div className="pt-6">
              <div className="border-t border-dashed border-slate-400 pt-1 text-[10px] text-slate-500">
                Signature &amp; Date
              </div>
            </div>
          </div>
          <div className="border border-slate-300 rounded p-2.5 flex flex-col justify-between min-h-[104px]">
            <div>
              <div className="text-slate-500 font-semibold uppercase text-[10px]">Checked By (Technical Manager)</div>
              <div className="font-bold text-slate-900 mt-0.5">{existingRecord?.tech_reviewed_by_name || 'Pending Technical Review'}</div>
              <div className="text-slate-500 text-[10px]">
                {existingRecord?.tech_reviewed_at ? formatISTDateTime(existingRecord.tech_reviewed_at) : '—'}
              </div>
            </div>
            <div className="pt-6">
              <div className="border-t border-dashed border-slate-400 pt-1 text-[10px] text-slate-500">
                Signature &amp; Date
              </div>
            </div>
          </div>
          <div className="border border-slate-300 rounded p-2.5 flex flex-col justify-between min-h-[104px]">
            <div>
              <div className="text-slate-500 font-semibold uppercase text-[10px]">Final Approval (QA Manager)</div>
              <div className="font-bold text-slate-900 mt-0.5">{existingRecord?.qa_reviewed_by_name || 'Pending QA Approval'}</div>
              <div className="text-slate-500 text-[10px]">
                {existingRecord?.qa_reviewed_at ? formatISTDateTime(existingRecord.qa_reviewed_at) : '—'}
              </div>
            </div>
            <div className="pt-6">
              <div className="border-t border-dashed border-slate-400 pt-1 text-[10px] text-slate-500">
                Signature &amp; Date
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

