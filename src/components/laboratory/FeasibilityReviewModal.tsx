'use client';

import React, { useState } from 'react';
import {
  X,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Users,
  ClipboardCheck,
  Calendar,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { LabRole, LaboratoryServiceRequest } from '@/types';
import {
  CHEMICAL_TEST_OPTIONS,
  MECHANICAL_TEST_OPTIONS,
  SERVICE_REQUEST_STATUS_META,
} from '@/lib/laboratory/serviceRequestConstants';
import { formatDateDDMMYYYY } from '@/lib/laboratory/exportService';
import { useConfirmationModal } from '@/contexts/ConfirmationModalContext';
import { broadcastWorkflowSync } from '@/lib/realtime/workflowSync';

export interface ActiveTesterOption {
  user_id: string;
  full_name: string;
  email: string;
}

interface FeasibilityReviewModalProps {
  request: LaboratoryServiceRequest;
  userRole: LabRole | string;
  userName: string;
  testers: ActiveTesterOption[];
  onClose: () => void;
  onUpdated: () => void;
}

const MECH_MAP = Object.fromEntries(MECHANICAL_TEST_OPTIONS.map((t) => [t.key, t.label]));
const CHEM_MAP = Object.fromEntries(CHEMICAL_TEST_OPTIONS.map((t) => [t.key, t.label]));

export const FeasibilityReviewModal: React.FC<FeasibilityReviewModalProps> = ({
  request,
  userRole,
  userName,
  testers,
  onClose,
  onUpdated,
}) => {
  const { showSuccess, showError } = useConfirmationModal();
  const isTechManager = userRole === 'technical_manager';
  const today = new Date().toISOString().split('T')[0];

  const [reviewDate, setReviewDate] = useState(request.review_date || today);
  const [manpower, setManpower] = useState<'Yes' | 'No'>(request.manpower_available || 'Yes');
  const [equipment, setEquipment] = useState<'OK' | 'Not OK'>(request.equipment_status || 'OK');
  const [reagents, setReagents] = useState<'Yes' | 'No'>(request.reagents_available || 'Yes');
  const [conformityConfirmed, setConformityConfirmed] = useState<'Yes' | 'No'>(
    request.conformity_confirmed || (request.conformity_statement_required ? 'Yes' : 'No')
  );
  const [conformitySpec, setConformitySpec] = useState(request.conformity_specification || '');
  const [conformityRule, setConformityRule] = useState(request.conformity_decision_rule || '');
  const [outsourcing, setOutsourcing] = useState<'Yes' | 'No'>(request.outsourcing_required || 'No');
  const [methodDeviation, setMethodDeviation] = useState<'Yes' | 'No'>(request.method_deviation || 'No');
  const [testWitnessConfirmed, setTestWitnessConfirmed] = useState<'Yes' | 'No'>(
    request.test_witness_confirmed || (request.test_witness_required ? 'Yes' : 'No')
  );
  const [remnantReturnConfirmed, setRemnantReturnConfirmed] = useState<'Yes' | 'No'>(
    request.remnant_return_confirmed || (request.remnant_return_required ? 'Yes' : 'No')
  );
  const [reviewRemarks, setReviewRemarks] = useState(request.review_remarks || '');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  // Sample-level Work Allocation State
  const samples = request.samples || [];
  const defaultCompletion = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];
  const [allocations, setAllocations] = useState<
    Record<
      string,
      {
        assigned_tester_id: string;
        assignment_date: string;
        expected_completion_date: string;
        special_instructions: string;
      }
    >
  >(() => {
    const map: Record<string, any> = {};
    for (const s of samples) {
      map[s.id] = {
        assigned_tester_id: s.assigned_tester_id || (testers[0]?.user_id || ''),
        assignment_date: s.assignment_date || today,
        expected_completion_date: s.expected_completion_date || defaultCompletion,
        special_instructions: s.special_instructions || '',
      };
    }
    return map;
  });
  const [allocating, setAllocating] = useState(false);

  const statusMeta = SERVICE_REQUEST_STATUS_META[request.status];
  const canReview =
    isTechManager &&
    (request.status === 'pending_review' || request.status === 'clarification_required' || request.status === 'rejected');
  const canAllocate = isTechManager && (request.status === 'approved' || request.status === 'assigned');

  const handleReviewAction = async (action: 'approve' | 'reject' | 'clarify') => {
    setReviewSubmitting(true);
    try {
      const res = await fetch(`/api/laboratory-requests/${encodeURIComponent(request.id)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          review_date: reviewDate,
          manpower_available: manpower,
          equipment_status: equipment,
          reagents_available: reagents,
          conformity_confirmed: conformityConfirmed,
          conformity_specification: conformitySpec.trim() || undefined,
          conformity_decision_rule: conformityRule.trim() || undefined,
          outsourcing_required: outsourcing,
          method_deviation: methodDeviation,
          test_witness_confirmed: testWitnessConfirmed,
          remnant_return_confirmed: remnantReturnConfirmed,
          review_remarks: reviewRemarks.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showError({ title: 'Review Validation Error', message: data.error || 'Could not save feasibility review.' });
        return;
      }

      broadcastWorkflowSync('requests');
      showSuccess({
        type: 'update',
        title:
          action === 'approve'
            ? 'Feasibility Approved'
            : action === 'reject'
            ? 'Request Rejected'
            : 'Returned for Clarification',
        message: `Request ${request.request_number} updated.`,
      });
      onUpdated();
      if (action !== 'approve') onClose();
    } catch (err: any) {
      showError({ title: 'Network Error', message: err?.message || 'Failed to submit review.' });
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleAllocateWork = async () => {
    if (samples.length === 0) return;
    setAllocating(true);
    try {
      const payload = {
        request_id: request.id,
        allocations: samples.map((s) => ({
          sample_id: s.id,
          ...(allocations[s.id] || {}),
        })),
      };
      const res = await fetch('/api/laboratory-requests/allocate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        showError({ title: 'Work Allocation Failed', message: data.error || 'Unable to allocate work.' });
        return;
      }

      broadcastWorkflowSync('requests');
      showSuccess({
        type: 'create',
        title: 'Work Allocated Successfully',
        message: `Assigned ${samples.length} sample(s) for ${request.request_number}.`,
      });
      onUpdated();
      onClose();
    } catch (err: any) {
      showError({ title: 'Network Error', message: err?.message || 'Failed to allocate work.' });
    } finally {
      setAllocating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-slate-200 bg-slate-50/70">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-mono font-bold text-slate-700 bg-white px-2.5 py-0.5 rounded border border-slate-200">
                {request.request_number}
              </span>
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border ${statusMeta.badgeClass}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                {statusMeta.label}
              </span>
              <span className="text-xs text-slate-500">BIS Week {request.bis_week_number}</span>
            </div>
            <h3 className="text-lg font-bold text-slate-900 mt-1">
              Review of Test Request &amp; Work Allocation
            </h3>
            <p className="text-xs text-slate-500">
              Requested on <strong>{formatDateDDMMYYYY(request.request_date)}</strong> by{' '}
              <strong>{request.customer_name}</strong> ({request.department}) &bull; {request.requester_type === 'external' ? 'External Customer' : 'Internal Dept'}
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Auto-retrieved Request Summary & Samples */}
          <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                Requested Samples &amp; Parameters ({samples.length})
              </h4>
              <div className="flex flex-wrap gap-2 text-[11px]">
                <span className="px-2 py-0.5 rounded bg-white border border-slate-200">
                  Test Witness: <strong>{request.test_witness_required ? 'Required' : 'Not Required'}</strong>
                </span>
                <span className="px-2 py-0.5 rounded bg-white border border-slate-200">
                  Remnant Return: <strong>{request.remnant_return_required ? 'Required' : 'Not Required'}</strong>
                </span>
                <span className="px-2 py-0.5 rounded bg-white border border-slate-200">
                  Conformity Statement: <strong>{request.conformity_statement_required ? 'Required' : 'Not Required'}</strong>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {samples.map((s, idx) => (
                <div key={s.id} className="p-3 rounded-xl bg-white border border-slate-200 text-xs space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">
                      #{idx + 1} {s.product_type}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500">
                      Lab ID: {s.sample_lab_id || 'Pending'} &bull; {s.sample_quantity_kg ?? '—'} kg
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    <strong>Mechanical ({s.mechanical_tests.length}):</strong>{' '}
                    {s.mechanical_tests.map((k) => MECH_MAP[k] || k).join(', ') || 'None'}
                  </div>
                  <div className="text-[11px] text-slate-600">
                    <strong>Chemical ({s.chemical_tests.length}):</strong>{' '}
                    {s.chemical_tests.map((k) => CHEM_MAP[k] || k).join(', ') || 'None'}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 8 Feasibility Review Parameters */}
          <div className="p-4 rounded-xl border border-blue-200 bg-blue-50/30 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-blue-900 flex items-center gap-1.5">
                <ClipboardCheck className="w-4 h-4" /> Technical Manager Feasibility Review
              </h4>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-600">Reviewer:</span>
                <strong>{request.reviewed_by_name || (isTechManager ? userName : 'Pending')}</strong>
                <span className="text-slate-400">&bull;</span>
                <label className="text-slate-600">Date of Review:</label>
                <input
                  type="date"
                  disabled={!canReview}
                  value={reviewDate}
                  onChange={(e) => setReviewDate(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs disabled:bg-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              {[
                { label: 'Manpower Availability', val: manpower, set: setManpower, opts: ['Yes', 'No'] },
                { label: 'Status of Test Equipment', val: equipment, set: setEquipment, opts: ['OK', 'Not OK'] },
                { label: 'Availability of Reagents / CRM / Chemicals', val: reagents, set: setReagents, opts: ['Yes', 'No'] },
                { label: 'Statement of Conformity in Test Report', val: conformityConfirmed, set: setConformityConfirmed, opts: ['Yes', 'No'] },
                { label: 'Outsourcing of Testing', val: outsourcing, set: setOutsourcing, opts: ['Yes', 'No'] },
                { label: 'Deviation in Test Method', val: methodDeviation, set: setMethodDeviation, opts: ['Yes', 'No'] },
                { label: 'Test Witness Request', val: testWitnessConfirmed, set: setTestWitnessConfirmed, opts: ['Yes', 'No'] },
                { label: 'Remnant Sample to Be Returned', val: remnantReturnConfirmed, set: setRemnantReturnConfirmed, opts: ['Yes', 'No'] },
              ].map((item) => (
                <div key={item.label} className="p-3 rounded-xl bg-white border border-slate-200 space-y-1.5">
                  <div className="font-semibold text-slate-700 text-[11px]">{item.label}</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {item.opts.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        disabled={!canReview}
                        onClick={() => (item.set as any)(opt)}
                        className={`py-1 px-2 rounded-lg text-xs font-semibold border transition-colors ${
                          item.val === opt
                            ? opt === 'No' || opt === 'Not OK'
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-slate-600 border-slate-200'
                        } disabled:opacity-70`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {conformityConfirmed === 'Yes' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-white border border-blue-200">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Applicable Specification (for Conformity) <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    disabled={!canReview}
                    value={conformitySpec}
                    onChange={(e) => setConformitySpec(e.target.value)}
                    placeholder="e.g. IS 269:2015 / IS 1489 Part 1"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Agreed Decision Rule <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    disabled={!canReview}
                    value={conformityRule}
                    onChange={(e) => setConformityRule(e.target.value)}
                    placeholder="e.g. Simple acceptance (binary rule)"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Technical Manager Remarks{' '}
                <span className="font-normal text-slate-500">
                  (Mandatory for Reject / Return for Clarification / Resource Limitation / Deviation / Outsourcing)
                </span>
              </label>
              <textarea
                rows={2}
                disabled={!canReview}
                value={reviewRemarks}
                onChange={(e) => setReviewRemarks(e.target.value)}
                placeholder="Document feasibility notes, resource alternatives, customer agreement, or clarification details..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 disabled:bg-slate-100"
              />
            </div>

            {canReview && (
              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={reviewSubmitting}
                  onClick={() => handleReviewAction('reject')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-semibold disabled:opacity-50"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Reject Request
                </button>
                <button
                  type="button"
                  disabled={reviewSubmitting}
                  onClick={() => handleReviewAction('clarify')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-semibold disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Return for Clarification
                </button>
                <button
                  type="button"
                  disabled={reviewSubmitting}
                  onClick={() => handleReviewAction('approve')}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
                >
                  {reviewSubmitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  Approve Request
                </button>
              </div>
            )}
          </div>

          {/* Work Allocation Section (Enabled ONLY after Feasibility Approval) */}
          {(request.status === 'approved' || request.status === 'assigned') && (
            <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/30 space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-900 flex items-center gap-1.5">
                  <Users className="w-4 h-4" /> Sample-Level Work Allocation to Active Testers
                </h4>
                {testers.length === 0 && (
                  <span className="text-xs text-rose-700 font-semibold flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> No active Testers found in User Management
                  </span>
                )}
              </div>

              <div className="space-y-3">
                {samples.map((s, idx) => {
                  const state = allocations[s.id] || {
                    assigned_tester_id: '',
                    assignment_date: today,
                    expected_completion_date: defaultCompletion,
                    special_instructions: '',
                  };
                  return (
                    <div key={s.id} className="p-3.5 rounded-xl bg-white border border-slate-200 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
                      <div>
                        <div className="text-xs font-bold text-slate-900">
                          #{idx + 1} {s.product_type}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">{s.sample_lab_id || 'Pending Lab ID'}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          {s.mechanical_tests.length} Mech, {s.chemical_tests.length} Chem
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Assigned Tester</label>
                        <select
                          disabled={!canAllocate}
                          value={state.assigned_tester_id}
                          onChange={(e) =>
                            setAllocations((prev) => ({
                              ...prev,
                              [s.id]: { ...state, assigned_tester_id: e.target.value },
                            }))
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                        >
                          <option value="">Select Tester...</option>
                          {testers.map((t) => (
                            <option key={t.user_id} value={t.user_id}>
                              {t.full_name} ({t.email})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Assignment Date</label>
                        <input
                          type="date"
                          disabled={!canAllocate}
                          value={state.assignment_date}
                          onChange={(e) =>
                            setAllocations((prev) => ({
                              ...prev,
                              [s.id]: { ...state, assignment_date: e.target.value },
                            }))
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Expected Completion</label>
                        <input
                          type="date"
                          disabled={!canAllocate}
                          value={state.expected_completion_date}
                          onChange={(e) =>
                            setAllocations((prev) => ({
                              ...prev,
                              [s.id]: { ...state, expected_completion_date: e.target.value },
                            }))
                          }
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">Special Instructions</label>
                        <input
                          type="text"
                          disabled={!canAllocate}
                          value={state.special_instructions}
                          onChange={(e) =>
                            setAllocations((prev) => ({
                              ...prev,
                              [s.id]: { ...state, special_instructions: e.target.value },
                            }))
                          }
                          placeholder="Optional notes for Tester"
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {canAllocate && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={allocating || testers.length === 0}
                    onClick={handleAllocateWork}
                    className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
                  >
                    {allocating ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Calendar className="w-3.5 h-3.5" />}
                    <span>{request.status === 'assigned' ? 'Update Work Allocation' : 'Confirm Work Allocation'}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Review History */}
          {Array.isArray(request.review_history) && request.review_history.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Feasibility Review History</h4>
              <div className="space-y-2">
                {request.review_history.map((h, i) => (
                  <div key={i} className="p-3 rounded-xl border border-slate-200 bg-slate-50 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-slate-900 uppercase">{h.action}</span> &bull;{' '}
                      <span className="font-semibold text-slate-700">{h.reviewer_name}</span>
                      {h.remarks && <p className="text-slate-600 mt-0.5">&ldquo;{h.remarks}&rdquo;</p>}
                    </div>
                    <span className="text-[11px] font-mono text-slate-500">{formatDateDDMMYYYY(h.review_date)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
