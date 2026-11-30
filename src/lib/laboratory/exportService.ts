import { LaboratoryRecord } from '@/types';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { calculateBoguePhases } from './bogueEngine';
import { getWorkflowStatusMeta } from './approvalWorkflow';
import {
  calculateChemicalBenchResults,
  calculateMechanicalBenchResults,
  type ChemicalBenchObservations,
  type MechanicalBenchObservations,
} from './benchDataEngine';

function fmtWeight4(v: unknown): string {
  if (v === null || v === undefined || v === '') return '-';
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(4) : '-';
}

function fmtVal(v: unknown, decimals?: number): string {
  if (v === null || v === undefined || v === '') return '-';
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  return decimals !== undefined ? n.toFixed(decimals) : String(n);
}

function fmtIstDateTime(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '-';
  return (
    d
      .toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }) + ' IST'
  );
}

export interface ReportMeta {
  title?: string;
  userName?: string;
  userEmail?: string;
  plantName?: string;
  periodLabel?: string;
  category?: string;
}

/**
 * Calculates sum of the chemical oxides for a record
 */
export function calculateOxideSum(record: Partial<LaboratoryRecord>): number {
  const values = [
    record.loi,
    record.ir,
    record.so3,
    record.silica,
    record.alumina,
    record.iron,
    record.lime,
    record.magnesia,
    record.k2o,
    record.na2o,
    record.chloride,
  ];
  const sum = values.reduce<number>((acc, v) => {
    return v !== null && v !== undefined && !isNaN(Number(v)) ? acc + Number(v) : acc;
  }, 0);
  return Number(sum.toFixed(2));
}

/**
 * Calculates Total Equivalent Alkalis: Na2O_eq = Na2O + 0.658 * K2O
 * Low-alkali cement limit (ASTM C150 / IS 269): <= 0.60%
 */
export function calculateEquivalentAlkali(
  na2o?: number | null,
  k2o?: number | null
): number | null {
  const hasNa = na2o !== null && na2o !== undefined && !isNaN(Number(na2o));
  const hasK = k2o !== null && k2o !== undefined && !isNaN(Number(k2o));
  if (!hasNa && !hasK) return null;
  const na = hasNa ? Number(na2o) : 0;
  const k = hasK ? Number(k2o) : 0;
  return Number((na + 0.658 * k).toFixed(3));
}

/**
 * Generate Professional Industrial PDF Report
 */
export function generatePdfDocument(records: LaboratoryRecord[], meta: ReportMeta = {}): jsPDF {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const currentDate = new Date().toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  // 1. Top Header Banner
  doc.setFillColor(15, 23, 42); // slate-900 (ChittorTech Navy)
  doc.rect(0, 0, pageWidth, 24, 'F');

  // Title
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('ChittorTech QA Laboratory Management System', 14, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(148, 163, 184); // slate-400
  doc.text('Industrial Quality Assurance & Cement Chemical Analysis Report', 14, 18);

  doc.setFontSize(8);
  doc.text(`Generated: ${currentDate}`, pageWidth - 14, 18, { align: 'right' });

  // 2. Metadata Information Block
  doc.setFillColor(248, 250, 252); // slate-50
  doc.setDrawColor(226, 232, 240); // slate-200
  doc.roundedRect(14, 28, pageWidth - 28, 20, 2, 2, 'FD');

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'bold');

  // Col 1
  doc.text('Facility / Plant:', 18, 35);
  doc.setFont('helvetica', 'normal');
  doc.text(meta.plantName || 'Integrated Materials QA Plant', 45, 35);

  doc.setFont('helvetica', 'bold');
  doc.text('Reporting Period:', 18, 42);
  doc.setFont('helvetica', 'normal');
  doc.text(meta.periodLabel || 'All Historical Records', 45, 42);

  // Col 2
  doc.setFont('helvetica', 'bold');
  doc.text('Category Filter:', 120, 35);
  doc.setFont('helvetica', 'normal');
  doc.text(meta.category || 'All Categories (Ball Mill, Clinker, etc.)', 148, 35);

  doc.setFont('helvetica', 'bold');
  doc.text('Total Records:', 120, 42);
  doc.setFont('helvetica', 'normal');
  doc.text(`${records.length} logged testing samples`, 148, 42);

  // Col 3
  doc.setFont('helvetica', 'bold');
  doc.text('Authorized User:', 202, 35);
  doc.setFont('helvetica', 'normal');
  doc.text(meta.userName || meta.userEmail || 'QA Chemist', 232, 35);

  doc.setFont('helvetica', 'bold');
  doc.text('Compliance:', 202, 42);
  doc.setFont('helvetica', 'normal');
  doc.text('ISO / ASTM / BIS QA Protocol', 232, 42);

  // 3. Structured Data Table in exact standard parameter sequence:
  // LOI -> IR -> SO3 -> SiO2 -> Al2O3 -> Fe2O3 -> CaO -> MgO -> K2O -> Na2O -> Chloride
  const tableHeaders = [
    'Date (DD-MM-YYYY)',
    'Category',
    'Sample',
    'Shift',
    'LOI %',
    'IR %',
    'SO3 %',
    'SiO2 %',
    'Al2O3 %',
    'Fe2O3 %',
    'CaO %',
    'MgO %',
    'K2O %',
    'Na2O %',
    'Cl- %',
    'f-CaO %',
    'Total %',
  ];

  const tableRows = records.map((r) => {
    const total = calculateOxideSum(r);
    return [
      formatDateDDMMYYYY(r.test_date),
      r.category,
      r.sample_id || '-',
      r.shift || '-',
      r.loi !== null ? Number(r.loi).toFixed(2) : '-',
      r.ir !== null ? Number(r.ir).toFixed(2) : '-',
      r.so3 !== null ? Number(r.so3).toFixed(2) : '-',
      r.silica !== null ? Number(r.silica).toFixed(2) : '-',
      r.alumina !== null ? Number(r.alumina).toFixed(2) : '-',
      r.iron !== null ? Number(r.iron).toFixed(2) : '-',
      r.lime !== null ? Number(r.lime).toFixed(2) : '-',
      r.magnesia !== null ? Number(r.magnesia).toFixed(2) : '-',
      r.k2o !== null && r.k2o !== undefined ? Number(r.k2o).toFixed(2) : '-',
      r.na2o !== null && r.na2o !== undefined ? Number(r.na2o).toFixed(2) : '-',
      r.chloride !== null ? Number(r.chloride).toFixed(4) : '-',
      r.free_lime !== null && r.free_lime !== undefined ? Number(r.free_lime).toFixed(2) : '-',
      total > 0 ? `${total.toFixed(2)}%` : '-',
    ];
  });

  autoTable(doc, {
    startY: 52,
    head: [tableHeaders],
    body: tableRows,
    theme: 'grid',
    headStyles: {
      fillColor: [30, 41, 59], // slate-800
      textColor: [255, 255, 255],
      fontSize: 8,
      fontStyle: 'bold',
      halign: 'center',
    },
    bodyStyles: {
      fontSize: 8,
      textColor: [30, 41, 59],
      halign: 'center',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { halign: 'left', cellWidth: 22 }, // Date
      1: { halign: 'left', cellWidth: 28 }, // Category
      2: { cellWidth: 18 },
      3: { cellWidth: 16 },
    },
    margin: { left: 14, right: 14 },
    didDrawPage: (data) => {
      // Clean Footer with Page Numbers
      const pageStr = `Page ${doc.internal.pages.length - 1}`;
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text(
        '© ChittorTech QA Laboratory Management System • Official Industrial Record • Confidential',
        14,
        pageHeight - 6
      );
      doc.text(pageStr, pageWidth - 14, pageHeight - 6, { align: 'right' });
    },
  });

  // 4. Detailed Per-Record Laboratory Bench & Analysis Pages
  const drawFooter = () => {
    const pageStr = `Page ${doc.internal.pages.length - 1}`;
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      'ChittorTech QA Laboratory Management System | Detailed Laboratory Test Record | Confidential',
      14,
      pageHeight - 6
    );
    doc.text(pageStr, pageWidth - 14, pageHeight - 6, { align: 'right' });
  };

  for (const r of records) {
    doc.addPage();

    // Header banner on detail page
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 20, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('ChittorTech QA Laboratories — Detailed Laboratory Record', 14, 9);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(148, 163, 184);
    doc.text(meta.plantName || 'Integrated Materials QA Plant', 14, 15.5);
    doc.text(`Generated: ${currentDate}`, pageWidth - 14, 15.5, { align: 'right' });

    const wfStatus = r.workflow_status || 'draft';
    const statusMeta = getWorkflowStatusMeta(r);
    const isFinalApproved = wfStatus === 'finalized';
    const bench = (r.bench_observations as any) || null;
    const raw = (bench?.raw || null) as any;
    const isChemBench = r.bench_form_type === 'chemical_opc' || r.bench_form_type === 'chemical_ppc';
    const isMechBench = r.bench_form_type === 'mechanical';

    const testMethod = isChemBench
      ? 'IS 4032:1985 (RA 2019) - Chemical Analysis of Hydraulic Cement'
      : isMechBench
      ? 'IS 4031 (Parts 2, 3, 4, 5 & 6) - Physical & Mechanical Testing of Cement'
      : 'IS 4032 / ASTM C114 - Cement Chemical Oxide Analysis';

    // Unapproved banner if not finalized
    let nextY = 24;
    if (!isFinalApproved) {
      doc.setFillColor(254, 242, 242);
      doc.setDrawColor(252, 165, 165);
      doc.roundedRect(14, nextY, pageWidth - 28, 7, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(185, 28, 28);
      doc.text(
        'UNAPPROVED - FOR INTERNAL REVIEW ONLY (Not Finalized by QA Manager)',
        pageWidth / 2,
        nextY + 4.7,
        { align: 'center' }
      );
      nextY += 10;
    }

    // Record metadata grid
    autoTable(doc, {
      startY: nextY,
      body: [
        [
          { content: 'Application Ref', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
          r.application_ref || `REC-${String(r.id).slice(0, 6).toUpperCase()}`,
          { content: 'Sample Code', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
          r.sample_id || '-',
          { content: 'Approval Status', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
          `${statusMeta.label} (Rev ${r.revision_number ?? 1})`,
        ],
        [
          { content: 'Category / Product', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
          r.category || '-',
          { content: 'Tester / Chemist', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
          r.submitted_by_name || bench?.analystName || meta.userName || 'Tester',
          { content: 'Test / Shift', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
          `${formatDateDDMMYYYY(r.test_date)} | ${r.shift || 'General'}`,
        ],
        [
          { content: 'Testing Start', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
          formatDateDDMMYYYY(r.testing_start_date || raw?.testing_start_date),
          { content: 'Testing Completed', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
          formatDateDDMMYYYY(r.testing_completed_date || raw?.testing_completed_date),
          { content: 'Test Method', styles: { fontStyle: 'bold', fillColor: [248, 250, 252] } },
          testMethod,
        ],
      ],
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 1.8, textColor: [30, 41, 59] },
      margin: { left: 14, right: 14 },
      didDrawPage: drawFooter,
    });

    const detailRows: Array<[string, string, string, string]> = [];
    const reqSet = new Set<string>(Array.isArray(bench?.requestedTests) ? bench.requestedTests : []);

    if (isChemBench && raw) {
      const chemCalc =
        bench?.calculated ||
        calculateChemicalBenchResults(
          r.bench_form_type as 'chemical_opc' | 'chemical_ppc',
          raw as Partial<ChemicalBenchObservations>
        );
      const isOpc = r.bench_form_type === 'chemical_opc';
      const includeAll = reqSet.size === 0;

      if (includeAll || reqSet.has('loi')) {
        detailRows.push([
          'Loss on Ignition (LOI)',
          `Wt: ${fmtWeight4(raw.loi_sample_wt)} g | W1: ${fmtWeight4(raw.loi_w1)} g | W2: ${fmtWeight4(raw.loi_w2)} g | W3: ${fmtWeight4(raw.loi_w3)} g`,
          '((W2 - W3) x 100) / (W2 - W1)',
          chemCalc.loi !== null ? `${Number(chemCalc.loi).toFixed(2)} %` : '-',
        ]);
      }
      if (includeAll || reqSet.has('ir')) {
        detailRows.push([
          'Insoluble Residue (IR)',
          `Sample Wt: ${fmtWeight4(raw.ir_so3_sample_wt)} g | W1: ${fmtWeight4(raw.ir_w1)} g | W2: ${fmtWeight4(raw.ir_w2)} g`,
          '((W2 - W1) x 100) / Wt',
          chemCalc.ir !== null ? `${Number(chemCalc.ir).toFixed(2)} %` : '-',
        ]);
      }
      if (includeAll || reqSet.has('so3')) {
        detailRows.push([
          'Sulphur Trioxide (SO3)',
          `Sample Wt: ${fmtWeight4(raw.ir_so3_sample_wt)} g | W1: ${fmtWeight4(raw.so3_w1)} g | W2: ${fmtWeight4(raw.so3_w2)} g`,
          '((W2 - W1) x 34.3) / Wt',
          chemCalc.so3 !== null ? `${Number(chemCalc.so3).toFixed(2)} %` : '-',
        ]);
      }
      if (includeAll || reqSet.has('chloride')) {
        detailRows.push([
          'Chloride (Cl-)',
          `Wt: ${fmtWeight4(raw.cl_sample_wt)} g | V1: ${fmtVal(raw.cl_v1_agno3)} ml (N1=${fmtVal(raw.cl_n1_agno3)}) | V2: ${fmtVal(raw.cl_v2_nh4scn)} ml (N2=${fmtVal(raw.cl_n2_nh4scn)})`,
          '[((V1 x N1) - (V2 x N2)) x 3.546] / Wt',
          chemCalc.chloride !== null ? `${Number(chemCalc.chloride).toFixed(4)} %` : '-',
        ]);
      }
      if (isOpc && (includeAll || reqSet.has('sio2'))) {
        detailRows.push([
          'Silicon Dioxide (SiO2)',
          `Wt: ${fmtWeight4(raw.main_sample_wt)} g | No-HF: ${fmtVal(chemCalc.sio2_without_hf)}% (W1=${fmtWeight4(raw.sio2_no_hf_w1)}, W2=${fmtWeight4(raw.sio2_no_hf_w2)}) | With-HF: ${fmtVal(chemCalc.sio2_with_hf)}% (W1=${fmtWeight4(raw.sio2_with_hf_w1)}, W2=${fmtWeight4(raw.sio2_with_hf_w2)})`,
          `((W2 - W1) x 100) / Wt (${raw.sio2_convention || 'with_hf'})`,
          chemCalc.sio2 !== null ? `${Number(chemCalc.sio2).toFixed(2)} %` : '-',
        ]);
      }
      if (isOpc && (includeAll || reqSet.has('fe2o3'))) {
        detailRows.push([
          'Ferric Oxide (Fe2O3)',
          `Wt: ${fmtWeight4(raw.main_sample_wt)} g | B.R.: ${fmtVal(raw.fe_br)} ml | M: ${fmtVal(raw.fe_edta_molarity)} | D: ${fmtVal(chemCalc.fe_dilution_factor)}`,
          '(B.R. x 0.07985 x M x 100 x D) / Wt',
          chemCalc.fe2o3 !== null ? `${Number(chemCalc.fe2o3).toFixed(2)} %` : '-',
        ]);
      }
      if (isOpc && (includeAll || reqSet.has('al2o3'))) {
        detailRows.push([
          'Aluminium Oxide (Al2O3)',
          `Tot EDTA: ${fmtVal(chemCalc.al_tot_edta)} ml (Fe=${fmtVal(raw.al_edta_iron)}, Exc=${fmtVal(raw.al_excess_edta)}, Back=${fmtVal(raw.al_back_edta)}) | BiNO3: ${fmtVal(raw.al_tot_bino3)} ml (E=${fmtVal(raw.al_e_factor)}) | Net B.R.: ${fmtVal(chemCalc.al_br)} ml | D: ${fmtVal(chemCalc.al_dilution_factor)}`,
          '(B.R. x 0.05098 x M x 100 x D) / Wt',
          chemCalc.al2o3 !== null ? `${Number(chemCalc.al2o3).toFixed(2)} %` : '-',
        ]);
      }
      if (isOpc && (includeAll || reqSet.has('cao'))) {
        detailRows.push([
          'Calcium Oxide (CaO)',
          `Wt: ${fmtWeight4(raw.main_sample_wt)} g | B.R.: ${fmtVal(raw.cao_br)} ml | M: ${fmtVal(raw.cao_edta_molarity)} | D: ${fmtVal(chemCalc.cao_dilution_factor)}`,
          '(B.R. x 0.05608 x M x 100 x D) / Wt',
          chemCalc.cao !== null ? `${Number(chemCalc.cao).toFixed(2)} %` : '-',
        ]);
      }
      if (includeAll || reqSet.has('mgo')) {
        detailRows.push([
          'Magnesium Oxide (MgO)',
          `Wt${!isOpc ? ' (After LOI)' : ''}: ${fmtWeight4(isOpc ? raw.main_sample_wt : raw.ppc_mgo_sample_wt_after_loi)} g | MgO B.R.: ${fmtVal(raw.mgo_br)} ml | CaO B.R.: ${fmtVal(raw.cao_br)} ml | M: ${fmtVal(raw.mgo_edta_molarity)} | D: ${fmtVal(chemCalc.mgo_dilution_factor)}`,
          '((B.R.MgO - B.R.CaO) x 0.04032 x M x 100 x D) / Wt',
          chemCalc.mgo !== null ? `${Number(chemCalc.mgo).toFixed(2)} %` : '-',
        ]);
      }
    } else if (isMechBench && raw) {
      const mechCalc =
        bench?.calculated ||
        calculateMechanicalBenchResults(raw as Partial<MechanicalBenchObservations>);
      const includeAll = reqSet.size === 0;

      if (mechCalc.consistency_avg_pct !== null || includeAll || reqSet.has('normal_consistency')) {
        const reps = (raw.consistency_replicates || [])
          .map(
            (rep: any, i: number) =>
              `#${i + 1}: Wt=${fmtWeight4(rep.sample_wt_g)}g, Water=${fmtVal(rep.water_taken_ml)}ml, Pen=${fmtVal(rep.plunger_penetration_mm)}mm (${fmtVal(mechCalc.consistency_values?.[i])}%)`
          )
          .join(' | ');
        detailRows.push([
          'Normal Consistency',
          reps || '-',
          '(Water x 100) / Sample Wt',
          mechCalc.consistency_avg_pct !== null ? `${mechCalc.consistency_avg_pct} %` : '-',
        ]);
      }
      if (includeAll || reqSet.has('fineness_blaine')) {
        const reps = (raw.fineness_replicates || [])
          .map(
            (rep: any, i: number) =>
              `#${i + 1}: Wt=${fmtWeight4(rep.sample_wt_g)}g, t=${fmtVal(rep.observed_time_sec)}s, K=${fmtVal(rep.apparatus_constant_k)}, r=${fmtVal(rep.cement_density_r)} (${fmtVal(mechCalc.fineness_values?.[i])})`
          )
          .join(' | ');
        detailRows.push([
          'Fineness (Air Permeability)',
          reps || '-',
          '[(521.08 x K x sqrt(t)) x 0.1] / r',
          mechCalc.fineness_avg_m2_kg !== null ? `${mechCalc.fineness_avg_m2_kg} m2/kg` : '-',
        ]);
      }
      if (includeAll || reqSet.has('initial_setting_time') || reqSet.has('final_setting_time')) {
        const reps = (raw.setting_time_replicates || [])
          .map(
            (rep: any, i: number) =>
              `#${i + 1}: X=${rep.water_added_dt || '-'}, Y=${rep.initial_needle_dt || '-'}, Z=${rep.final_needle_dt || '-'}`
          )
          .join(' | ');
        detailRows.push([
          'Initial & Final Setting Time',
          `Sample Wt: ${fmtWeight4(raw.setting_time_sample_wt_g)} g | Water Req: ${fmtVal(mechCalc.setting_water_required_ml)} ml | ${reps}`,
          'Initial = Y - X; Final = Z - X',
          `IST: ${fmtVal(mechCalc.initial_setting_avg_min)} min | FST: ${fmtVal(mechCalc.final_setting_avg_min)} min`,
        ]);
      }
      if (includeAll || reqSet.has('soundness_le_chatelier')) {
        const reps = (raw.le_chatelier_replicates || [])
          .map(
            (rep: any, i: number) =>
              `#${i + 1}: x1=${fmtVal(rep.x1_before_mm)}, x2=${fmtVal(rep.x2_after_mm)} (${fmtVal(mechCalc.le_chatelier_values_mm?.[i])} mm)`
          )
          .join(' | ');
        detailRows.push([
          'Le-Chatelier Soundness',
          `Sample Wt: ${fmtWeight4(raw.le_chatelier_sample_wt_g)} g | Water Req: ${fmtVal(mechCalc.le_chatelier_water_required_ml)} ml | ${reps}`,
          raw.le_chatelier_sign === 'x1_minus_x2' ? 'x1 - x2' : 'x2 - x1',
          mechCalc.le_chatelier_avg_mm !== null ? `${mechCalc.le_chatelier_avg_mm} mm` : '-',
        ]);
      }
      if (includeAll || reqSet.has('soundness_autoclave')) {
        const reps = (raw.autoclave_replicates || [])
          .map(
            (rep: any, i: number) =>
              `#${i + 1}: X1=${fmtVal(rep.x1_ref_before)}, X2=${fmtVal(rep.x2_spec_before)}, X3=${fmtVal(rep.x3_ref_after)}, X4=${fmtVal(rep.x4_spec_after)}`
          )
          .join(' | ');
        detailRows.push([
          'Autoclave Soundness',
          `Sample Wt: ${fmtWeight4(raw.autoclave_sample_wt_g)} g | Water Req: ${fmtVal(mechCalc.autoclave_water_required_ml)} ml | ${reps}`,
          '[((X1 - X2) - (X3 - X4)) x 0.002 x 100] / 250',
          mechCalc.autoclave_avg_pct !== null ? `${mechCalc.autoclave_avg_pct} %` : '-',
        ]);
      }
      if (includeAll || reqSet.has('cs_72h') || reqSet.has('cs_168h') || reqSet.has('cs_672h')) {
        const lines: string[] = [
          `Sand: ${fmtWeight4(raw.cs_sand_wt_g)}g, Cement: ${fmtWeight4(raw.cs_cement_wt_g)}g, Water: ${fmtVal(mechCalc.cs_water_required_ml)}ml, Area: ${fmtVal(mechCalc.cs_cube_area_mm2)} mm2`,
        ];
        const avgs: string[] = [];
        if (includeAll || reqSet.has('cs_72h')) {
          lines.push(`3D (72+/-1h): Loads=[${(raw.cs_3d_loads_kn || []).join(', ')}] kN -> [${(mechCalc.cs_3d_strengths_mpa || []).join(', ')}] MPa`);
          avgs.push(`3D: ${fmtVal(mechCalc.cs_3d_avg_mpa)} MPa`);
        }
        if (includeAll || reqSet.has('cs_168h')) {
          lines.push(`7D (168+/-2h): Loads=[${(raw.cs_7d_loads_kn || []).join(', ')}] kN -> [${(mechCalc.cs_7d_strengths_mpa || []).join(', ')}] MPa`);
          avgs.push(`7D: ${fmtVal(mechCalc.cs_7d_avg_mpa)} MPa`);
        }
        if (includeAll || reqSet.has('cs_672h')) {
          lines.push(`28D (672+/-4h): Loads=[${(raw.cs_28d_loads_kn || []).join(', ')}] kN -> [${(mechCalc.cs_28d_strengths_mpa || []).join(', ')}] MPa`);
          avgs.push(`28D: ${fmtVal(mechCalc.cs_28d_avg_mpa)} MPa`);
        }
        detailRows.push([
          'Compressive Strength',
          lines.join('\n'),
          '(Load kN x 1000) / Area mm2',
          avgs.join(' | '),
        ]);
      }
    } else {
      // Legacy / Daily Sheet Chemical Record
      const oxideTotal = calculateOxideSum(r);
      const eqAlkali = calculateEquivalentAlkali(r.na2o, r.k2o);
      const bogue = calculateBoguePhases({
        lime: r.lime,
        silica: r.silica,
        alumina: r.alumina,
        iron: r.iron,
        so3: r.so3,
        magnesia: r.magnesia,
        k2o: r.k2o ?? null,
        na2o: r.na2o ?? null,
        free_lime: r.free_lime ?? null,
      });
      const legacyItems: Array<[string, string, string, string]> = [
        ['Loss on Ignition (LOI)', 'Gravimetric ignition test', 'IS 4032', r.loi !== null && r.loi !== undefined ? `${Number(r.loi).toFixed(2)} %` : '-'],
        ['Insoluble Residue (IR)', 'Acid/Alkali insoluble residue', 'IS 4032', r.ir !== null && r.ir !== undefined ? `${Number(r.ir).toFixed(2)} %` : '-'],
        ['Sulphur Trioxide (SO3)', 'BaSO4 gravimetric', 'IS 4032', r.so3 !== null && r.so3 !== undefined ? `${Number(r.so3).toFixed(2)} %` : '-'],
        ['Silicon Dioxide (SiO2)', 'Silica determination', 'IS 4032', r.silica !== null && r.silica !== undefined ? `${Number(r.silica).toFixed(2)} %` : '-'],
        ['Aluminium Oxide (Al2O3)', 'EDTA complexometric', 'IS 4032', r.alumina !== null && r.alumina !== undefined ? `${Number(r.alumina).toFixed(2)} %` : '-'],
        ['Ferric Oxide (Fe2O3)', 'EDTA complexometric', 'IS 4032', r.iron !== null && r.iron !== undefined ? `${Number(r.iron).toFixed(2)} %` : '-'],
        ['Calcium Oxide (CaO)', 'EDTA complexometric', 'IS 4032', r.lime !== null && r.lime !== undefined ? `${Number(r.lime).toFixed(2)} %` : '-'],
        ['Magnesium Oxide (MgO)', 'EDTA complexometric', 'IS 4032', r.magnesia !== null && r.magnesia !== undefined ? `${Number(r.magnesia).toFixed(2)} %` : '-'],
        ['Alkalis (K2O / Na2O / Eq)', `K2O=${fmtVal(r.k2o, 2)}% | Na2O=${fmtVal(r.na2o, 2)}%`, 'Na2O + 0.658 x K2O', eqAlkali !== null ? `${eqAlkali.toFixed(3)} %` : '-'],
        ['Chloride (Cl-) & Free Lime', `Free Lime=${fmtVal(r.free_lime, 2)}%`, 'IS 4032', r.chloride !== null && r.chloride !== undefined ? `${Number(r.chloride).toFixed(4)} %` : '-'],
        ['Total Oxides & Bogue Phases', `C3S=${fmtVal(bogue?.c3s, 2)}% | C2S=${fmtVal(bogue?.c2s, 2)}% | C3A=${fmtVal(bogue?.c3a, 2)}% | C4AF=${fmtVal(bogue?.c4af, 2)}%`, 'Bogue Equations', oxideTotal > 0 ? `${oxideTotal.toFixed(2)} %` : '-'],
      ];
      detailRows.push(...legacyItems);
    }

    const metaEndY = (doc as any).lastAutoTable?.finalY || nextY + 20;
    autoTable(doc, {
      startY: metaEndY + 3,
      head: [['Parameter', 'Recorded Raw Observations & Intermediates', 'Formula', 'Final Result']],
      body: detailRows,
      theme: 'grid',
      headStyles: {
        fillColor: [30, 41, 59],
        textColor: [255, 255, 255],
        fontSize: 7.5,
        fontStyle: 'bold',
      },
      bodyStyles: {
        fontSize: 7.2,
        textColor: [30, 41, 59],
        cellPadding: 1.8,
      },
      columnStyles: {
        0: { fontStyle: 'bold', cellWidth: 42 },
        1: { cellWidth: 118 },
        2: { cellWidth: 68 },
        3: { halign: 'right', fontStyle: 'bold', cellWidth: 41 },
      },
      margin: { left: 14, right: 14 },
      didDrawPage: drawFooter,
    });

    const tableEndY = (doc as any).lastAutoTable?.finalY || metaEndY + 50;
    const signY = tableEndY + 5;
    const neededHeight = 24;
    let actualSignY = signY;
    if (signY + neededHeight > pageHeight - 12) {
      doc.addPage();
      drawFooter();
      actualSignY = 18;
    }

    const boxW = (pageWidth - 28 - 8) / 3;
    const signBoxes = [
      {
        title: 'ANALYSED BY (TESTER)',
        name: r.submitted_by_name || bench?.analystName || 'Not Yet Submitted',
        time: r.submitted_at ? fmtIstDateTime(r.submitted_at) : '-',
      },
      {
        title: 'CHECKED BY (TECHNICAL MANAGER)',
        name: r.tech_reviewed_by_name || 'Pending Technical Review',
        time: r.tech_reviewed_at ? fmtIstDateTime(r.tech_reviewed_at) : '-',
      },
      {
        title: 'FINAL APPROVAL (QA MANAGER)',
        name: r.qa_reviewed_by_name || 'Pending QA Approval',
        time: r.qa_reviewed_at || r.finalized_at ? fmtIstDateTime(r.qa_reviewed_at || r.finalized_at) : '-',
      },
    ];

    signBoxes.forEach((box, idx) => {
      const x = 14 + idx * (boxW + 4);
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(x, actualSignY, boxW, 22, 1.5, 1.5, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(100, 116, 139);
      doc.text(box.title, x + 3, actualSignY + 4.5);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(15, 23, 42);
      doc.text(box.name, x + 3, actualSignY + 9.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(71, 85, 105);
      doc.text(box.time, x + 3, actualSignY + 13.5);

      doc.setDrawColor(203, 213, 225);
      doc.line(x + 3, actualSignY + 17.5, x + boxW - 3, actualSignY + 17.5);
      doc.setFontSize(6.2);
      doc.setTextColor(100, 116, 139);
      doc.text('Signature & Date', x + 3, actualSignY + 20.5);
    });
  }

  return doc;
}

/**
 * Trigger browser download of PDF
 */
export function downloadPdfReport(records: LaboratoryRecord[], meta: ReportMeta = {}) {
  const doc = generatePdfDocument(records, meta);
  const filename = `ChittorTech_QA_Report_${meta.periodLabel?.replace(/[^a-zA-Z0-9]/g, '_') || 'Export'}.pdf`;
  doc.save(filename);
}

export interface ExportPdfOptions {
  reportingPeriod?: string;
  category?: string;
  userName?: string;
  userEmail?: string;
  plantName?: string;
}

export function generateLaboratoryPdf(records: LaboratoryRecord[], options: ExportPdfOptions = {}) {
  downloadPdfReport(records, {
    periodLabel: options.reportingPeriod,
    category: options.category,
    userName: options.userName,
    userEmail: options.userEmail,
    plantName: options.plantName,
  });
}

export function generateSingleRecordPdf(record: LaboratoryRecord, options: ExportPdfOptions = {}) {
  downloadPdfReport([record], {
    periodLabel: `Single Batch (${formatDateDDMMYYYY(record.test_date)})`,
    category: record.category,
    userName: options.userName,
    userEmail: options.userEmail,
    plantName: options.plantName,
  });
}

export function generateLaboratoryPdfBase64(records: LaboratoryRecord[], options: ExportPdfOptions = {}): string {
  const doc = generatePdfDocument(records, {
    periodLabel: options.reportingPeriod,
    category: options.category,
    userName: options.userName,
    userEmail: options.userEmail,
    plantName: options.plantName,
  });
  const dataUri = doc.output('datauristring');
  // strip out the 'data:application/pdf;filename=generated.pdf;base64,' prefix
  const base64Index = dataUri.indexOf(';base64,');
  if (base64Index !== -1) {
    return dataUri.substring(base64Index + 8);
  }
  return dataUri;
}

export function exportToCsv(records: LaboratoryRecord[], filename: string = 'ChittorTech_Lab_Records') {
  // Use a descriptive header with format indicator so Excel automatically opens Column A with sufficient width (>18 chars)
  // Sequence: 1. LOI, 2. IR, 3. SO3, 4. SiO2, 5. Al2O3, 6. Fe2O3, 7. CaO, 8. MgO, 9. K2O, 10. Na2O, 11. Chloride
  const headers = [
    'Testing Date (YYYY-MM-DD)',
    'Plant Category',
    'Sample ID',
    'Shift',
    'LOI (%)',
    'Insoluble Residue IR (%)',
    'Sulphur Trioxide SO3 (%)',
    'Silica SiO2 (%)',
    'Alumina Al2O3 (%)',
    'Iron Oxide Fe2O3 (%)',
    'Calcium Oxide Lime CaO (%)',
    'Magnesium Oxide MgO (%)',
    'Potassium Oxide K2O (%)',
    'Sodium Oxide Na2O (%)',
    'Chloride Cl (%)',
    'Free Lime (%)',
    'Total Oxides (%)',
    'Approval Status',
    'Application Ref',
    'Revision',
    'Submitted By',
    'Technically Reviewed By',
    'Finally Approved By',
    'Finalized At',
    'Notes',
  ];

  const rows = records.map((r) => {
    // Format strictly as DD-MM-YYYY
    const cleanDate = formatDateDDMMYYYY(r.test_date);
    const wfMeta = getWorkflowStatusMeta(r);
    return [
      cleanDate,
      `"${r.category}"`,
      `"${r.sample_id || ''}"`,
      `"${r.shift || ''}"`,
      r.loi !== null && r.loi !== undefined ? Number(r.loi).toFixed(2) : '',
      r.ir !== null && r.ir !== undefined ? Number(r.ir).toFixed(2) : '',
      r.so3 !== null && r.so3 !== undefined ? Number(r.so3).toFixed(2) : '',
      r.silica !== null && r.silica !== undefined ? Number(r.silica).toFixed(2) : '',
      r.alumina !== null && r.alumina !== undefined ? Number(r.alumina).toFixed(2) : '',
      r.iron !== null && r.iron !== undefined ? Number(r.iron).toFixed(2) : '',
      r.lime !== null && r.lime !== undefined ? Number(r.lime).toFixed(2) : '',
      r.magnesia !== null && r.magnesia !== undefined ? Number(r.magnesia).toFixed(2) : '',
      r.k2o !== null && r.k2o !== undefined ? Number(r.k2o).toFixed(2) : '',
      r.na2o !== null && r.na2o !== undefined ? Number(r.na2o).toFixed(2) : '',
      r.chloride !== null && r.chloride !== undefined ? Number(r.chloride).toFixed(4) : '',
      r.free_lime !== null && r.free_lime !== undefined ? Number(r.free_lime).toFixed(2) : '',
      calculateOxideSum(r).toFixed(2),
      `"${wfMeta.label}"`,
      `"${r.application_ref || ''}"`,
      r.revision_number ?? 1,
      `"${r.submitted_by_name || ''}"`,
      `"${r.tech_reviewed_by_name || ''}"`,
      `"${r.qa_reviewed_by_name || ''}"`,
      `"${r.finalized_at ? formatDateDDMMYYYY(r.finalized_at) : ''}"`,
      `"${(r.notes || '').replace(/"/g, '""')}"`,
    ];
  });

  const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `${filename}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Formats a valid date object or string strictly into DD-MM-YYYY format.
 * Examples: '2026-11-25' -> '25-11-2026', '2026-11-09' -> '09-11-2026'
 */
export function formatDateDDMMYYYY(dateInput?: string | Date | null): string {
  if (!dateInput) return '';
  if (typeof dateInput === 'string') {
    const clean = dateInput.split('T')[0].trim();
    const parts = clean.split('-');
    if (parts.length === 3) {
      const [year, month, day] = parts;
      return `${day.padStart(2, '0')}-${month.padStart(2, '0')}-${year}`;
    }
  }
  const d = new Date(dateInput);
  if (!isNaN(d.getTime())) {
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}-${month}-${year}`;
  }
  return String(dateInput);
}

/**
 * Formats a valid date object or string into DD_MM_YYYY format.
 * Examples: '2026-11-19' -> '19_11_2026', '2026-11-25' -> '25_11_2026'
 */
export function formatReportDateDDMMYYYY(dateInput?: string | Date | null): string {
  if (!dateInput) {
    const now = new Date();
    return `${String(now.getDate()).padStart(2, '0')}_${String(now.getMonth() + 1).padStart(2, '0')}_${now.getFullYear()}`;
  }

  if (typeof dateInput === 'string') {
    const clean = dateInput.split('T')[0].trim();
    const parts = clean.split('-');
    if (parts.length === 3) {
      // YYYY-MM-DD
      const [year, month, day] = parts;
      return `${day.padStart(2, '0')}_${month.padStart(2, '0')}_${year}`;
    }
    if (parts.length === 2) {
      // YYYY-MM
      const [year, month] = parts;
      return `01_${month.padStart(2, '0')}_${year}`;
    }
  }

  const d = new Date(dateInput);
  if (!isNaN(d.getTime())) {
    return `${String(d.getDate()).padStart(2, '0')}_${String(d.getMonth() + 1).padStart(2, '0')}_${d.getFullYear()}`;
  }

  const fallback = new Date();
  return `${String(fallback.getDate()).padStart(2, '0')}_${String(fallback.getMonth() + 1).padStart(2, '0')}_${fallback.getFullYear()}`;
}

/**
 * Generates the standardized Excel filename: OperatorName_DD_MM_YYYY.xlsx
 * Requirements:
 * - Format: OperatorName_DD_MM_YYYY.xlsx
 * - Examples: Rahul_Sharma_19_11_2026.xlsx, Amit_Kumar_25_11_2026.xlsx
 * - Replaces spaces with underscores.
 * - Strips invalid filename characters.
 * - Safe fallback: Operator_DD_MM_YYYY.xlsx. Never displays undefined, null or empty.
 */
export function buildExcelFilename(operatorName?: string | null, reportDate?: string | Date | null): string {
  let rawName = (operatorName || '').trim();

  // Strip company prefixes or default placeholders if present
  if (rawName.toLowerCase().startsWith('chittortech')) {
    rawName = rawName.replace(/chittortech/i, '').trim();
  }

  let cleanName = rawName
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .trim();

  if (
    !cleanName ||
    cleanName.toLowerCase() === 'undefined' ||
    cleanName.toLowerCase() === 'null' ||
    cleanName.toLowerCase() === 'chittortech' ||
    cleanName.toLowerCase() === 'user'
  ) {
    cleanName = 'Operator';
  }

  const dateStr = formatReportDateDDMMYYYY(reportDate);
  return `${cleanName}_${dateStr}.xlsx`;
}

export function exportToExcel(
  records: LaboratoryRecord[],
  filenameOrOptions?: string | { operatorName?: string; reportDate?: string | Date },
  fallbackDate?: string | Date
) {
  let targetFilename: string;

  if (typeof filenameOrOptions === 'object' && filenameOrOptions !== null) {
    targetFilename = buildExcelFilename(filenameOrOptions.operatorName, filenameOrOptions.reportDate);
  } else if (typeof filenameOrOptions === 'string' && filenameOrOptions.trim().length > 0) {
    if (filenameOrOptions.endsWith('.xlsx')) {
      targetFilename = filenameOrOptions;
    } else if (filenameOrOptions.includes('_') && !filenameOrOptions.toLowerCase().includes('chittortech')) {
      targetFilename = `${filenameOrOptions}.xlsx`;
    } else {
      // Legacy or company prefix string passed: extract clean date and convert to standard format
      const dateSource = records[0]?.test_date || fallbackDate || new Date();
      targetFilename = buildExcelFilename(undefined, dateSource);
    }
  } else {
    const dateSource = records[0]?.test_date || fallbackDate || new Date();
    targetFilename = buildExcelFilename(undefined, dateSource);
  }

  const data = records.map((r) => {
    const bogue = calculateBoguePhases({
      lime: r.lime,
      silica: r.silica,
      alumina: r.alumina,
      iron: r.iron,
      so3: r.so3,
      magnesia: r.magnesia,
      k2o: r.k2o,
      na2o: r.na2o,
      free_lime: r.free_lime,
    });

    const na2oEq = r.na2o_eq ?? calculateEquivalentAlkali(r.na2o, r.k2o);
    const cleanDate = formatDateDDMMYYYY(r.test_date);

    return {
      'Testing Date (DD-MM-YYYY)': cleanDate,
      Category: r.category,
      'Sample ID': r.sample_id || '',
      Shift: r.shift || '',
      'LOI (%)': r.loi !== null && r.loi !== undefined ? Number(r.loi).toFixed(2) : '',
      'IR (%)': r.ir !== null && r.ir !== undefined ? Number(r.ir).toFixed(2) : '',
      'SO3 (%)': r.so3 !== null && r.so3 !== undefined ? Number(r.so3).toFixed(2) : '',
      'SiO2 / Silica (%)': r.silica !== null && r.silica !== undefined ? Number(r.silica).toFixed(2) : '',
      'Al2O3 / Alumina (%)': r.alumina !== null && r.alumina !== undefined ? Number(r.alumina).toFixed(2) : '',
      'Fe2O3 / Iron (%)': r.iron !== null && r.iron !== undefined ? Number(r.iron).toFixed(2) : '',
      'CaO / Lime (%)': r.lime !== null && r.lime !== undefined ? Number(r.lime).toFixed(2) : '',
      'MgO / Magnesia (%)': r.magnesia !== null && r.magnesia !== undefined ? Number(r.magnesia).toFixed(2) : '',
      'K2O / Potassium (%)': r.k2o !== undefined && r.k2o !== null ? Number(r.k2o).toFixed(2) : '',
      'Na2O / Sodium (%)': r.na2o !== undefined && r.na2o !== null ? Number(r.na2o).toFixed(2) : '',
      'Cl / Chloride (%)': r.chloride !== null && r.chloride !== undefined ? Number(r.chloride).toFixed(4) : '',
      'Free Lime (%)': r.free_lime !== null && r.free_lime !== undefined ? Number(r.free_lime).toFixed(2) : '',
      'Total Oxides (%)': calculateOxideSum(r).toFixed(2),
      'Tot. Alkali as Na2O (%)': na2oEq !== null ? na2oEq.toFixed(3) : '',
      'LSF (%)': bogue.lsf !== null ? bogue.lsf : '',
      'SM (Silica Ratio)': bogue.sm !== null ? bogue.sm : '',
      'AM (Alumina Ratio)': bogue.am !== null ? bogue.am : '',
      'C3S Alite (%)': bogue.c3s !== null ? bogue.c3s : '',
      'C2S Belite (%)': bogue.c2s !== null ? bogue.c2s : '',
      'C3A (%)': bogue.c3a !== null ? bogue.c3a : '',
      'C4AF (%)': bogue.c4af !== null ? bogue.c4af : '',
      'C.V. (Coating Value)': bogue.cv !== null ? bogue.cv : '',
      'L.V. (Liquid Value)': bogue.lv !== null ? bogue.lv : '',
      'Strength Profile': bogue.strengthProfile,
      'Approval Status': getWorkflowStatusMeta(r).label,
      'Application Ref': r.application_ref || '',
      'Revision': r.revision_number ?? 1,
      'Submitted By': r.submitted_by_name || '',
      'Technically Reviewed By': r.tech_reviewed_by_name || '',
      'Finally Approved By': r.qa_reviewed_by_name || '',
      'Finalized At': r.finalized_at ? formatDateDDMMYYYY(r.finalized_at) : '',
      Notes: r.notes || '',
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(data);

  // Set explicit column widths to prevent Excel "#######" narrow column bug
  worksheet['!cols'] = [
    { wch: 24 }, // Testing Date
    { wch: 22 }, // Category
    { wch: 14 }, // Sample ID
    { wch: 12 }, // Shift
    { wch: 12 }, // LOI
    { wch: 14 }, // IR
    { wch: 12 }, // SO3
    { wch: 16 }, // SiO2
    { wch: 16 }, // Al2O3
    { wch: 16 }, // Fe2O3
    { wch: 16 }, // CaO
    { wch: 16 }, // MgO
    { wch: 16 }, // K2O
    { wch: 16 }, // Na2O
    { wch: 14 }, // Cl
    { wch: 16 }, // Total Oxides
    { wch: 16 }, // LSF
    { wch: 12 }, // SM
    { wch: 12 }, // AM
    { wch: 14 }, // C3S
    { wch: 14 }, // C2S
    { wch: 12 }, // C3A
    { wch: 12 }, // C4AF
    { wch: 18 }, // Strength Profile
    { wch: 30 }, // Notes
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'QA Chemical Tests');

  XLSX.writeFile(workbook, targetFilename);
}

/**
 * Trigger browser download of CSV
 */
export function downloadCsvReport(records: LaboratoryRecord[], meta: ReportMeta = {}) {
  const headers = [
    'Testing Date (YYYY-MM-DD)',
    'Plant Category',
    'Sample ID',
    'Shift',
    'LOI (%)',
    'Insoluble Residue IR (%)',
    'Sulphur Trioxide SO3 (%)',
    'Silica SiO2 (%)',
    'Alumina Al2O3 (%)',
    'Iron Oxide Fe2O3 (%)',
    'Calcium Oxide Lime CaO (%)',
    'Magnesium Oxide MgO (%)',
    'Potassium Oxide K2O (%)',
    'Sodium Oxide Na2O (%)',
    'Chloride Cl (%)',
    'Total Oxides (%)',
    'Notes',
  ];

  const rows = records.map((r) => {
    const cleanDate = formatDateDDMMYYYY(r.test_date);
    return [
      cleanDate,
      `"${r.category}"`,
      `"${r.sample_id || ''}"`,
      `"${r.shift || ''}"`,
      r.loi !== null && r.loi !== undefined ? Number(r.loi).toFixed(2) : '',
      r.ir !== null && r.ir !== undefined ? Number(r.ir).toFixed(2) : '',
      r.so3 !== null && r.so3 !== undefined ? Number(r.so3).toFixed(2) : '',
      r.silica !== null && r.silica !== undefined ? Number(r.silica).toFixed(2) : '',
      r.alumina !== null && r.alumina !== undefined ? Number(r.alumina).toFixed(2) : '',
      r.iron !== null && r.iron !== undefined ? Number(r.iron).toFixed(2) : '',
      r.lime !== null && r.lime !== undefined ? Number(r.lime).toFixed(2) : '',
      r.magnesia !== null && r.magnesia !== undefined ? Number(r.magnesia).toFixed(2) : '',
      r.k2o !== null && r.k2o !== undefined ? Number(r.k2o).toFixed(2) : '',
      r.na2o !== null && r.na2o !== undefined ? Number(r.na2o).toFixed(2) : '',
      r.chloride !== null && r.chloride !== undefined ? Number(r.chloride).toFixed(4) : '',
      calculateOxideSum(r).toFixed(2),
      `"${(r.notes || '').replace(/"/g, '""')}"`,
    ];
  });

  const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((e) => e.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `ChittorTech_QA_Data_${Date.now()}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/**
 * Trigger browser download of Excel (XLSX)
 */
export function downloadExcelReport(records: LaboratoryRecord[], meta: ReportMeta = {}) {
  const data = records.map((r) => {
    const cleanDate = formatDateDDMMYYYY(r.test_date);
    return {
      'Testing Date (DD-MM-YYYY)': cleanDate,
      Category: r.category,
      'Sample ID': r.sample_id || '',
      Shift: r.shift || '',
      'LOI (%)': r.loi !== null && r.loi !== undefined ? Number(r.loi).toFixed(2) : '',
      'IR (%)': r.ir !== null && r.ir !== undefined ? Number(r.ir).toFixed(2) : '',
      'SO3 (%)': r.so3 !== null && r.so3 !== undefined ? Number(r.so3).toFixed(2) : '',
      'SiO2 / Silica (%)': r.silica !== null && r.silica !== undefined ? Number(r.silica).toFixed(2) : '',
      'Al2O3 / Alumina (%)': r.alumina !== null && r.alumina !== undefined ? Number(r.alumina).toFixed(2) : '',
      'Fe2O3 / Iron (%)': r.iron !== null && r.iron !== undefined ? Number(r.iron).toFixed(2) : '',
      'CaO / Lime (%)': r.lime !== null && r.lime !== undefined ? Number(r.lime).toFixed(2) : '',
      'MgO / Magnesia (%)': r.magnesia !== null && r.magnesia !== undefined ? Number(r.magnesia).toFixed(2) : '',
      'K2O / Potassium (%)': r.k2o !== undefined && r.k2o !== null ? Number(r.k2o).toFixed(2) : '',
      'Na2O / Sodium (%)': r.na2o !== undefined && r.na2o !== null ? Number(r.na2o).toFixed(2) : '',
      'Cl / Chloride (%)': r.chloride !== null && r.chloride !== undefined ? Number(r.chloride).toFixed(4) : '',
      'Total Oxides (%)': calculateOxideSum(r).toFixed(2),
      Notes: r.notes || '',
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(data);
  worksheet['!cols'] = [
    { wch: 24 }, // Testing Date
    { wch: 22 }, // Category
    { wch: 14 }, // Sample ID
    { wch: 12 }, // Shift
    { wch: 12 }, // LOI
    { wch: 14 }, // IR
    { wch: 12 }, // SO3
    { wch: 16 }, // SiO2
    { wch: 16 }, // Al2O3
    { wch: 16 }, // Fe2O3
    { wch: 16 }, // CaO
    { wch: 16 }, // MgO
    { wch: 16 }, // K2O
    { wch: 16 }, // Na2O
    { wch: 14 }, // Cl
    { wch: 16 }, // Total Oxides
    { wch: 30 }, // Notes
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'QA Chemical Tests');

  const operatorName = meta.userName || 'Operator';
  const reportDate = records[0]?.test_date || new Date();
  const filename = buildExcelFilename(operatorName, reportDate);

  XLSX.writeFile(workbook, filename);
}

