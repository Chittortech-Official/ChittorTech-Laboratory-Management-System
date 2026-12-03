import { ApprovalEvent, DefectDetailItem, LaboratoryRecord } from '@/types';
import { CHEMICAL_PARAMETERS, MECHANICAL_PARAMETERS } from './constants';
import { calculateBoguePhases } from './bogueEngine';
import { calculateEquivalentAlkali, calculateOxideSum } from './exportService';

export interface DefectParameterCatalogItem {
  key: string;
  label: string;
  unit: string;
  section: 'chemical' | 'mechanical' | 'coal';
  isCalculated: boolean;
}

const CALCULATED_CHEM_PARAMS: DefectParameterCatalogItem[] = [
  { key: 'total_oxides', label: 'Total Oxides Sum', unit: '%', section: 'chemical', isCalculated: true },
  { key: 'na2o_eq', label: 'Total Alkali (Na₂O eq)', unit: '%', section: 'chemical', isCalculated: true },
  { key: 'lsf', label: 'LSF', unit: '%', section: 'chemical', isCalculated: true },
  { key: 'sm', label: 'SM (Silica Modulus)', unit: 'ratio', section: 'chemical', isCalculated: true },
  { key: 'am', label: 'AM (Alumina Modulus)', unit: 'ratio', section: 'chemical', isCalculated: true },
  { key: 'c3s', label: 'C3S (Alite)', unit: '%', section: 'chemical', isCalculated: true },
  { key: 'c2s', label: 'C2S (Belite)', unit: '%', section: 'chemical', isCalculated: true },
  { key: 'c3a', label: 'C3A (Celite)', unit: '%', section: 'chemical', isCalculated: true },
  { key: 'c4af', label: 'C4AF (Ferrite)', unit: '%', section: 'chemical', isCalculated: true },
  { key: 'cv', label: 'C.V. (Coating Value)', unit: 'index', section: 'chemical', isCalculated: true },
  { key: 'lv', label: 'L.V. (Liquid Value)', unit: '%', section: 'chemical', isCalculated: true },
];

const COAL_PARAMS: DefectParameterCatalogItem[] = [
  { key: 'im_pct', label: 'Inherent Moisture (I.M.)', unit: '%', section: 'coal', isCalculated: false },
  { key: 'vm_pct', label: 'Volatile Matter (V.M.)', unit: '%', section: 'coal', isCalculated: false },
  { key: 'ash_pct', label: 'Ash', unit: '%', section: 'coal', isCalculated: false },
  { key: 'gcv', label: 'GCV', unit: 'kcal/kg', section: 'coal', isCalculated: false },
  { key: 'fc_pct', label: 'Fixed Carbon (F.C.)', unit: '%', section: 'coal', isCalculated: true },
  { key: 'uhv', label: 'UHV', unit: 'kcal/kg', section: 'coal', isCalculated: true },
];

export const DEFECT_PARAMETER_CATALOG: DefectParameterCatalogItem[] = [
  ...CHEMICAL_PARAMETERS.map((p) => ({
    key: p.key,
    label: p.label,
    unit: p.unit,
    section: 'chemical' as const,
    isCalculated: false,
  })),
  ...CALCULATED_CHEM_PARAMS,
  ...MECHANICAL_PARAMETERS.map((p) => ({
    key: p.key,
    label: p.label,
    unit: p.unit,
    section: 'mechanical' as const,
    isCalculated: false,
  })),
  ...COAL_PARAMS,
];

const CATALOG_MAP = new Map<string, DefectParameterCatalogItem>(
  DEFECT_PARAMETER_CATALOG.map((item) => [`${item.section}:${item.key}`, item])
);

export function extractAuthoritativeParameterValue(
  record: Partial<LaboratoryRecord> | Record<string, any> | null | undefined,
  section: 'chemical' | 'mechanical' | 'coal',
  paramKey: string
): number | string | null {
  if (!record) return null;

  if (section === 'chemical') {
    if (paramKey in record && record[paramKey as keyof LaboratoryRecord] !== undefined) {
      const v = record[paramKey as keyof LaboratoryRecord];
      if (typeof v === 'number' || typeof v === 'string') return v;
      if (v === null) return null;
    }
    if (paramKey === 'total_oxides') {
      const sum = calculateOxideSum(record as Partial<LaboratoryRecord>);
      return sum > 0 ? sum : null;
    }
    if (paramKey === 'na2o_eq') {
      return calculateEquivalentAlkali(record.na2o ?? null, record.k2o ?? null);
    }
    const bogue = calculateBoguePhases({
      lime: record.lime ?? null,
      silica: record.silica ?? null,
      alumina: record.alumina ?? null,
      iron: record.iron ?? null,
      so3: record.so3 ?? null,
      magnesia: record.magnesia ?? null,
      k2o: record.k2o ?? null,
      na2o: record.na2o ?? null,
      free_lime: record.free_lime ?? null,
    });
    if (paramKey in bogue) {
      const val = bogue[paramKey as keyof typeof bogue];
      return typeof val === 'number' ? val : null;
    }
  }

  const benchCalc = (record.bench_observations as Record<string, any> | null | undefined)?.calculated;
  if (benchCalc && typeof benchCalc === 'object' && paramKey in benchCalc) {
    const val = benchCalc[paramKey];
    return typeof val === 'number' || typeof val === 'string' ? val : null;
  }

  return null;
}

export interface RawDefectSelectionInput {
  parameter?: unknown;
  section?: unknown;
  remark?: unknown;
}

export function validateAndBuildDefectDetails(
  rawItems: unknown,
  record: Partial<LaboratoryRecord> & { id: string }
): { valid: true; items: DefectDetailItem[] } | { valid: false; error: string } {
  if (rawItems === undefined || rawItems === null) {
    return { valid: true, items: [] };
  }
  if (!Array.isArray(rawItems)) {
    return { valid: false, error: 'defectDetails must be an array.' };
  }
  if (rawItems.length > 50) {
    return { valid: false, error: 'Maximum 50 defective parameters can be tagged in a single return.' };
  }

  const seen = new Set<string>();
  const items: DefectDetailItem[] = [];
  const rev = Number(record.revision_number ?? 1);

  for (const raw of rawItems as RawDefectSelectionInput[]) {
    const parameter = typeof raw?.parameter === 'string' ? raw.parameter.trim() : '';
    const section = (typeof raw?.section === 'string' ? raw.section.trim().toLowerCase() : 'chemical') as
      | 'chemical'
      | 'mechanical'
      | 'coal';
    const remark = typeof raw?.remark === 'string' ? raw.remark.trim().slice(0, 500) : '';

    const catalogKey = `${section}:${parameter}`;
    const meta = CATALOG_MAP.get(catalogKey);
    if (!meta) {
      return { valid: false, error: `Invalid defective parameter "${parameter}" in section "${section}".` };
    }
    if (seen.has(catalogKey)) continue;
    seen.add(catalogKey);

    if (remark.length < 3) {
      return {
        valid: false,
        error: `Correction instruction (minimum 3 characters) is required for parameter "${meta.label}".`,
      };
    }

    const originalValue = extractAuthoritativeParameterValue(record, section, parameter);
    items.push({
      parameter: meta.key,
      label: meta.label,
      unit: meta.unit,
      section: meta.section,
      category: String(record.category || ''),
      record_id: record.id,
      original_value: originalValue,
      remark,
      is_calculated: meta.isCalculated,
      revision_number: rev,
    });
  }

  return { valid: true, items };
}

export interface RevisionComparisonRow {
  parameter: string;
  label: string;
  unit: string;
  section: 'chemical' | 'mechanical' | 'coal';
  originalValue: number | string | null;
  defectRemark: string;
  correctedValue: number | string | null;
  difference: string;
  previousRevision: number;
  currentRevision: number;
  correctionTimestamp: string | null;
  reviewingOfficer: string;
}

export function buildRevisionComparisons(
  events: ApprovalEvent[],
  currentRecord: Partial<LaboratoryRecord>
): RevisionComparisonRow[] {
  if (!Array.isArray(events) || events.length === 0) return [];
  const rows: RevisionComparisonRow[] = [];

  for (let i = 0; i < events.length; i++) {
    const evt = events[i];
    if (evt.event_type !== 'TECH_RETURNED' && evt.event_type !== 'QA_RETURNED') continue;

    const returnSnap =
      evt.snapshot && typeof evt.snapshot === 'object'
        ? (evt.snapshot.chemical as Record<string, any> | undefined) || evt.snapshot
        : null;

    // Find next resubmission or correction event after this return
    let nextCompareRecord: Record<string, any> | null = null;
    let nextRevision = Number(evt.revision_number ?? 1);
    let correctionTimestamp: string | null = null;

    for (let j = i + 1; j < events.length; j++) {
      const nextEvt = events[j];
      if (nextEvt.event_type === 'RESUBMITTED' || nextEvt.event_type === 'CORRECTED') {
        nextCompareRecord =
          nextEvt.snapshot && typeof nextEvt.snapshot === 'object'
            ? (nextEvt.snapshot.chemical as Record<string, any> | undefined) || nextEvt.snapshot
            : null;
        nextRevision = Number(nextEvt.revision_number ?? nextRevision);
        correctionTimestamp = nextEvt.created_at;
        if (nextEvt.event_type === 'RESUBMITTED') break;
      }
    }

    if (!nextCompareRecord) {
      nextCompareRecord = currentRecord as Record<string, any>;
      nextRevision = Number(currentRecord.revision_number ?? evt.revision_number ?? 1);
      correctionTimestamp = currentRecord.updated_at || null;
    }

    const defects = Array.isArray(evt.defect_details) ? evt.defect_details : [];
    if (defects.length > 0) {
      for (const d of defects) {
        const orig =
          d.original_value !== undefined && d.original_value !== null
            ? d.original_value
            : extractAuthoritativeParameterValue(returnSnap, d.section, d.parameter);
        const corr = extractAuthoritativeParameterValue(nextCompareRecord, d.section, d.parameter);
        const nOrig = orig !== null && orig !== '' ? Number(orig) : NaN;
        const nCorr = corr !== null && corr !== '' ? Number(corr) : NaN;
        const diff =
          Number.isFinite(nOrig) && Number.isFinite(nCorr)
            ? `${nCorr - nOrig >= 0 ? '+' : ''}${(nCorr - nOrig).toFixed(3).replace(/\.?0+$/, '') || '0'}`
            : '—';

        rows.push({
          parameter: d.parameter,
          label: d.label,
          unit: d.unit,
          section: d.section,
          originalValue: orig,
          defectRemark: d.remark,
          correctedValue: corr,
          difference: diff,
          previousRevision: Number(evt.revision_number ?? 1),
          currentRevision: nextRevision,
          correctionTimestamp,
          reviewingOfficer: evt.actor_name || 'Reviewer',
        });
      }
    } else if (returnSnap) {
      // General return without parameter tags: compare changed chemical parameters
      for (const p of CHEMICAL_PARAMETERS) {
        const orig = extractAuthoritativeParameterValue(returnSnap, 'chemical', p.key);
        const corr = extractAuthoritativeParameterValue(nextCompareRecord, 'chemical', p.key);
        if (orig !== corr && (orig !== null || corr !== null)) {
          const nOrig = orig !== null && orig !== '' ? Number(orig) : NaN;
          const nCorr = corr !== null && corr !== '' ? Number(corr) : NaN;
          const diff =
            Number.isFinite(nOrig) && Number.isFinite(nCorr)
              ? `${nCorr - nOrig >= 0 ? '+' : ''}${(nCorr - nOrig).toFixed(p.decimals)}`
              : '—';

          rows.push({
            parameter: p.key,
            label: p.label,
            unit: p.unit,
            section: 'chemical',
            originalValue: orig,
            defectRemark: evt.remarks || 'General return for correction',
            correctedValue: corr,
            difference: diff,
            previousRevision: Number(evt.revision_number ?? 1),
            currentRevision: nextRevision,
            correctionTimestamp,
            reviewingOfficer: evt.actor_name || 'Reviewer',
          });
        }
      }
    }
  }

  return rows;
}

