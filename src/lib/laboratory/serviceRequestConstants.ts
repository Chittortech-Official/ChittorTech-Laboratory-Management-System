import type { CementProductType, ServiceRequestStatus } from '@/types';

export const DEFAULT_CHITTORTECH_LAB_ADDRESS =
  'ChittorTech QA Laboratories, Industrial Quality Assurance Facility, Chittorgarh, Rajasthan - 312021';

export const CEMENT_PRODUCT_TYPES: CementProductType[] = [
  'OPC Grade 53',
  'OPC Grade 43',
  'PPC',
  'PPC perf. +',
];

export interface TestParameterOption {
  key: string;
  label: string;
  unit: string;
  method: string;
}

export const MECHANICAL_TEST_OPTIONS: TestParameterOption[] = [
  { key: 'normal_consistency', label: 'Normal Consistency', unit: '%', method: 'IS 4031 (Part 4):1988, RA 2019' },
  { key: 'fineness_blaine', label: 'Fineness by Air Permeability Method', unit: 'm²/kg', method: 'IS 4031 (Part 2):1999, RA 2021' },
  { key: 'initial_setting_time', label: 'Initial Setting Time', unit: 'Min', method: 'IS 4031 (Part 5):1988, RA 2019' },
  { key: 'final_setting_time', label: 'Final Setting Time', unit: 'Min', method: 'IS 4031 (Part 5):1988, RA 2019' },
  { key: 'soundness_le_chatelier', label: 'Soundness (Le-Chatelier)', unit: 'mm', method: 'IS 4031 (Part 3):1988, RA 2019' },
  { key: 'soundness_autoclave', label: 'Soundness (Autoclave)', unit: '%', method: 'IS 4031 (Part 3):1988, RA 2019' },
  { key: 'cs_72h', label: 'Compressive Strength — 72 ± 1 hour', unit: 'MPa', method: 'IS 4031 (Part 6):1988, RA 2019' },
  { key: 'cs_168h', label: 'Compressive Strength — 168 ± 2 hours', unit: 'MPa', method: 'IS 4031 (Part 6):1988, RA 2019' },
  { key: 'cs_672h', label: 'Compressive Strength — 672 ± 4 hours', unit: 'MPa', method: 'IS 4031 (Part 6):1988, RA 2019' },
];

export const CHEMICAL_TEST_OPTIONS: TestParameterOption[] = [
  { key: 'loi', label: 'Loss on Ignition (LOI)', unit: '% by mass', method: 'IS 4032:1985, RA 2019' },
  { key: 'ir', label: 'Insoluble Residue (IR)', unit: '% by mass', method: 'IS 4032:1985, RA 2019' },
  { key: 'so3', label: 'SO₃', unit: '% by mass', method: 'IS 4032:1985, RA 2019' },
  { key: 'mgo', label: 'MgO', unit: '% by mass', method: 'IS 4032:1985, RA 2019' },
  { key: 'cao', label: 'CaO', unit: '% by mass', method: 'IS 4032:1985, RA 2019' },
  { key: 'sio2', label: 'SiO₂', unit: '% by mass', method: 'IS 4032:1985, RA 2019' },
  { key: 'al2o3', label: 'Al₂O₃', unit: '% by mass', method: 'IS 4032:1985, RA 2019' },
  { key: 'fe2o3', label: 'Fe₂O₃', unit: '% by mass', method: 'IS 4032:1985, RA 2019' },
  { key: 'chloride', label: 'Chloride', unit: '% by mass', method: 'IS 4032:1985, RA 2019' },
];

/**
 * Product-specific default applicability based on standard cement testing practice
 * (OPC includes oxide ratios CaO/SiO2/Al2O3/Fe2O3; PPC focuses on LOI/IR/SO3/MgO/Chloride).
 * Users can customize checkboxes per sample before submitting.
 */
export function getDefaultTestsForProduct(product: CementProductType): {
  mechanical: string[];
  chemical: string[];
} {
  const allMech = MECHANICAL_TEST_OPTIONS.map((t) => t.key);
  if (product === 'PPC' || product === 'PPC perf. +') {
    return {
      mechanical: allMech,
      chemical: ['loi', 'ir', 'so3', 'mgo', 'chloride'],
    };
  }
  return {
    mechanical: allMech,
    chemical: CHEMICAL_TEST_OPTIONS.map((t) => t.key),
  };
}

export function computeBisWeekNumber(dateStr: string): number {
  const d = new Date(dateStr || Date.now());
  if (isNaN(d.getTime())) return 1;
  const utc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  return Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

export function generateServiceRequestNumber(now = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `REQ-${y}${m}${d}-${rand}`;
}

export const SERVICE_REQUEST_STATUS_META: Record<
  ServiceRequestStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  pending_review: {
    label: 'Pending Review',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
    dotClass: 'bg-amber-500',
  },
  clarification_required: {
    label: 'Clarification Required',
    badgeClass: 'bg-orange-50 text-orange-800 border-orange-300',
    dotClass: 'bg-orange-500',
  },
  rejected: {
    label: 'Rejected',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-300',
    dotClass: 'bg-rose-500',
  },
  approved: {
    label: 'Approved',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-300',
    dotClass: 'bg-blue-500',
  },
  assigned: {
    label: 'Assigned',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-300',
    dotClass: 'bg-indigo-600',
  },
  completed: {
    label: 'Completed',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-300',
    dotClass: 'bg-emerald-600',
  },
};

export interface SampleAllocationCheckInput {
  chemical_tests?: string[];
  mechanical_tests?: string[];
  chemical_tester_id?: string | null;
  mechanical_tester_id?: string | null;
  assigned_tester_id?: string | null;
}

export function computeAllocationProgress(samples: SampleAllocationCheckInput[]): {
  totalRequired: number;
  completed: number;
  remainingChemical: number;
  remainingMechanical: number;
  isFullyAllocated: boolean;
  isPartiallyAllocated: boolean;
} {
  let totalRequired = 0;
  let completed = 0;
  let remainingChemical = 0;
  let remainingMechanical = 0;

  for (const s of samples) {
    const hasChem = Array.isArray(s.chemical_tests) && s.chemical_tests.length > 0;
    const hasMech = Array.isArray(s.mechanical_tests) && s.mechanical_tests.length > 0;

    if (hasChem) {
      totalRequired++;
      if (s.chemical_tester_id || s.assigned_tester_id) {
        completed++;
      } else {
        remainingChemical++;
      }
    }
    if (hasMech) {
      totalRequired++;
      if (s.mechanical_tester_id || s.assigned_tester_id) {
        completed++;
      } else {
        remainingMechanical++;
      }
    }
  }

  const isFullyAllocated = totalRequired > 0 && completed === totalRequired;
  const isPartiallyAllocated = completed > 0 && completed < totalRequired;

  return {
    totalRequired,
    completed,
    remainingChemical,
    remainingMechanical,
    isFullyAllocated,
    isPartiallyAllocated,
  };
}

export function generateDefaultSampleCode(requestNumber: string, index: number): string {
  const cleanReq = String(requestNumber || 'REQ').replace(/^REQ-/, 'SC-');
  return `${cleanReq}-${String(index + 1).padStart(2, '0')}`;
}

/**
 * Validates strict YYYY-MM-DD format and real calendar existence (including leap years).
 */
export function isValidCalendarIsoDate(value?: string | null): boolean {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

