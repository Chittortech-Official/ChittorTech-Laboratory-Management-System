import type { BenchFormType, CementProductType, LaboratoryRequestSample } from '@/types';

export function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(String(v).trim());
  return Number.isFinite(n) ? n : null;
}

export function roundTo(n: number | null, decimals = 2): number | null {
  if (n === null || !Number.isFinite(n)) return null;
  const factor = Math.pow(10, decimals);
  return Math.round(n * factor) / factor;
}

export function getApplicableBenchForms(
  sample: Pick<
    LaboratoryRequestSample,
    | 'product_type'
    | 'chemical_tests'
    | 'mechanical_tests'
    | 'chemical_tester_id'
    | 'mechanical_tester_id'
    | 'assigned_tester_id'
  >,
  userId: string
): BenchFormType[] {
  const forms: BenchFormType[] = [];
  const isChemAssigned =
    sample.chemical_tester_id === userId ||
    (!sample.chemical_tester_id &&
      !sample.mechanical_tester_id &&
      sample.assigned_tester_id === userId &&
      (sample.chemical_tests?.length || 0) > 0);

  const isMechAssigned =
    sample.mechanical_tester_id === userId ||
    (!sample.chemical_tester_id &&
      !sample.mechanical_tester_id &&
      sample.assigned_tester_id === userId &&
      (sample.mechanical_tests?.length || 0) > 0);

  if (isChemAssigned && (sample.chemical_tests?.length || 0) > 0) {
    if (sample.product_type === 'PPC' || sample.product_type === 'PPC perf. +') {
      forms.push('chemical_ppc');
    } else {
      forms.push('chemical_opc');
    }
  }

  if (isMechAssigned && (sample.mechanical_tests?.length || 0) > 0) {
    forms.push('mechanical');
  }

  return forms;
}

export function isCategoryStatusPending(status?: string | null): boolean {
  const st = String(status || 'pending').trim().toLowerCase();
  return st !== 'submitted' && st !== 'tech_approved' && st !== 'completed';
}

export function getPendingBenchForms(
  sample: Pick<
    LaboratoryRequestSample,
    | 'product_type'
    | 'chemical_tests'
    | 'mechanical_tests'
    | 'chemical_tester_id'
    | 'mechanical_tester_id'
    | 'assigned_tester_id'
    | 'chemical_testing_status'
    | 'mechanical_testing_status'
  >,
  userId: string
): BenchFormType[] {
  return getApplicableBenchForms(sample, userId).filter((formType) => {
    const st =
      formType === 'mechanical'
        ? sample.mechanical_testing_status
        : sample.chemical_testing_status;
    return isCategoryStatusPending(st);
  });
}

export function countTesterPendingAssignments(
  samples: Array<
    Pick<
      LaboratoryRequestSample,
      | 'product_type'
      | 'chemical_tests'
      | 'mechanical_tests'
      | 'chemical_tester_id'
      | 'mechanical_tester_id'
      | 'assigned_tester_id'
      | 'chemical_testing_status'
      | 'mechanical_testing_status'
    >
  >,
  userId: string
): number {
  return samples.reduce((sum, s) => sum + getPendingBenchForms(s, userId).length, 0);
}

export interface ChemicalBenchObservations {
  testing_start_date: string;
  testing_completed_date: string;
  // LOI
  loi_sample_wt: number | null;
  loi_w1: number | null;
  loi_w2: number | null;
  loi_w3: number | null;
  // IR & SO3
  ir_so3_sample_wt: number | null;
  ir_w1: number | null;
  ir_w2: number | null;
  so3_w1: number | null;
  so3_w2: number | null;
  // Chloride
  cl_sample_wt: number | null;
  cl_v1_agno3: number | null;
  cl_n1_agno3: number | null;
  cl_v2_nh4scn: number | null;
  cl_n2_nh4scn: number | null;
  // Main Oxide Sample Weight (OPC: SiO2, Fe2O3, Al2O3, CaO, MgO)
  main_sample_wt: number | null;
  // SiO2 (OPC)
  sio2_no_hf_w1: number | null;
  sio2_no_hf_w2: number | null;
  sio2_with_hf_w1: number | null;
  sio2_with_hf_w2: number | null;
  sio2_convention?: 'with_hf' | 'without_hf' | 'difference';
  // Fe2O3 (OPC)
  fe_br: number | null;
  fe_edta_molarity: number | null;
  fe_stock_vol: number | null;
  fe_aliquot_vol: number | null;
  // Al2O3 (OPC)
  al_edta_iron: number | null;
  al_excess_edta: number | null;
  al_back_edta: number | null;
  al_tot_bino3: number | null;
  al_e_factor: number | null;
  al_edta_molarity: number | null;
  al_stock_vol: number | null;
  al_aliquot_vol: number | null;
  // CaO (OPC) / CaO B.R. (PPC intermediate)
  cao_br: number | null;
  cao_edta_molarity: number | null;
  cao_stock_vol: number | null;
  cao_aliquot_vol: number | null;
  // MgO (OPC & PPC)
  ppc_mgo_sample_wt_after_loi: number | null;
  mgo_br: number | null;
  mgo_edta_molarity: number | null;
  mgo_stock_vol: number | null;
  mgo_aliquot_vol: number | null;
  // Formula / Applicability Confirmations
  confirmations?: {
    mgo_factor_confirmed?: boolean;
    sio2_convention_confirmed?: boolean;
    ppc_perf_plus_confirmed?: boolean;
  };
}

export interface ChemicalBenchCalculated {
  loi: number | null;
  ir: number | null;
  so3: number | null;
  chloride: number | null;
  sio2_without_hf: number | null;
  sio2_with_hf: number | null;
  sio2_hf_difference: number | null;
  sio2: number | null;
  fe_dilution_factor: number | null;
  fe2o3: number | null;
  al_tot_edta: number | null;
  al_br: number | null;
  al_dilution_factor: number | null;
  al2o3: number | null;
  cao_dilution_factor: number | null;
  cao: number | null;
  mgo_dilution_factor: number | null;
  mgo: number | null;
}

export function calculateChemicalBenchResults(
  formType: 'chemical_opc' | 'chemical_ppc',
  obs: Partial<ChemicalBenchObservations>
): ChemicalBenchCalculated {
  const loiW1 = numOrNull(obs.loi_w1);
  const loiW2 = numOrNull(obs.loi_w2);
  const loiW3 = numOrNull(obs.loi_w3);
  const loi =
    loiW1 !== null && loiW2 !== null && loiW3 !== null && loiW2 > loiW1
      ? roundTo(((loiW2 - loiW3) * 100) / (loiW2 - loiW1), 2)
      : null;

  const irSo3Wt = numOrNull(obs.ir_so3_sample_wt);
  const irW1 = numOrNull(obs.ir_w1);
  const irW2 = numOrNull(obs.ir_w2);
  const ir =
    irSo3Wt !== null && irSo3Wt > 0 && irW1 !== null && irW2 !== null
      ? roundTo(((irW2 - irW1) * 100) / irSo3Wt, 2)
      : null;

  const so3W1 = numOrNull(obs.so3_w1);
  const so3W2 = numOrNull(obs.so3_w2);
  const so3 =
    irSo3Wt !== null && irSo3Wt > 0 && so3W1 !== null && so3W2 !== null
      ? roundTo(((so3W2 - so3W1) * 34.3) / irSo3Wt, 2)
      : null;

  const clWt = numOrNull(obs.cl_sample_wt);
  const v1 = numOrNull(obs.cl_v1_agno3);
  const n1 = numOrNull(obs.cl_n1_agno3);
  const v2 = numOrNull(obs.cl_v2_nh4scn);
  const n2 = numOrNull(obs.cl_n2_nh4scn);
  const chloride =
    clWt !== null && clWt > 0 && v1 !== null && n1 !== null && v2 !== null && n2 !== null
      ? roundTo(((v1 * n1 - v2 * n2) * 3.546) / clWt, 4)
      : null;

  const mainWt = numOrNull(obs.main_sample_wt);

  // OPC-only oxides
  let sio2WithoutHf: number | null = null;
  let sio2WithHf: number | null = null;
  let sio2HfDiff: number | null = null;
  let sio2: number | null = null;
  let feDilution: number | null = null;
  let fe2o3: number | null = null;
  let alTotEdta: number | null = null;
  let alBr: number | null = null;
  let alDilution: number | null = null;
  let al2o3: number | null = null;
  let caoDilution: number | null = null;
  let cao: number | null = null;

  if (formType === 'chemical_opc') {
    const noHfW1 = numOrNull(obs.sio2_no_hf_w1);
    const noHfW2 = numOrNull(obs.sio2_no_hf_w2);
    if (mainWt !== null && mainWt > 0 && noHfW1 !== null && noHfW2 !== null) {
      sio2WithoutHf = roundTo(((noHfW2 - noHfW1) * 100) / mainWt, 2);
    }

    const withHfW1 = numOrNull(obs.sio2_with_hf_w1);
    const withHfW2 = numOrNull(obs.sio2_with_hf_w2);
    if (mainWt !== null && mainWt > 0 && withHfW1 !== null && withHfW2 !== null) {
      sio2WithHf = roundTo(((withHfW2 - withHfW1) * 100) / mainWt, 2);
    }

    if (sio2WithoutHf !== null && sio2WithHf !== null) {
      sio2HfDiff = roundTo(sio2WithoutHf - sio2WithHf, 2);
    }

    const conv = obs.sio2_convention || 'with_hf';
    if (conv === 'difference') sio2 = sio2HfDiff;
    else if (conv === 'without_hf') sio2 = sio2WithoutHf;
    else sio2 = sio2WithHf ?? sio2WithoutHf;

    const feStock = numOrNull(obs.fe_stock_vol);
    const feAliquot = numOrNull(obs.fe_aliquot_vol);
    feDilution =
      feStock !== null && feAliquot !== null && feAliquot > 0 ? roundTo(feStock / feAliquot, 4) : null;
    const feBr = numOrNull(obs.fe_br);
    const feM = numOrNull(obs.fe_edta_molarity);
    if (mainWt !== null && mainWt > 0 && feBr !== null && feM !== null && feDilution !== null) {
      fe2o3 = roundTo((feBr * 0.07985 * feM * 100 * feDilution) / mainWt, 2);
    }

    const alIron = numOrNull(obs.al_edta_iron);
    const alExcess = numOrNull(obs.al_excess_edta);
    const alBack = numOrNull(obs.al_back_edta);
    const alBino3 = numOrNull(obs.al_tot_bino3);
    const alE = numOrNull(obs.al_e_factor);
    if (alIron !== null && alExcess !== null && alBack !== null) {
      alTotEdta = roundTo(alIron + alExcess + alBack, 3);
      if (alTotEdta !== null && alBino3 !== null && alE !== null) {
        alBr = roundTo(alTotEdta - alIron - alBino3 * alE, 3);
      }
    }
    const alStock = numOrNull(obs.al_stock_vol);
    const alAliquot = numOrNull(obs.al_aliquot_vol);
    alDilution =
      alStock !== null && alAliquot !== null && alAliquot > 0 ? roundTo(alStock / alAliquot, 4) : null;
    const alM = numOrNull(obs.al_edta_molarity);
    if (mainWt !== null && mainWt > 0 && alBr !== null && alM !== null && alDilution !== null) {
      al2o3 = roundTo((alBr * 0.05098 * alM * 100 * alDilution) / mainWt, 2);
    }

    const caoStock = numOrNull(obs.cao_stock_vol);
    const caoAliquot = numOrNull(obs.cao_aliquot_vol);
    caoDilution =
      caoStock !== null && caoAliquot !== null && caoAliquot > 0 ? roundTo(caoStock / caoAliquot, 4) : null;
    const caoBr = numOrNull(obs.cao_br);
    const caoM = numOrNull(obs.cao_edta_molarity);
    if (mainWt !== null && mainWt > 0 && caoBr !== null && caoM !== null && caoDilution !== null) {
      cao = roundTo((caoBr * 0.05608 * caoM * 100 * caoDilution) / mainWt, 2);
    }
  }

  // MgO (OPC uses main_sample_wt; PPC uses ppc_mgo_sample_wt_after_loi per IS 4032 Clause 7.2.1.1)
  const mgoWt = formType === 'chemical_ppc' ? numOrNull(obs.ppc_mgo_sample_wt_after_loi) : mainWt;
  const mgoStock = numOrNull(obs.mgo_stock_vol);
  const mgoAliquot = numOrNull(obs.mgo_aliquot_vol);
  const mgoDilution =
    mgoStock !== null && mgoAliquot !== null && mgoAliquot > 0 ? roundTo(mgoStock / mgoAliquot, 4) : null;
  const mgoBr = numOrNull(obs.mgo_br);
  const caoBrForMgo = numOrNull(obs.cao_br);
  const mgoM = numOrNull(obs.mgo_edta_molarity);
  const mgo =
    mgoWt !== null &&
    mgoWt > 0 &&
    mgoBr !== null &&
    caoBrForMgo !== null &&
    mgoM !== null &&
    mgoDilution !== null
      ? roundTo(((mgoBr - caoBrForMgo) * 0.04032 * mgoM * 100 * mgoDilution) / mgoWt, 2)
      : null;

  return {
    loi,
    ir,
    so3,
    chloride,
    sio2_without_hf: sio2WithoutHf,
    sio2_with_hf: sio2WithHf,
    sio2_hf_difference: sio2HfDiff,
    sio2,
    fe_dilution_factor: feDilution,
    fe2o3,
    al_tot_edta: alTotEdta,
    al_br: alBr,
    al_dilution_factor: alDilution,
    al2o3,
    cao_dilution_factor: caoDilution,
    cao,
    mgo_dilution_factor: mgoDilution,
    mgo,
  };
}

export interface MechanicalBenchObservations {
  testing_start_date: string;
  testing_completed_date: string;
  // Normal Consistency (up to 4 replicates)
  consistency_replicates: {
    sample_wt_g: number | null;
    water_taken_ml: number | null;
    plunger_penetration_mm: number | null;
  }[];
  // Fineness (up to 4 replicates)
  fineness_replicates: {
    sample_wt_g: number | null;
    observed_time_sec: number | null;
    apparatus_constant_k: number | null;
    cement_density_r: number | null;
  }[];
  // Setting Time (up to 4 replicates)
  setting_time_sample_wt_g: number | null;
  setting_time_replicates: {
    water_added_dt: string;
    initial_needle_dt: string;
    final_needle_dt: string;
  }[];
  // Le-Chatelier Soundness (up to 4 replicates)
  le_chatelier_sample_wt_g: number | null;
  le_chatelier_sign?: 'x2_minus_x1' | 'x1_minus_x2';
  le_chatelier_replicates: {
    x1_before_mm: number | null;
    x2_after_mm: number | null;
  }[];
  // Autoclave Soundness
  autoclave_sample_wt_g: number | null;
  autoclave_replicates: {
    x1_ref_before: number | null;
    x2_spec_before: number | null;
    x3_ref_after: number | null;
    x4_spec_after: number | null;
  }[];
  // Compressive Strength
  cs_sand_wt_g: number | null;
  cs_cement_wt_g: number | null;
  cs_specimen_prep_dt: string;
  cs_cube_length_mm: number | null;
  cs_cube_width_mm: number | null;
  cs_3d_actual_dt: string;
  cs_3d_loads_kn: [number | null, number | null, number | null];
  cs_7d_actual_dt: string;
  cs_7d_loads_kn: [number | null, number | null, number | null];
  cs_28d_actual_dt: string;
  cs_28d_loads_kn: [number | null, number | null, number | null];
  confirmations?: {
    fineness_density_confirmed?: boolean;
    water_pct_conversion_confirmed?: boolean;
    le_chatelier_sign_confirmed?: boolean;
  };
}

export interface MechanicalBenchCalculated {
  consistency_values: (number | null)[];
  consistency_avg_pct: number | null;
  fineness_values: (number | null)[];
  fineness_avg_m2_kg: number | null;
  setting_water_required_ml: number | null;
  initial_setting_values_min: (number | null)[];
  initial_setting_avg_min: number | null;
  final_setting_values_min: (number | null)[];
  final_setting_avg_min: number | null;
  le_chatelier_water_required_ml: number | null;
  le_chatelier_values_mm: (number | null)[];
  le_chatelier_avg_mm: number | null;
  autoclave_water_required_ml: number | null;
  autoclave_values_pct: (number | null)[];
  autoclave_avg_pct: number | null;
  cs_water_required_ml: number | null;
  cs_cube_area_mm2: number | null;
  cs_3d_due_dt: string | null;
  cs_7d_due_dt: string | null;
  cs_28d_due_dt: string | null;
  cs_3d_strengths_mpa: [number | null, number | null, number | null];
  cs_3d_avg_mpa: number | null;
  cs_7d_strengths_mpa: [number | null, number | null, number | null];
  cs_7d_avg_mpa: number | null;
  cs_28d_strengths_mpa: [number | null, number | null, number | null];
  cs_28d_avg_mpa: number | null;
}

function meanOfValid(values: (number | null)[], decimals = 2): number | null {
  const valid = values.filter((v): v is number => v !== null && Number.isFinite(v));
  if (valid.length === 0) return null;
  return roundTo(valid.reduce((a, b) => a + b, 0) / valid.length, decimals);
}

function addHoursIso(dtStr: string, hours: number): string | null {
  if (!dtStr) return null;
  const ms = Date.parse(dtStr);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms + hours * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function calculateMechanicalBenchResults(
  obs: Partial<MechanicalBenchObservations>
): MechanicalBenchCalculated {
  const ncReps = Array.isArray(obs.consistency_replicates) ? obs.consistency_replicates : [];
  const consistencyValues = ncReps.map((r) => {
    const wt = numOrNull(r?.sample_wt_g);
    const water = numOrNull(r?.water_taken_ml);
    return wt !== null && wt > 0 && water !== null ? roundTo((water * 100) / wt, 2) : null;
  });
  const consistencyAvg = meanOfValid(consistencyValues, 2);

  const finReps = Array.isArray(obs.fineness_replicates) ? obs.fineness_replicates : [];
  const finenessValues = finReps.map((r) => {
    const t = numOrNull(r?.observed_time_sec);
    const k = numOrNull(r?.apparatus_constant_k);
    const density = numOrNull(r?.cement_density_r);
    return t !== null && t > 0 && k !== null && k > 0 && density !== null && density > 0
      ? roundTo((521.08 * k * Math.sqrt(t) * 0.1) / density, 1)
      : null;
  });
  const finenessAvg = meanOfValid(finenessValues, 1);

  const settingWt = numOrNull(obs.setting_time_sample_wt_g) ?? 400;
  const settingWater =
    consistencyAvg !== null ? roundTo((consistencyAvg / 100) * 0.85 * settingWt, 2) : null;

  const setReps = Array.isArray(obs.setting_time_replicates) ? obs.setting_time_replicates : [];
  const initialMins = setReps.map((r) => {
    if (!r?.water_added_dt || !r?.initial_needle_dt) return null;
    const diff = (Date.parse(r.initial_needle_dt) - Date.parse(r.water_added_dt)) / 60000;
    return Number.isFinite(diff) && diff >= 0 ? roundTo(diff, 0) : null;
  });
  const finalMins = setReps.map((r) => {
    if (!r?.water_added_dt || !r?.final_needle_dt) return null;
    const diff = (Date.parse(r.final_needle_dt) - Date.parse(r.water_added_dt)) / 60000;
    return Number.isFinite(diff) && diff >= 0 ? roundTo(diff, 0) : null;
  });

  const leWt = numOrNull(obs.le_chatelier_sample_wt_g) ?? 150;
  const leWater = consistencyAvg !== null ? roundTo((consistencyAvg / 100) * 0.78 * leWt, 2) : null;
  const leSign = obs.le_chatelier_sign || 'x2_minus_x1';
  const leReps = Array.isArray(obs.le_chatelier_replicates) ? obs.le_chatelier_replicates : [];
  const leValues = leReps.map((r) => {
    const x1 = numOrNull(r?.x1_before_mm);
    const x2 = numOrNull(r?.x2_after_mm);
    if (x1 === null || x2 === null) return null;
    return roundTo(leSign === 'x1_minus_x2' ? x1 - x2 : x2 - x1, 2);
  });

  const autoWt = numOrNull(obs.autoclave_sample_wt_g) ?? 400;
  const autoWater = consistencyAvg !== null ? roundTo((consistencyAvg / 100) * autoWt, 2) : null;
  const autoReps = Array.isArray(obs.autoclave_replicates) ? obs.autoclave_replicates : [];
  const autoValues = autoReps.map((r) => {
    const x1 = numOrNull(r?.x1_ref_before);
    const x2 = numOrNull(r?.x2_spec_before);
    const x3 = numOrNull(r?.x3_ref_after);
    const x4 = numOrNull(r?.x4_spec_after);
    if (x1 === null || x2 === null || x3 === null || x4 === null) return null;
    return roundTo((((x1 - x2) - (x3 - x4)) * 0.002 * 100) / 250, 4);
  });

  const csWater = consistencyAvg !== null ? roundTo((consistencyAvg / 4 + 3) * 8, 2) : null;
  const len = numOrNull(obs.cs_cube_length_mm) ?? 70.6;
  const wid = numOrNull(obs.cs_cube_width_mm) ?? 70.6;
  const area = len > 0 && wid > 0 ? roundTo(len * wid, 2) : null;

  const calcCubes = (loads?: [number | null, number | null, number | null]): [number | null, number | null, number | null] => {
    const arr = Array.isArray(loads) ? loads : [null, null, null];
    return [0, 1, 2].map((i) => {
      const ld = numOrNull(arr[i]);
      return ld !== null && area !== null && area > 0 ? roundTo((ld * 1000) / area, 2) : null;
    }) as [number | null, number | null, number | null];
  };

  const s3 = calcCubes(obs.cs_3d_loads_kn);
  const s7 = calcCubes(obs.cs_7d_loads_kn);
  const s28 = calcCubes(obs.cs_28d_loads_kn);

  return {
    consistency_values: consistencyValues,
    consistency_avg_pct: consistencyAvg,
    fineness_values: finenessValues,
    fineness_avg_m2_kg: finenessAvg,
    setting_water_required_ml: settingWater,
    initial_setting_values_min: initialMins,
    initial_setting_avg_min: meanOfValid(initialMins, 0),
    final_setting_values_min: finalMins,
    final_setting_avg_min: meanOfValid(finalMins, 0),
    le_chatelier_water_required_ml: leWater,
    le_chatelier_values_mm: leValues,
    le_chatelier_avg_mm: meanOfValid(leValues, 2),
    autoclave_water_required_ml: autoWater,
    autoclave_values_pct: autoValues,
    autoclave_avg_pct: meanOfValid(autoValues, 4),
    cs_water_required_ml: csWater,
    cs_cube_area_mm2: area,
    cs_3d_due_dt: addHoursIso(obs.cs_specimen_prep_dt || '', 72),
    cs_7d_due_dt: addHoursIso(obs.cs_specimen_prep_dt || '', 168),
    cs_28d_due_dt: addHoursIso(obs.cs_specimen_prep_dt || '', 672),
    cs_3d_strengths_mpa: s3,
    cs_3d_avg_mpa: meanOfValid(s3, 2),
    cs_7d_strengths_mpa: s7,
    cs_7d_avg_mpa: meanOfValid(s7, 2),
    cs_28d_strengths_mpa: s28,
    cs_28d_avg_mpa: meanOfValid(s28, 2),
  };
}

export function validateBenchSubmission(params: {
  formType: BenchFormType;
  productType: CementProductType;
  requestedTests: string[];
  observations: Record<string, any>;
}): { valid: boolean; errors: string[] } {
  const { formType, productType, requestedTests, observations } = params;
  const errors: string[] = [];

  if (!observations.testing_start_date) {
    errors.push('Testing Start Date is required before submitting.');
  }
  if (!observations.testing_completed_date) {
    errors.push('Testing Completed Date is required before submitting.');
  }

  if (formType === 'chemical_opc' || formType === 'chemical_ppc') {
    const calc = calculateChemicalBenchResults(formType, observations);
    const reqSet = new Set(requestedTests);
    const conf = observations.confirmations || {};

    if (reqSet.has('loi') && calc.loi === null) errors.push('Complete LOI observations (W1, W2, W3) are required.');
    if (reqSet.has('ir') && calc.ir === null) errors.push('Complete IR observations are required.');
    if (reqSet.has('so3') && calc.so3 === null) errors.push('Complete SO3 observations are required.');
    if (reqSet.has('chloride') && calc.chloride === null) errors.push('Complete Chloride observations are required.');
    if (reqSet.has('mgo')) {
      if (calc.mgo === null) errors.push('Complete MgO observations (including CaO B.R.) are required.');
      if (!conf.mgo_factor_confirmed) {
        errors.push('Confirm the MgO factor (0.04032 — original sheet text omits decimal "*04032*") before final submission.');
      }
    }

    if (formType === 'chemical_opc') {
      if (reqSet.has('sio2')) {
        if (calc.sio2 === null) errors.push('Complete SiO2 observations are required.');
        if (!conf.sio2_convention_confirmed) {
          errors.push('Confirm the SiO2 (With HF / Without HF) calculation convention before final submission.');
        }
      }
      if (reqSet.has('fe2o3') && calc.fe2o3 === null) errors.push('Complete Fe2O3 observations are required.');
      if (reqSet.has('al2o3') && calc.al2o3 === null) errors.push('Complete Al2O3 observations are required.');
      if (reqSet.has('cao') && calc.cao === null) errors.push('Complete CaO observations are required.');
    }

    if (formType === 'chemical_ppc' && productType === 'PPC perf. +' && !conf.ppc_perf_plus_confirmed) {
      errors.push('Confirm PPC chemical bench sheet applicability to PPC perf. + before final submission.');
    }

    const rangeChecks: [string, number | null][] = [
      ['LOI', calc.loi],
      ['IR', calc.ir],
      ['SO3', calc.so3],
      ['Chloride', calc.chloride],
      ['SiO2', calc.sio2],
      ['Fe2O3', calc.fe2o3],
      ['Al2O3', calc.al2o3],
      ['CaO', calc.cao],
      ['MgO', calc.mgo],
    ];
    for (const [label, val] of rangeChecks) {
      if (val !== null && (val < 0 || val > 100)) {
        errors.push(`Calculated ${label} (${val}%) is outside valid percentage range (0%–100%). Please verify observations.`);
      }
    }
  }

  if (formType === 'mechanical') {
    const calc = calculateMechanicalBenchResults(observations);
    const reqSet = new Set(requestedTests);
    const conf = observations.confirmations || {};

    if (reqSet.has('normal_consistency') && calc.consistency_avg_pct === null) {
      errors.push('Complete Normal Consistency observations.');
    }
    if (reqSet.has('fineness_blaine')) {
      if (calc.fineness_avg_m2_kg === null) {
        errors.push('Complete Fineness observations (time, K, and cement density r).');
      }
      if (!conf.fineness_density_confirmed) {
        errors.push('Confirm Fineness cement density (r) and formula S = (521.08 × K × √t) × 0.1 / r before final submission.');
      }
    }
    if (reqSet.has('initial_setting_time') && calc.initial_setting_avg_min === null) {
      errors.push('Complete Initial Setting Time timestamps (water added & initial needle).');
    }
    if (reqSet.has('final_setting_time') && calc.final_setting_avg_min === null) {
      errors.push('Complete Final Setting Time timestamps (water added & final needle).');
    }
    if (
      (reqSet.has('initial_setting_time') ||
        reqSet.has('final_setting_time') ||
        reqSet.has('soundness_le_chatelier') ||
        reqSet.has('soundness_autoclave')) &&
      !conf.water_pct_conversion_confirmed
    ) {
      errors.push('Confirm percentage-to-decimal (/100) water requirement normalization before final submission.');
    }
    if (reqSet.has('soundness_le_chatelier')) {
      if (calc.le_chatelier_avg_mm === null) errors.push('Complete Le-Chatelier Soundness observations.');
      if (!conf.le_chatelier_sign_confirmed) {
        errors.push('Confirm Le-Chatelier expansion sign convention before final submission.');
      }
    }
    if (reqSet.has('soundness_autoclave') && calc.autoclave_avg_pct === null) {
      errors.push('Complete Autoclave Soundness observations.');
    }
    if (reqSet.has('cs_72h') && (calc.cs_3d_avg_mpa === null || !observations.cs_3d_actual_dt)) {
      errors.push('Complete 3-Day (72 ± 1 h) Compressive Strength cube loads and actual testing timestamp.');
    }
    if (reqSet.has('cs_168h') && (calc.cs_7d_avg_mpa === null || !observations.cs_7d_actual_dt)) {
      errors.push('Complete 7-Day (168 ± 2 h) Compressive Strength cube loads and actual testing timestamp.');
    }
    if (reqSet.has('cs_672h') && (calc.cs_28d_avg_mpa === null || !observations.cs_28d_actual_dt)) {
      errors.push('Complete 28-Day (672 ± 4 h) Compressive Strength cube loads and actual testing timestamp.');
    }
  }

  return { valid: errors.length === 0, errors };
}
