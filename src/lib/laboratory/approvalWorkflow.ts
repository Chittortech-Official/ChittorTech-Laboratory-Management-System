import type { ApprovalAction, ApprovalCounts, LabRole, LaboratoryRecord, WorkflowStatus } from '@/types';

export interface WorkflowStatusMeta {
  status: WorkflowStatus;
  label: string;
  shortLabel: string;
  levelLabel: string;
  badgeClass: string;
  dotClass: string;
}

export const WORKFLOW_STATUS_META: Record<WorkflowStatus, WorkflowStatusMeta> = {
  draft: {
    status: 'draft',
    label: 'Draft',
    shortLabel: 'Draft',
    levelLabel: 'Level 1 — Tester Draft',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-300',
    dotClass: 'bg-slate-500',
  },
  pending_technical_review: {
    status: 'pending_technical_review',
    label: 'Pending Technical Review',
    shortLabel: 'Pending Tech Review',
    levelLabel: 'Level 2 — Technical Manager Review',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-300',
    dotClass: 'bg-amber-500',
  },
  pending_qa_approval: {
    status: 'pending_qa_approval',
    label: 'Pending QA Approval',
    shortLabel: 'Pending QA',
    levelLabel: 'Level 3 — QA Manager Final Approval',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-300',
    dotClass: 'bg-blue-500',
  },
  returned_for_correction: {
    status: 'returned_for_correction',
    label: 'Returned for Correction',
    shortLabel: 'Returned',
    levelLabel: 'Action Required — Tester Correction',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-300',
    dotClass: 'bg-rose-500',
  },
  finalized: {
    status: 'finalized',
    label: 'Finalized & Locked',
    shortLabel: 'Finalized & Locked',
    levelLabel: 'Completed — Locked Record',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-300',
    dotClass: 'bg-emerald-600',
  },
  legacy: {
    status: 'legacy',
    label: 'Legacy Record (Pre-Workflow)',
    shortLabel: 'Legacy Record',
    levelLabel: 'Historical — Pre-Step 4',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
    dotClass: 'bg-slate-400',
  },
};

export function normalizeWorkflowStatus(record?: Partial<LaboratoryRecord> | null): WorkflowStatus {
  const raw = String(record?.workflow_status || '').trim().toLowerCase();
  if (
    raw === 'draft' ||
    raw === 'pending_technical_review' ||
    raw === 'pending_qa_approval' ||
    raw === 'returned_for_correction' ||
    raw === 'finalized' ||
    raw === 'legacy'
  ) {
    return raw;
  }
  // Pre-migration rows without workflow_status are treated as legacy historical records
  return 'legacy';
}

export function getWorkflowStatusMeta(record?: Partial<LaboratoryRecord> | null): WorkflowStatusMeta {
  return WORKFLOW_STATUS_META[normalizeWorkflowStatus(record)];
}

export function generateApplicationRef(recordId: string, now = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const y = ist.getUTCFullYear();
  const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const d = String(ist.getUTCDate()).padStart(2, '0');
  const shortId = recordId.replace(/-/g, '').slice(0, 6).toUpperCase();
  return `APP-${y}${m}${d}-${shortId}`;
}

const NUMERIC_OXIDE_FIELDS: (keyof LaboratoryRecord)[] = [
  'loi',
  'ir',
  'so3',
  'silica',
  'alumina',
  'iron',
  'lime',
  'magnesia',
  'k2o',
  'na2o',
  'chloride',
  'free_lime',
];

export function validateLabRecordForSubmission(record: Partial<LaboratoryRecord>): {
  valid: boolean;
  error?: string;
} {
  if (!record.test_date || !String(record.test_date).trim()) {
    return { valid: false, error: 'Test Date is required before submitting for technical review.' };
  }
  if (!record.category || !String(record.category).trim()) {
    return { valid: false, error: 'Plant Category is required before submitting for technical review.' };
  }
  if (!record.sample_id || !String(record.sample_id).trim()) {
    return { valid: false, error: 'Sample ID is required before submitting for technical review.' };
  }

  if (record.bench_form_type === 'mechanical') {
    const obs = record.bench_observations as Record<string, any> | null | undefined;
    if (!obs || typeof obs !== 'object' || !obs.calculated) {
      return {
        valid: false,
        error: 'Complete mechanical bench observations and calculated results before submitting for technical review.',
      };
    }
    return { valid: true };
  }

  const hasAtLeastOneMeasurement = NUMERIC_OXIDE_FIELDS.some((key) => {
    const val = record[key];
    return val !== null && val !== undefined && String(val).trim() !== '' && !isNaN(Number(val));
  });

  if (!hasAtLeastOneMeasurement) {
    return {
      valid: false,
      error: 'Enter at least one valid chemical measurement before submitting for technical review.',
    };
  }

  return { valid: true };
}

export function canEditOrDeleteLabRecord(
  record: Partial<LaboratoryRecord>,
  actorId: string,
  actorRole: LabRole | string,
  operation: 'edit' | 'delete'
): { allowed: boolean; status: number; error?: string } {
  if (actorRole !== 'tester') {
    return {
      allowed: false,
      status: 403,
      error: 'Only authorized Testers may edit drafts or returned laboratory records.',
    };
  }

  if (record.user_id !== actorId) {
    return {
      allowed: false,
      status: 403,
      error: 'You can only modify or delete your own laboratory records.',
    };
  }

  const wfStatus = normalizeWorkflowStatus(record);

  if (record.is_locked || wfStatus === 'finalized') {
    return {
      allowed: false,
      status: 423,
      error: 'Finalized laboratory records are locked and cannot be modified or deleted.',
    };
  }

  if (wfStatus === 'legacy') {
    return {
      allowed: false,
      status: 403,
      error: 'Historical legacy records are read-only and cannot be modified or deleted.',
    };
  }

  if (wfStatus === 'pending_technical_review' || wfStatus === 'pending_qa_approval') {
    return {
      allowed: false,
      status: 409,
      error: 'Records currently under review cannot be modified or deleted until reviewed or returned.',
    };
  }

  if (operation === 'delete' && wfStatus !== 'draft') {
    return {
      allowed: false,
      status: 403,
      error: 'Only unsubmitted Draft records may be deleted.',
    };
  }

  return { allowed: true, status: 200 };
}

export interface TransitionValidationInput {
  record: Partial<LaboratoryRecord>;
  action: ApprovalAction;
  actorId: string;
  actorRole: LabRole | string;
  expectedStatus?: WorkflowStatus | null;
  expectedRevision?: number | null;
  remarks?: string | null;
}

export interface TransitionValidationResult {
  valid: boolean;
  httpStatus: number;
  code?: string;
  error?: string;
  nextStatus?: WorkflowStatus;
  nextRevision?: number;
}

export function validateWorkflowTransition(
  input: TransitionValidationInput
): TransitionValidationResult {
  const { record, action, actorId, actorRole, expectedStatus, expectedRevision, remarks } = input;
  const currentStatus = normalizeWorkflowStatus(record);
  const currentRevision = Number(record.revision_number ?? 1);
  const cleanRemarks = String(remarks || '').trim();

  if (record.is_locked || currentStatus === 'finalized') {
    return {
      valid: false,
      httpStatus: 423,
      code: 'RECORD_LOCKED',
      error: 'This laboratory record is finalized and locked.',
    };
  }

  if (currentStatus === 'legacy') {
    return {
      valid: false,
      httpStatus: 409,
      code: 'LEGACY_RECORD',
      error: 'Historical legacy records cannot enter the Step 4 approval workflow.',
    };
  }

  if (expectedStatus && currentStatus !== expectedStatus) {
    return {
      valid: false,
      httpStatus: 409,
      code: 'CONFLICT_STATUS',
      error: `Record status changed to "${WORKFLOW_STATUS_META[currentStatus].label}". Refresh and try again.`,
    };
  }

  if (expectedRevision !== null && expectedRevision !== undefined && currentRevision !== expectedRevision) {
    return {
      valid: false,
      httpStatus: 409,
      code: 'STALE_REVISION',
      error: `Stale revision: record is currently at Revision ${currentRevision}.`,
    };
  }

  switch (action) {
    case 'submit': {
      if (actorRole !== 'tester' || record.user_id !== actorId) {
        return {
          valid: false,
          httpStatus: 403,
          code: 'FORBIDDEN',
          error: 'Only the owning Tester can submit this draft for technical review.',
        };
      }
      if (currentStatus !== 'draft') {
        return {
          valid: false,
          httpStatus: 409,
          code: 'INVALID_TRANSITION',
          error: 'Only Draft records can be submitted for technical review.',
        };
      }
      const check = validateLabRecordForSubmission(record);
      if (!check.valid) {
        return { valid: false, httpStatus: 400, code: 'VALIDATION_ERROR', error: check.error };
      }
      return {
        valid: true,
        httpStatus: 200,
        nextStatus: 'pending_technical_review',
        nextRevision: currentRevision,
      };
    }

    case 'resubmit': {
      if (actorRole !== 'tester' || record.user_id !== actorId) {
        return {
          valid: false,
          httpStatus: 403,
          code: 'FORBIDDEN',
          error: 'Only the owning Tester can resubmit a returned record.',
        };
      }
      if (currentStatus !== 'returned_for_correction') {
        return {
          valid: false,
          httpStatus: 409,
          code: 'INVALID_TRANSITION',
          error: 'Only records returned for correction can be resubmitted.',
        };
      }
      const check = validateLabRecordForSubmission(record);
      if (!check.valid) {
        return { valid: false, httpStatus: 400, code: 'VALIDATION_ERROR', error: check.error };
      }
      return {
        valid: true,
        httpStatus: 200,
        nextStatus: 'pending_technical_review',
        nextRevision: currentRevision + 1,
      };
    }

    case 'tech_approve': {
      if (actorRole !== 'technical_manager') {
        return {
          valid: false,
          httpStatus: 403,
          code: 'FORBIDDEN',
          error: 'Only Technical Managers can perform technical approval.',
        };
      }
      if (record.user_id === actorId) {
        return {
          valid: false,
          httpStatus: 403,
          code: 'SELF_APPROVAL',
          error: 'Self-approval is prohibited. You cannot approve your own submission.',
        };
      }
      if (currentStatus !== 'pending_technical_review') {
        return {
          valid: false,
          httpStatus: 409,
          code: 'INVALID_TRANSITION',
          error: 'Only records awaiting technical review can be technically approved.',
        };
      }
      if (record.tech_approved_revision === currentRevision) {
        return {
          valid: false,
          httpStatus: 409,
          code: 'ALREADY_TECH_APPROVED',
          error: 'This revision has already been technically approved.',
        };
      }
      return {
        valid: true,
        httpStatus: 200,
        nextStatus: 'pending_qa_approval',
        nextRevision: currentRevision,
      };
    }

    case 'tech_return': {
      if (actorRole !== 'technical_manager') {
        return {
          valid: false,
          httpStatus: 403,
          code: 'FORBIDDEN',
          error: 'Only Technical Managers can return records during technical review.',
        };
      }
      if (currentStatus !== 'pending_technical_review') {
        return {
          valid: false,
          httpStatus: 409,
          code: 'INVALID_TRANSITION',
          error: 'Only records awaiting technical review can be returned.',
        };
      }
      if (cleanRemarks.length < 3) {
        return {
          valid: false,
          httpStatus: 400,
          code: 'REMARKS_REQUIRED',
          error: 'Mandatory correction remarks (minimum 3 characters) are required when returning a record.',
        };
      }
      return {
        valid: true,
        httpStatus: 200,
        nextStatus: 'returned_for_correction',
        nextRevision: currentRevision,
      };
    }

    case 'qa_approve': {
      if (actorRole !== 'qa_manager') {
        return {
          valid: false,
          httpStatus: 403,
          code: 'FORBIDDEN',
          error: 'Only QA Managers can perform final approval and locking.',
        };
      }
      if (record.user_id === actorId) {
        return {
          valid: false,
          httpStatus: 403,
          code: 'SELF_APPROVAL',
          error: 'Self-approval is prohibited. You cannot approve your own submission.',
        };
      }
      if (currentStatus !== 'pending_qa_approval') {
        return {
          valid: false,
          httpStatus: 409,
          code: 'INVALID_TRANSITION',
          error: 'Mandatory technical review must be completed before QA final approval.',
        };
      }
      if (record.qa_approved_revision === currentRevision) {
        return {
          valid: false,
          httpStatus: 409,
          code: 'ALREADY_QA_APPROVED',
          error: 'This revision has already received final QA approval.',
        };
      }
      if (record.tech_approved_revision !== currentRevision) {
        return {
          valid: false,
          httpStatus: 409,
          code: 'STALE_TECH_APPROVAL',
          error: 'Technical approval does not match the current revision.',
        };
      }
      if (record.tech_reviewed_by_id && record.tech_reviewed_by_id === actorId) {
        return {
          valid: false,
          httpStatus: 403,
          code: 'SAME_APPROVER',
          error: 'The same individual cannot perform both technical review and final QA approval for the same revision.',
        };
      }
      return {
        valid: true,
        httpStatus: 200,
        nextStatus: 'finalized',
        nextRevision: currentRevision,
      };
    }

    case 'qa_return': {
      if (actorRole !== 'qa_manager') {
        return {
          valid: false,
          httpStatus: 403,
          code: 'FORBIDDEN',
          error: 'Only QA Managers can return records during final QA approval.',
        };
      }
      if (currentStatus !== 'pending_qa_approval') {
        return {
          valid: false,
          httpStatus: 409,
          code: 'INVALID_TRANSITION',
          error: 'Only records awaiting QA approval can be returned at this stage.',
        };
      }
      if (cleanRemarks.length < 3) {
        return {
          valid: false,
          httpStatus: 400,
          code: 'REMARKS_REQUIRED',
          error: 'Mandatory correction remarks (minimum 3 characters) are required when returning a record.',
        };
      }
      return {
        valid: true,
        httpStatus: 200,
        nextStatus: 'returned_for_correction',
        nextRevision: currentRevision,
      };
    }

    default:
      return {
        valid: false,
        httpStatus: 400,
        code: 'UNKNOWN_ACTION',
        error: 'Unsupported workflow action.',
      };
  }
}

export function computeApprovalCounts(
  records: Partial<LaboratoryRecord>[],
  role: LabRole | string
): ApprovalCounts {
  const counts: ApprovalCounts = {
    draft: 0,
    pending_technical_review: 0,
    pending_qa_approval: 0,
    returned_for_correction: 0,
    finalized: 0,
    legacy: 0,
    total_submitted: 0,
    attention_count: 0,
    historical_returns: 0,
    historical_tech_reviewed: 0,
    total_revisions_submitted: 0,
  };

  for (const r of records) {
    const st = normalizeWorkflowStatus(r);
    counts[st] += 1;
  }

  counts.total_submitted =
    counts.pending_technical_review +
    counts.pending_qa_approval +
    counts.returned_for_correction +
    counts.finalized;

  if (role === 'tester') {
    counts.attention_count = counts.returned_for_correction;
  } else if (role === 'technical_manager') {
    counts.attention_count = counts.pending_technical_review;
  } else if (role === 'qa_manager') {
    counts.attention_count = counts.pending_qa_approval;
  }

  return counts;
}

export interface MinimalApprovalEvent {
  record_id: string;
  revision_number?: number | null;
  event_type: string;
}

export interface HistoricalMetricsResult {
  historical_returns: number;
  historical_tech_reviewed: number;
  total_revisions_submitted: number;
  returnedRecordIds: Set<string>;
  techApprovedRecordIds: Set<string>;
  returnCountByRecord: Record<string, number>;
}

/**
 * Computes deduplicated historical activity counters from laboratory_approval_events.
 * Deduplicates by (record_id, revision_number) so multiple events in the same revision never double-count.
 */
export function computeHistoricalMetrics(
  authorizedRecordIds: Set<string>,
  events: MinimalApprovalEvent[]
): HistoricalMetricsResult {
  const returnRevKeys = new Set<string>();
  const techApprovedRevKeys = new Set<string>();
  const submittedRevKeys = new Set<string>();
  const returnedRecordIds = new Set<string>();
  const techApprovedRecordIds = new Set<string>();
  const returnCountByRecord: Record<string, number> = {};

  for (const evt of events) {
    if (!authorizedRecordIds.has(evt.record_id)) continue;
    const rev = Number(evt.revision_number ?? 1);
    const revKey = `${evt.record_id}::${rev}`;

    if (evt.event_type === 'TECH_RETURNED' || evt.event_type === 'QA_RETURNED') {
      if (!returnRevKeys.has(revKey)) {
        returnRevKeys.add(revKey);
        returnedRecordIds.add(evt.record_id);
        returnCountByRecord[evt.record_id] = (returnCountByRecord[evt.record_id] || 0) + 1;
      }
    } else if (evt.event_type === 'TECH_APPROVED') {
      techApprovedRevKeys.add(revKey);
      techApprovedRecordIds.add(evt.record_id);
    } else if (evt.event_type === 'SUBMITTED' || evt.event_type === 'RESUBMITTED') {
      submittedRevKeys.add(revKey);
    }
  }

  return {
    historical_returns: returnRevKeys.size,
    historical_tech_reviewed: techApprovedRevKeys.size,
    total_revisions_submitted: submittedRevKeys.size,
    returnedRecordIds,
    techApprovedRecordIds,
    returnCountByRecord,
  };
}
