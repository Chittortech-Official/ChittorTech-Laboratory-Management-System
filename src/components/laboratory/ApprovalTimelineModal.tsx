'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Lock,
  Send,
  RotateCcw,
  User,
  FileText,
  Edit3,
  Loader2,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { ApprovalAction, ApprovalEvent, LabRole, LaboratoryRecord } from '@/types';
import { CHEMICAL_PARAMETERS } from '@/lib/laboratory/constants';
import {
  DEFECT_PARAMETER_CATALOG,
  buildRevisionComparisons,
  extractAuthoritativeParameterValue,
} from '@/lib/laboratory/defectTracking';
import { getWorkflowStatusMeta, normalizeWorkflowStatus } from '@/lib/laboratory/approvalWorkflow';
import { formatDateDDMMYYYY } from '@/lib/laboratory/exportService';
import { calculateBoguePhases } from '@/lib/laboratory/bogueEngine';
import { useConfirmationModal } from '@/contexts/ConfirmationModalContext';
import { broadcastWorkflowSync } from '@/lib/realtime/workflowSync';

interface ApprovalTimelineModalProps {
  record: LaboratoryRecord;
  userRole: LabRole | string;
  userId: string;
  onClose: () => void;
  onTransitionComplete: () => void;
  onEditReturnedOrDraft?: (record: LaboratoryRecord) => void;
  onPermanentDelete?: (record: LaboratoryRecord) => void;
}

const EVENT_LABELS: Record<string, { label: string; color: string }> = {
  DRAFT_CREATED: { label: 'Draft Created', color: 'bg-slate-100 text-slate-700 border-slate-300' },
  DRAFT_UPDATED: { label: 'Draft Updated', color: 'bg-slate-100 text-slate-700 border-slate-300' },
  SUBMITTED: { label: 'Submitted for Technical Review', color: 'bg-amber-50 text-amber-800 border-amber-300' },
  TECH_APPROVED: { label: 'Approved by Technical Manager & Forwarded to QA', color: 'bg-blue-50 text-blue-800 border-blue-300' },
  TECH_RETURNED: { label: 'Returned for Correction by Technical Manager', color: 'bg-rose-50 text-rose-800 border-rose-300' },
  QA_APPROVED: { label: 'Approved by QA Manager', color: 'bg-emerald-50 text-emerald-800 border-emerald-300' },
  QA_RETURNED: { label: 'Returned for Correction by QA Manager', color: 'bg-rose-50 text-rose-800 border-rose-300' },
  CORRECTED: { label: 'Corrected by Tester', color: 'bg-indigo-50 text-indigo-800 border-indigo-300' },
  RESUBMITTED: { label: 'Resubmitted for Technical Review', color: 'bg-amber-50 text-amber-800 border-amber-300' },
  FINALIZED_LOCKED: { label: 'Finalized & Locked by QA Manager', color: 'bg-emerald-100 text-emerald-900 border-emerald-400' },
};

function formatDateTimeIST(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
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

function formatRoleLabel(role?: string | null): string {
  if (role === 'technical_manager') return 'Technical Manager';
  if (role === 'qa_manager') return 'QA Manager';
  if (role === 'tester') return 'Tester';
  return role || 'QA Personnel';
}

function formatStatusLabel(status?: string | null): string {
  if (!status) return 'New';
  const map: Record<string, string> = {
    draft: 'Draft',
    pending_technical_review: 'Pending Technical Review',
    pending_qa_approval: 'Pending QA Approval',
    returned_for_correction: 'Returned for Correction',
    finalized: 'Finalized & Locked',
    legacy: 'Legacy Record',
  };
  return map[status] || status;
}

function extractChemicalSnapshot(snapshot?: Record<string, any> | null): Record<string, any> | null {
  if (!snapshot) return null;
  if (snapshot.chemical && typeof snapshot.chemical === 'object') {
    return snapshot.chemical;
  }
  return snapshot;
}

export const ApprovalTimelineModal: React.FC<ApprovalTimelineModalProps> = ({
  record,
  userRole,
  userId,
  onClose,
  onTransitionComplete,
  onEditReturnedOrDraft,
  onPermanentDelete,
}) => {
  const { showSuccess, showError } = useConfirmationModal();
  const [liveRecord, setLiveRecord] = useState<LaboratoryRecord>(record);
  const [events, setEvents] = useState<ApprovalEvent[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [remarks, setRemarks] = useState('');
  const [selectedDefects, setSelectedDefects] = useState<
    Array<{ parameter: string; section: 'chemical' | 'mechanical' | 'coal'; label: string; unit: string; isCalculated: boolean; remark: string }>
  >([]);
  const [showDefectPicker, setShowDefectPicker] = useState(false);
  const [processingAction, setProcessingAction] = useState<ApprovalAction | null>(null);
  const inFlightRef = useRef(false);
  const [expandedSnapshotId, setExpandedSnapshotId] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{
    action: ApprovalAction;
    title: string;
    msg: string;
    successMsg: string;
    isReturn: boolean;
  } | null>(null);

  useEffect(() => {
    setLiveRecord(record);
  }, [record]);

  const statusMeta = getWorkflowStatusMeta(liveRecord);
  const wfStatus = normalizeWorkflowStatus(liveRecord);
  const revision = Number(liveRecord.revision_number ?? 1);

  const bogue = calculateBoguePhases({
    lime: record.lime,
    silica: record.silica,
    alumina: record.alumina,
    iron: record.iron,
    so3: record.so3,
    magnesia: record.magnesia,
    k2o: record.k2o ?? null,
    na2o: record.na2o ?? null,
    free_lime: record.free_lime ?? null,
  });

  useEffect(() => {
    let active = true;
    const loadDetails = async () => {
      setLoadingEvents(true);
      try {
        const res = await fetch(`/api/approvals?recordId=${encodeURIComponent(record.id)}`, {
          cache: 'no-store',
        });
        const data = await res.json();
        if (active && res.ok) {
          if (data.record) setLiveRecord(data.record);
          if (Array.isArray(data.events)) setEvents(data.events);
        }
      } catch (err) {
        console.warn('Could not load approval timeline:', err);
      } finally {
        if (active) setLoadingEvents(false);
      }
    };
    loadDetails();
    return () => {
      active = false;
    };
  }, [record.id]);

  const requestTransition = (action: ApprovalAction) => {
    const isReturn = action === 'tech_return' || action === 'qa_return';
    if (isReturn && remarks.trim().length < 3) {
      showError({
        title: 'Remarks Required',
        message: 'Please enter mandatory correction remarks (at least 3 characters) before returning this record.',
      });
      return;
    }

    if (isReturn && selectedDefects.length > 0) {
      const missingInstruction = selectedDefects.find((d) => d.remark.trim().length < 3);
      if (missingInstruction) {
        showError({
          title: 'Parameter Instruction Required',
          message: `Please enter a correction instruction (at least 3 characters) for "${missingInstruction.label}".`,
        });
        return;
      }
    }

    const actionLabels: Record<ApprovalAction, { title: string; msg: string; successMsg: string }> = {
      submit: {
        title: 'Submit for Technical Review?',
        msg: `Submit "${record.sample_id}" (${record.category}) to the Technical Manager for Level 2 review? Once submitted, ordinary editing is locked.`,
        successMsg: 'Laboratory Record Submitted Successfully.',
      },
      resubmit: {
        title: 'Resubmit Corrected Record?',
        msg: `Resubmit "${record.sample_id}" as Revision ${revision + 1} for Technical Review?`,
        successMsg: 'Corrected Record Resubmitted Successfully.',
      },
      tech_approve: {
        title: 'Approve & Forward to QA Manager?',
        msg: `Confirm technical review approval for "${record.sample_id}" (Rev ${revision}) and forward to the QA Manager for final approval?`,
        successMsg: 'Technical Review Completed Successfully.',
      },
      tech_return: {
        title: 'Return Record for Correction?',
        msg: `Return "${record.sample_id}" to the Tester for correction with your remarks?`,
        successMsg: 'Laboratory Record Returned for Correction.',
      },
      qa_approve: {
        title: 'Final Approve & Lock Record?',
        msg: `Grant final QA approval for "${record.sample_id}" (Rev ${revision})? Once finalized, the record will be permanently locked against modification or deletion.`,
        successMsg: 'Laboratory Record Finalized and Locked Successfully.',
      },
      qa_return: {
        title: 'Return Record for Correction?',
        msg: `Return "${record.sample_id}" to the Tester for correction? Both approval levels will be required again after resubmission.`,
        successMsg: 'Laboratory Record Returned for Correction.',
      },
    };

    const meta = actionLabels[action];
    setPendingConfirm({ action, ...meta, isReturn });
  };

  const executeTransition = async () => {
    if (!pendingConfirm || inFlightRef.current) return;
    inFlightRef.current = true;
    const { action, successMsg } = pendingConfirm;
    setProcessingAction(action);
    try {
      const res = await fetch(`/api/approvals/${encodeURIComponent(liveRecord.id)}/transition`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          expectedStatus: wfStatus,
          expectedRevision: revision,
          remarks: remarks.trim() || undefined,
          ...(pendingConfirm.isReturn && selectedDefects.length > 0
            ? {
                defectDetails: selectedDefects.map((d) => ({
                  parameter: d.parameter,
                  section: d.section,
                  remark: d.remark.trim(),
                })),
              }
            : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showError({
          title: 'Workflow Action Failed',
          message: data.error || 'Unable to complete workflow transition.',
        });
        setPendingConfirm(null);
        if (res.status === 409) {
          broadcastWorkflowSync('approvals');
          await Promise.resolve(onTransitionComplete());
          onClose();
        }
        return;
      }
      if (data.record) {
        setLiveRecord(data.record);
      }
      setPendingConfirm(null);
      broadcastWorkflowSync('approvals');
      broadcastWorkflowSync('requests');
      showSuccess({
        type: 'update',
        title: 'Workflow Updated',
        message: successMsg,
      });
      await Promise.resolve(onTransitionComplete());
      onClose();
    } catch (err: any) {
      showError({
        title: 'Network Error',
        message: err?.message || 'Failed to communicate with approval server.',
      });
    } finally {
      inFlightRef.current = false;
      setProcessingAction(null);
    }
  };

  const canTesterEdit =
    userRole === 'tester' &&
    liveRecord.user_id === userId &&
    (wfStatus === 'draft' || wfStatus === 'returned_for_correction') &&
    !liveRecord.is_locked;

  const canTesterSubmitDraft =
    userRole === 'tester' && liveRecord.user_id === userId && wfStatus === 'draft';

  const canTechReview =
    userRole === 'technical_manager' &&
    wfStatus === 'pending_technical_review' &&
    liveRecord.user_id !== userId &&
    liveRecord.tech_approved_revision !== revision;

  const canQaApprove =
    userRole === 'qa_manager' &&
    wfStatus === 'pending_qa_approval' &&
    liveRecord.user_id !== userId &&
    liveRecord.tech_reviewed_by_id !== userId &&
    liveRecord.qa_approved_revision !== revision;

  const canQaReturn =
    userRole === 'qa_manager' && wfStatus === 'pending_qa_approval';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200 bg-slate-50/70">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-mono font-bold text-slate-600 bg-white px-2.5 py-0.5 rounded border border-slate-200">
                {record.application_ref || `REC-${record.id.slice(0, 6).toUpperCase()}`}
              </span>
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusMeta.badgeClass}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                {statusMeta.label}
              </span>
              <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                Rev {revision}
              </span>
              {record.is_locked && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                  <Lock className="w-3 h-3" /> Locked
                </span>
              )}
            </div>
            <h3 className="text-lg font-bold text-slate-900 mt-1.5">
              {record.sample_id || 'Sample'} &mdash; {record.category}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Test Date: <strong>{formatDateDDMMYYYY(record.test_date)}</strong> &bull; Shift: <strong>{record.shift || 'General'}</strong> &bull; Current Level: <strong>{statusMeta.levelLabel}</strong>
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors"
            aria-label="Close details"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Return Remarks Alert if returned */}
          {wfStatus === 'returned_for_correction' && record.return_remarks && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <p className="font-bold text-rose-900">
                  Returned for Correction by {record.returned_by_name || 'Reviewer'} ({formatRoleLabel(record.returned_by_role)})
                </p>
                <p className="text-rose-800">{record.return_remarks}</p>
                <p className="text-rose-600 font-mono text-[11px]">Returned at: {formatDateTimeIST(record.returned_at)}</p>
              </div>
            </div>
          )}

          {/* Three-Level Signoff Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Level 1 &bull; Tester Submission</div>
              <div className="text-sm font-bold text-slate-900 mt-1">{record.submitted_by_name || 'Not yet submitted'}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{formatDateTimeIST(record.submitted_at)}</div>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Level 2 &bull; Technical Review</div>
              <div className="text-sm font-bold text-slate-900 mt-1">{record.tech_reviewed_by_name || 'Pending Review'}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{formatDateTimeIST(record.tech_reviewed_at)}</div>
              {record.tech_remarks && (
                <p className="text-xs text-slate-700 mt-1.5 bg-white p-2 rounded border border-slate-200">{record.tech_remarks}</p>
              )}
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Level 3 &bull; QA Final Approval</div>
              <div className="text-sm font-bold text-slate-900 mt-1">{record.qa_reviewed_by_name || 'Pending QA Approval'}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{formatDateTimeIST(record.qa_reviewed_at || record.finalized_at)}</div>
              {record.qa_remarks && (
                <p className="text-xs text-slate-700 mt-1.5 bg-white p-2 rounded border border-slate-200">{record.qa_remarks}</p>
              )}
            </div>
          </div>

          {/* Chemical Measurements */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5" /> Laboratory Measurements &amp; Calculated Values
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
              {CHEMICAL_PARAMETERS.map((param) => {
                const val = record[param.key];
                return (
                  <div key={param.key} className="p-2.5 rounded-xl border border-slate-200 bg-white">
                    <div className="text-[11px] font-semibold text-slate-500">{param.label}</div>
                    <div className="text-sm font-bold text-slate-900 font-mono mt-0.5">
                      {val !== null && val !== undefined ? Number(val).toFixed(param.decimals) : '—'}
                      {val !== null && val !== undefined ? <span className="text-[10px] text-slate-400 ml-0.5">%</span> : null}
                    </div>
                  </div>
                );
              })}
              <div className="p-2.5 rounded-xl border border-blue-200 bg-blue-50/50">
                <div className="text-[11px] font-semibold text-blue-700">Na₂O eq</div>
                <div className="text-sm font-bold text-blue-900 font-mono mt-0.5">
                  {record.na2o_eq !== null && record.na2o_eq !== undefined ? Number(record.na2o_eq).toFixed(3) : '—'}
                </div>
              </div>
              <div className="p-2.5 rounded-xl border border-slate-200 bg-slate-50">
                <div className="text-[11px] font-semibold text-slate-600">LSF / SM / AM</div>
                <div className="text-xs font-bold text-slate-800 font-mono mt-0.5">
                  {bogue.lsf ?? '—'} / {bogue.sm ?? '—'} / {bogue.am ?? '—'}
                </div>
              </div>
            </div>
            {record.notes && (
              <div className="mt-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
                <strong className="text-slate-900">Notes:</strong> {record.notes}
              </div>
            )}

            {record.bench_observations && (
              <div className="mt-3 p-4 rounded-xl bg-blue-50/40 border border-blue-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-blue-950 uppercase tracking-wider">
                    Bench Data Observations &amp; Calculated Results ({String(record.bench_form_type || '').replace(/_/g, ' ').toUpperCase()})
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Start: <strong>{record.testing_start_date || '—'}</strong> &bull; Completed:{' '}
                    <strong>{record.testing_completed_date || '—'}</strong>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
                  <div className="p-3 bg-white rounded-lg border border-slate-200 overflow-x-auto">
                    <div className="font-bold text-slate-700 mb-1.5">Calculated Summary</div>
                    <pre className="font-mono text-slate-800 whitespace-pre-wrap break-words">
                      {JSON.stringify((record.bench_observations as any).calculated || {}, null, 2)}
                    </pre>
                  </div>
                  <div className="p-3 bg-white rounded-lg border border-slate-200 overflow-x-auto max-h-60 overflow-y-auto">
                    <div className="font-bold text-slate-700 mb-1.5">Raw Bench Observations</div>
                    <pre className="font-mono text-slate-700 whitespace-pre-wrap break-words">
                      {JSON.stringify((record.bench_observations as any).raw || {}, null, 2)}
                    </pre>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Chronological Approval & Revision Timeline */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" /> Chronological Approval &amp; Revision History
            </h4>
            {loadingEvents ? (
              <div className="flex items-center gap-2 text-xs text-slate-500 py-4">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading approval timeline...
              </div>
            ) : events.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500">
                No workflow transition events recorded yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {events.map((evt) => {
                  const meta = EVENT_LABELS[evt.event_type] || {
                    label: evt.event_type,
                    color: 'bg-slate-100 text-slate-700 border-slate-200',
                  };
                  const chemSnap = extractChemicalSnapshot(evt.snapshot);
                  const isSnapOpen = expandedSnapshotId === evt.id;

                  return (
                    <div key={evt.id} className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${meta.color}`}>
                              {meta.label}
                            </span>
                            <span className="text-[11px] font-mono font-semibold text-slate-600 bg-slate-100 px-1.5 py-0.5 rounded">
                              Rev {evt.revision_number}
                            </span>
                            {(evt.application_ref || record.application_ref) && (
                              <span className="text-[11px] font-mono text-slate-500">
                                {evt.application_ref || record.application_ref}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-700 flex flex-wrap items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-slate-400" />
                            <strong>{evt.actor_name}</strong> ({formatRoleLabel(evt.actor_role)})
                            <span className="text-slate-400">&bull;</span>
                            <span className="text-[11px] text-slate-600">
                              {formatStatusLabel(evt.previous_status)} &rarr; <strong>{formatStatusLabel(evt.new_status)}</strong>
                            </span>
                          </div>
                          {evt.remarks && (
                            <p className="text-xs text-slate-700 bg-slate-50 px-2.5 py-1.5 rounded border border-slate-200">
                              &ldquo;{evt.remarks}&rdquo;
                            </p>
                          )}
                        </div>
                        <div className="flex sm:flex-col items-center sm:items-end justify-between gap-1.5 shrink-0">
                          <div className="text-[11px] text-slate-500 font-mono">
                            {formatDateTimeIST(evt.created_at)}
                          </div>
                          {chemSnap && (
                            <button
                              type="button"
                              onClick={() => setExpandedSnapshotId(isSnapOpen ? null : evt.id)}
                              className="text-[11px] font-semibold text-blue-600 hover:text-blue-800 underline"
                            >
                              {isSnapOpen ? 'Hide Rev Snapshot' : `View Rev ${evt.revision_number} Snapshot`}
                            </button>
                          )}
                        </div>
                      </div>

                      {Array.isArray(evt.defect_details) && evt.defect_details.length > 0 && (
                        <div className="mt-1.5 space-y-1">
                          {evt.defect_details.map((d, idx) => (
                            <div
                              key={`${evt.id}-def-${d.section}-${d.parameter}-${idx}`}
                              className="text-[11px] px-2.5 py-1.5 rounded-lg bg-rose-50/80 border border-rose-200 text-rose-900 flex flex-wrap items-center justify-between gap-2"
                            >
                              <span>
                                <strong>{d.label}</strong> ({d.unit}):{' '}
                                <span className="font-mono">
                                  {d.original_value !== null && d.original_value !== undefined ? d.original_value : '—'}
                                </span>{' '}
                                &rarr; {d.remark}
                              </span>
                              {d.is_calculated && (
                                <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                                  Calculated (Verify inputs)
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {isSnapOpen && chemSnap && (
                        <div className="pt-2 border-t border-slate-100 bg-slate-50/70 rounded-lg p-2.5">
                          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                            Historical Measurement Snapshot (Read-Only &bull; Rev {evt.revision_number})
                          </div>
                          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 text-[11px]">
                            {CHEMICAL_PARAMETERS.map((p) => {
                              const v = chemSnap[p.key];
                              return (
                                <div key={p.key} className="bg-white px-2 py-1 rounded border border-slate-200">
                                  <span className="text-slate-500">{p.symbol}: </span>
                                  <span className="font-mono font-bold text-slate-800">
                                    {v !== null && v !== undefined ? Number(v).toFixed(p.decimals) : '—'}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                          {chemSnap.notes && (
                            <div className="text-[11px] text-slate-600 mt-1.5">
                              <strong>Notes:</strong> {chemSnap.notes}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Original vs Corrected Revision Comparison */}
          {(() => {
            const comparisons = buildRevisionComparisons(events, liveRecord);
            if (comparisons.length === 0) return null;
            return (
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> Original vs Corrected Revision Comparison
                </h4>
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                        <th className="py-2 px-2.5 font-bold">Parameter</th>
                        <th className="py-2 px-2.5 font-bold text-right">Original Value</th>
                        <th className="py-2 px-2.5 font-bold">Defect Remarks</th>
                        <th className="py-2 px-2.5 font-bold text-right">Corrected Value</th>
                        <th className="py-2 px-2.5 font-bold text-right">Difference</th>
                        <th className="py-2 px-2.5 font-bold">Revisions</th>
                        <th className="py-2 px-2.5 font-bold">Correction Time</th>
                        <th className="py-2 px-2.5 font-bold">Reviewing Officer</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {comparisons.map((row, idx) => (
                        <tr key={`${row.parameter}-${row.previousRevision}-${idx}`} className="odd:bg-white even:bg-slate-50/50">
                          <td className="py-1.5 px-2.5 font-semibold text-slate-900">
                            {row.label} <span className="text-slate-400">({row.unit})</span>
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono text-rose-700 font-semibold">
                            {row.originalValue !== null && row.originalValue !== undefined ? row.originalValue : '—'}
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-700 max-w-[220px]">{row.defectRemark}</td>
                          <td className="py-1.5 px-2.5 text-right font-mono text-emerald-700 font-bold">
                            {row.correctedValue !== null && row.correctedValue !== undefined ? row.correctedValue : '—'}
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-mono text-slate-700">{row.difference}</td>
                          <td className="py-1.5 px-2.5 font-mono text-slate-600">
                            Rev {row.previousRevision} &rarr; Rev {row.currentRevision}
                          </td>
                          <td className="py-1.5 px-2.5 text-slate-500 whitespace-nowrap">{formatDateTimeIST(row.correctionTimestamp)}</td>
                          <td className="py-1.5 px-2.5 text-slate-700">{row.reviewingOfficer}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}

          {/* Manager Review Remarks Input + Parameter-Level Defect Selection */}
          {(canTechReview || canQaApprove || canQaReturn) && (
            <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/40 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-bold text-slate-800">
                  Review Remarks{' '}
                  <span className="font-normal text-slate-500">
                    (Optional for Approval; Mandatory min 3 chars for Return for Correction)
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() => setShowDefectPicker((prev) => !prev)}
                  className="px-2.5 py-1 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-[11px] font-semibold transition-colors"
                >
                  {showDefectPicker ? 'Hide Parameter Defect Selector' : `Tag Defective Parameters (${selectedDefects.length})`}
                </button>
              </div>
              <textarea
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                rows={2}
                placeholder="Enter technical/QA review observations or mandatory correction instructions..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
              />

              {showDefectPicker && (
                <div className="p-3 rounded-xl border border-rose-200 bg-white space-y-3">
                  <div className="text-[11px] font-semibold text-slate-700">
                    Select defective parameters for <span className="font-mono text-blue-700">{liveRecord.sample_id}</span> ({liveRecord.category}):
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                    {DEFECT_PARAMETER_CATALOG.filter((item) =>
                      liveRecord.bench_form_type === 'mechanical'
                        ? item.section === 'mechanical'
                        : item.section === 'chemical'
                    ).map((item) => {
                      const active = selectedDefects.some(
                        (d) => d.parameter === item.key && d.section === item.section
                      );
                      return (
                        <button
                          key={`${item.section}:${item.key}`}
                          type="button"
                          onClick={() => {
                            if (active) {
                              setSelectedDefects((prev) =>
                                prev.filter((d) => !(d.parameter === item.key && d.section === item.section))
                              );
                            } else {
                              setSelectedDefects((prev) => [
                                ...prev,
                                {
                                  parameter: item.key,
                                  section: item.section,
                                  label: item.label,
                                  unit: item.unit,
                                  isCalculated: item.isCalculated,
                                  remark: '',
                                },
                              ]);
                            }
                          }}
                          className={`px-2 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                            active
                              ? 'bg-rose-600 text-white border-rose-600'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-rose-300'
                          }`}
                        >
                          {item.label} {item.isCalculated ? '(Calc)' : ''}
                        </button>
                      );
                    })}
                  </div>

                  {selectedDefects.length > 0 && (
                    <div className="space-y-2 pt-2 border-t border-slate-100">
                      {selectedDefects.map((d) => {
                        const origVal = extractAuthoritativeParameterValue(liveRecord, d.section, d.parameter);
                        return (
                          <div
                            key={`${d.section}:${d.parameter}`}
                            className="p-2.5 rounded-lg bg-rose-50/60 border border-rose-200 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="font-bold text-rose-900">
                                {d.label} ({d.unit}) &bull; Submitted:{' '}
                                <span className="font-mono">{origVal !== null && origVal !== undefined ? origVal : '—'}</span>
                                {d.isCalculated && (
                                  <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">
                                    Read-only Calculated — Tester verifies inputs
                                  </span>
                                )}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setSelectedDefects((prev) =>
                                    prev.filter((x) => !(x.parameter === d.parameter && x.section === d.section))
                                  )
                                }
                                className="text-rose-700 hover:text-rose-900 font-bold"
                              >
                                Remove
                              </button>
                            </div>
                            <input
                              type="text"
                              value={d.remark}
                              onChange={(e) => {
                                const val = e.target.value;
                                setSelectedDefects((prev) =>
                                  prev.map((x) =>
                                    x.parameter === d.parameter && x.section === d.section ? { ...x, remark: val } : x
                                  )
                                );
                              }}
                              placeholder={`Correction instruction for ${d.label} (min 3 chars)...`}
                              className="w-full h-8 px-2.5 rounded-lg border border-rose-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-rose-500"
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        {pendingConfirm && (
          <div className="px-6 py-3 bg-amber-50 border-t border-amber-200 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-amber-950">
              <strong>{pendingConfirm.title}</strong> {pendingConfirm.msg}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={processingAction !== null}
                onClick={() => setPendingConfirm(null)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={processingAction !== null}
                onClick={executeTransition}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold text-white ${
                  pendingConfirm.isReturn ? 'bg-rose-600 hover:bg-rose-700' : 'bg-blue-600 hover:bg-blue-700'
                } disabled:opacity-50`}
              >
                {processingAction ? 'Processing...' : 'Confirm'}
              </button>
            </div>
          </div>
        )}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
            >
              Close
            </button>
            {userRole === 'qa_manager' && onPermanentDelete && (
              <button
                type="button"
                onClick={() => onPermanentDelete(liveRecord)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Permanently Delete Record
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {canTesterEdit && onEditReturnedOrDraft && (
              <button
                onClick={() => {
                  onClose();
                  onEditReturnedOrDraft(record);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors"
              >
                <Edit3 className="w-3.5 h-3.5" />
                {wfStatus === 'returned_for_correction' ? 'Edit & Resubmit' : 'Edit Draft'}
              </button>
            )}

            {canTesterSubmitDraft && (
              <button
                disabled={processingAction !== null}
                onClick={() => requestTransition('submit')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50 transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                Submit for Technical Review
              </button>
            )}

            {canTechReview && (
              <>
                <button
                  disabled={processingAction !== null}
                  onClick={() => requestTransition('tech_return')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-semibold disabled:opacity-50 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Return for Correction
                </button>
                <button
                  disabled={processingAction !== null}
                  onClick={() => requestTransition('tech_approve')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50 transition-colors"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Approve &amp; Forward to QA Manager
                </button>
              </>
            )}

            {(canQaApprove || canQaReturn) && (
              <>
                <button
                  disabled={processingAction !== null}
                  onClick={() => requestTransition('qa_return')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-semibold disabled:opacity-50 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Return for Correction
                </button>
                {canQaApprove && (
                  <button
                    disabled={processingAction !== null}
                    onClick={() => requestTransition('qa_approve')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50 transition-colors"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Final Approve &amp; Lock
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
