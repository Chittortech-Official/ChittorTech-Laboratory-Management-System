export type LabRole = 'tester' | 'technical_manager' | 'qa_manager';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  role?: LabRole | string;
  isActive?: boolean;
  mustChangePassword?: boolean;
  companyName?: string;
  plantName?: string;
  designation?: string;
  createdAt?: string;
}

export interface AuthState {
  user: UserProfile | null;
  loading: boolean;
  isConfigured: boolean;
}

export type AuthMode = 'login' | 'request-account' | 'forgot-password' | 'request-success';

/**
 * Account Request Submission Payload for ChittorTech QA LMS
 */
export interface AccountRequestPayload {
  fullName: string;
  workEmail: string;
  companyName: string;
  plantName: string;
  designation: string;
  phone: string;
  city: string;
  state: string;
  reason: string;
}

export interface AccountRequestRecord extends AccountRequestPayload {
  id: string;
  status: 'pending' | 'approved' | 'rejected' | 'archived';
  createdAt: string;
  adminNotes?: string;
}

export type WorkflowStatus =
  | 'draft'
  | 'pending_technical_review'
  | 'pending_qa_approval'
  | 'returned_for_correction'
  | 'finalized'
  | 'legacy';

export type ApprovalAction =
  | 'submit'
  | 'resubmit'
  | 'tech_approve'
  | 'tech_return'
  | 'qa_approve'
  | 'qa_return';

export interface DefectDetailItem {
  parameter: string;
  label: string;
  unit: string;
  section: 'chemical' | 'mechanical' | 'coal';
  category: string;
  record_id: string;
  original_value: number | string | null;
  remark: string;
  is_calculated?: boolean;
  revision_number: number;
  return_event_id?: string | null;
}

export interface ApprovalEvent {
  id: string;
  record_id: string;
  application_ref?: string | null;
  sample_id?: string | null;
  revision_number: number;
  event_type:
    | 'DRAFT_CREATED'
    | 'DRAFT_UPDATED'
    | 'SUBMITTED'
    | 'TECH_APPROVED'
    | 'TECH_RETURNED'
    | 'QA_APPROVED'
    | 'QA_RETURNED'
    | 'CORRECTED'
    | 'RESUBMITTED'
    | 'FINALIZED_LOCKED';
  actor_id: string;
  actor_name: string;
  actor_role: string;
  previous_status?: string | null;
  new_status: string;
  remarks?: string | null;
  defect_details?: DefectDetailItem[] | null;
  snapshot?: Record<string, any> | null;
  created_at: string;
}

export interface ApprovalCounts {
  draft: number;
  pending_technical_review: number;
  pending_qa_approval: number;
  returned_for_correction: number;
  finalized: number;
  legacy: number;
  total_submitted: number;
  attention_count: number;
  // Historical activity counters (deduplicated by (record_id, revision_number))
  historical_returns: number;
  historical_tech_reviewed: number;
  total_revisions_submitted: number;
}

export interface LaboratoryRecordWithHistory extends LaboratoryRecord {
  has_historical_return?: boolean;
  has_historical_tech_approved?: boolean;
  historical_return_count?: number;
}

/**
 * Laboratory Chemical Analysis Test Record
 */
export interface LaboratoryRecord {
  id: string;
  user_id: string;
  test_date: string; // YYYY-MM-DD
  category: string; // e.g. 'Ball Mill'
  sample_id?: string;
  shift?: 'Night Shift' | 'General' | 'Shift B' | 'Shift A' | 'Shift C' | string;
  loi: number | null; // Loss on Ignition (%)
  ir: number | null; // Insoluble Residue (%)
  so3: number | null; // Sulphur Trioxide (%)
  silica: number | null; // SiO2 (%)
  alumina: number | null; // Al2O3 (%)
  iron: number | null; // Fe2O3 (%)
  lime: number | null; // CaO (%)
  magnesia: number | null; // MgO (%)
  k2o?: number | null; // K2O (%)
  na2o?: number | null; // Na2O (%)
  na2o_eq?: number | null; // Total Equivalent Alkalis = Na2O + 0.658 * K2O (%)
  chloride: number | null; // Cl (%)
  free_lime?: number | null; // Free Lime (%)
  cv?: number | null; // Coating Value
  lv?: number | null; // Liquid Value
  total_oxides?: number | null;
  notes?: string | null;
  // Step 4 Three-Level Approval Workflow Fields
  workflow_status?: WorkflowStatus;
  revision_number?: number;
  application_ref?: string | null;
  submitted_by_id?: string | null;
  submitted_by_name?: string | null;
  submitted_at?: string | null;
  tech_reviewed_by_id?: string | null;
  tech_reviewed_by_name?: string | null;
  tech_reviewed_at?: string | null;
  tech_remarks?: string | null;
  tech_approved_revision?: number | null;
  qa_reviewed_by_id?: string | null;
  qa_reviewed_by_name?: string | null;
  qa_reviewed_at?: string | null;
  qa_remarks?: string | null;
  qa_approved_revision?: number | null;
  returned_by_id?: string | null;
  returned_by_name?: string | null;
  returned_by_role?: string | null;
  returned_at?: string | null;
  return_remarks?: string | null;
  defect_details?: DefectDetailItem[] | null;
  finalized_at?: string | null;
  is_locked?: boolean;
  // Bench Data Result Entry linkage
  request_sample_id?: string | null;
  request_id?: string | null;
  bench_form_type?: BenchFormType | null;
  bench_observations?: Record<string, any> | null;
  testing_start_date?: string | null;
  testing_completed_date?: string | null;
  created_at: string;
  updated_at: string;
}

export type BenchFormType = 'chemical_opc' | 'chemical_ppc' | 'mechanical';

export type CategoryTestingStatus =
  | 'not_required'
  | 'pending'
  | 'draft'
  | 'in_progress'
  | 'submitted'
  | 'tech_approved'
  | 'returned'
  | 'completed';

export type LaboratoryRecordPayload = Omit<LaboratoryRecord, 'id' | 'created_at' | 'updated_at'>;

export type ChemicalParameterKey =
  | 'loi'
  | 'ir'
  | 'so3'
  | 'silica'
  | 'alumina'
  | 'iron'
  | 'lime'
  | 'magnesia'
  | 'k2o'
  | 'na2o'
  | 'chloride'
  | 'free_lime';

export interface ParameterMetadata {
  key: ChemicalParameterKey;
  label: string;
  symbol: string;
  formula: string;
  unit: string;
  decimals: number;
  description: string;
}

export type DashboardTab =
  | 'dashboard'
  | 'new_entry'
  | 'previous_records'
  | 'submitted_applications'
  | 'laboratory_approvals'
  | 'laboratory_requests'
  | 'analytics'
  | 'reports'
  | 'laboratory_resources'
  | 'knowledge_centre'
  | 'ai_assistant'
  | 'email_reports'
  | 'administration'
  | 'settings';

export type CementProductType = 'OPC Grade 53' | 'OPC Grade 43' | 'PPC' | 'PPC perf. +';

export type ServiceRequestStatus =
  | 'pending_review'
  | 'clarification_required'
  | 'rejected'
  | 'approved'
  | 'assigned'
  | 'completed';

export interface SampleAllocationHistoryEntry {
  sample_code_no?: string | null;
  chemical_tester_id?: string | null;
  chemical_tester_name?: string | null;
  mechanical_tester_id?: string | null;
  mechanical_tester_name?: string | null;
  allotted_by_id: string;
  allotted_by_name: string;
  allotted_at: string;
  remarks?: string | null;
}

export interface SampleCategoryRecordSummary {
  record_id: string;
  bench_form_type: 'chemical' | 'mechanical';
  workflow_status: WorkflowStatus;
  revision_number: number;
  return_remarks?: string | null;
  last_returned_by_name?: string | null;
  last_returned_by_role?: string | null;
  last_returned_at?: string | null;
  resubmitted_at?: string | null;
}

export interface LaboratoryRequestSample {
  id: string;
  request_id: string;
  product_type: CementProductType;
  sample_lab_id?: string | null;
  sample_quantity_kg?: number | null;
  mechanical_tests: string[];
  chemical_tests: string[];
  // Sample Allotment fields
  sample_code_no?: string | null;
  sample_description?: string | null;
  given_by?: string | null;
  date_of_receipt?: string | null;
  chemical_tester_id?: string | null;
  chemical_tester_name?: string | null;
  mechanical_tester_id?: string | null;
  mechanical_tester_name?: string | null;
  allotted_by_id?: string | null;
  allotted_by_name?: string | null;
  allotted_at?: string | null;
  allotment_remarks?: string | null;
  allocation_history?: SampleAllocationHistoryEntry[];
  // Future-stage fields (optional at allotment)
  date_of_testing?: string | null;
  date_of_testing_complete?: string | null;
  chemical_testing_status?: CategoryTestingStatus;
  mechanical_testing_status?: CategoryTestingStatus;
  chemical_date_of_testing?: string | null;
  chemical_date_of_testing_complete?: string | null;
  mechanical_date_of_testing?: string | null;
  mechanical_date_of_testing_complete?: string | null;
  // Independent category-specific planned schedules
  chemical_start_date?: string | null;
  chemical_expected_completion_date?: string | null;
  mechanical_start_date?: string | null;
  mechanical_expected_completion_date?: string | null;
  chemical_record_summary?: SampleCategoryRecordSummary | null;
  mechanical_record_summary?: SampleCategoryRecordSummary | null;
  test_certificate_no?: string | null;
  test_certificate_date?: string | null;
  date_of_sample_disposal?: string | null;
  // Work Allocation status & legacy compatibility
  allocation_status: 'unassigned' | 'assigned' | 'in_progress' | 'completed';
  assigned_tester_id?: string | null;
  assigned_tester_name?: string | null;
  assigned_by_id?: string | null;
  assigned_by_name?: string | null;
  assignment_date?: string | null;
  expected_completion_date?: string | null;
  special_instructions?: string | null;
  assigned_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ServiceRequestReviewHistoryEntry {
  action: 'approve' | 'reject' | 'clarify';
  reviewer_id: string;
  reviewer_name: string;
  reviewer_role: string;
  review_date: string;
  remarks?: string | null;
  timestamp: string;
}

export interface LaboratoryServiceRequest {
  id: string;
  request_number: string;
  request_date: string;
  lab_address: string;
  bis_week_number: number;
  requester_type: 'internal' | 'external';
  customer_name: string;
  department: string;
  customer_contact?: string | null;
  sample_details: string;
  test_witness_required: boolean;
  remnant_return_required: boolean;
  conformity_statement_required: boolean;
  customer_acknowledgement?: string | null;
  customer_ack_date?: string | null;
  status: ServiceRequestStatus;
  created_by_id: string;
  created_by_name: string;
  created_by_role: string;
  review_date?: string | null;
  reviewed_by_id?: string | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  manpower_available?: 'Yes' | 'No' | null;
  equipment_status?: 'OK' | 'Not OK' | null;
  reagents_available?: 'Yes' | 'No' | null;
  conformity_confirmed?: 'Yes' | 'No' | null;
  conformity_specification?: string | null;
  conformity_decision_rule?: string | null;
  outsourcing_required?: 'Yes' | 'No' | null;
  method_deviation?: 'Yes' | 'No' | null;
  test_witness_confirmed?: 'Yes' | 'No' | null;
  remnant_return_confirmed?: 'Yes' | 'No' | null;
  review_remarks?: string | null;
  review_history?: ServiceRequestReviewHistoryEntry[];
  samples?: LaboratoryRequestSample[];
  created_at: string;
  updated_at: string;
}

export interface ParameterAnalysis {
  key: ChemicalParameterKey;
  label: string;
  symbol: string;
  count: number;
  min: number | null;
  max: number | null;
  avg: number | null;
  latest: number | null;
  change: number | null;
  stdDev: number | null;
}

export interface EmailDispatchHistory {
  id: string;
  recipient: string;
  subject: string;
  reportPeriod: string;
  recordCount: number;
  dispatchedAt: string;
  status: 'SENT' | 'FAILED';
}

export interface ChangedFieldDiff {
  field: string;
  label: string;
  old_value: string | number | null;
  new_value: string | number | null;
}

export interface AuditLogEntry {
  id: string;
  record_id: string;
  sample_id?: string | null;
  action: 'CREATE' | 'UPDATE' | 'DELETE' | 'RESTORE';
  changed_by_id: string;
  changed_by_name: string;
  changed_by_email?: string | null;
  old_values?: Record<string, any> | null;
  new_values?: Record<string, any> | null;
  changed_fields?: ChangedFieldDiff[] | null;
  reason: string;
  created_at: string;
}

export type MechanicalParameterKey =
  | 'residue_45'
  | 'residue_90'
  | 'residue_212'
  | 'nc_pct'
  | 'blaine_m2_kg'
  | 'ist_min'
  | 'fst_min'
  | 'soundness_le_chat'
  | 'soundness_autoclv'
  | 'cs_1d'
  | 'cs_3d'
  | 'cs_7d'
  | 'cs_28d';

export interface MechanicalTestRecord {
  id?: string;
  user_id: string;
  test_date: string;
  category: string;
  shift?: string;
  residue_45: number | null;
  residue_90: number | null;
  residue_212: number | null;
  nc_pct: number | null;
  blaine_m2_kg: number | null;
  ist_min: number | null;
  fst_min: number | null;
  soundness_le_chat: number | null;
  soundness_autoclv: number | null;
  cs_1d: number | null;
  cs_3d: number | null;
  cs_7d: number | null;
  cs_28d: number | null;
}

export interface CoalTestRecord {
  id?: string;
  user_id: string;
  test_date: string;
  coal_stream: 'Kiln Coal' | 'PC Coal' | 'MIXED' | 'NKiln Coal' | 'NPC Coal' | 'NMIXED' | string;
  im_pct: number | null;
  vm_pct: number | null;
  ash_pct: number | null;
  gcv: number | null;
  fc_pct: number | null;
  uhv: number | null;
}

export type SupportIssueCategory =
  | 'Bug / Technical Issue'
  | 'Website Glitch'
  | 'Login / Authentication Problem'
  | 'Data Entry Issue'
  | 'Calculation / Formula Issue'
  | 'Report / Export Issue'
  | 'Performance / Loading Issue'
  | 'Feature Request'
  | 'General Inquiry'
  | 'Other';

export type SupportPriority = 'Low' | 'Medium' | 'High' | 'Critical';

export type SupportTicketStatus =
  | 'Open'
  | 'In Progress'
  | 'Awaiting User Response'
  | 'Resolved'
  | 'Closed';

export interface SupportTicket {
  id: string;
  ticket_id: string;
  user_id: string;
  full_name: string;
  email: string;
  issue_category: SupportIssueCategory | string;
  issue_title: string;
  description: string;
  affected_module: string;
  priority: SupportPriority;
  status: SupportTicketStatus;
  admin_notes?: string | null;
  created_at: string;
  updated_at: string;
}
