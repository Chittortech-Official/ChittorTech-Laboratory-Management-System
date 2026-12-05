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
  computeAllocationProgress,
  generateDefaultSampleCode,
  isValidCalendarIsoDate,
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
  qualified_tests?: string | null;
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

  // Sample-level Sample Allotment State
  const samples = request.samples || [];
  const [allocations, setAllocations] = useState<
    Record<
      string,
      {
        sample_code_no: string;
        sample_description: string;
        given_by: string;
        date_of_receipt: string;
        chemical_tester_id: string;
        chemical_start_date: string;
        chemical_expected_completion_date: string;
        mechanical_tester_id: string;
        mechanical_start_date: string;
        mechanical_expected_completion_date: string;
        expected_completion_date: string;
        allotment_remarks: string;
      }
    >
  >(() => {
    const map: Record<string, any> = {};
    samples.forEach((s, idx) => {
      map[s.id] = {
        sample_code_no: s.sample_code_no || s.sample_lab_id || generateDefaultSampleCode(request.request_number, idx),
        sample_description: s.sample_description || `${s.product_type} — ${request.sample_details || 'Cement Sample'}`,
        given_by: s.given_by || `${request.customer_name} (${request.department})`,
        date_of_receipt: s.date_of_receipt || '',
        chemical_tester_id: s.chemical_tester_id || '',
        chemical_start_date: s.chemical_start_date || '',
        chemical_expected_completion_date: s.chemical_expected_completion_date || '',
        mechanical_tester_id: s.mechanical_tester_id || '',
        mechanical_start_date: s.mechanical_start_date || '',
        mechanical_expected_completion_date: s.mechanical_expected_completion_date || '',
        expected_completion_date: s.expected_completion_date || '',
        allotment_remarks: s.allotment_remarks || s.special_instructions || '',
      };
    });
    return map;
  });
  const [allocating, setAllocating] = useState(false);

  const statusMeta = SERVICE_REQUEST_STATUS_META[request.status];
  const canReview =
    isTechManager &&
    (request.status === 'pending_review' || request.status === 'clarification_required' || request.status === 'rejected');
  const canAllocate = isTechManager && (request.status === 'approved' || request.status === 'assigned');

  const approvalBlockingReasons: string[] = [];
  if (!reviewDate || !isValidCalendarIsoDate(reviewDate)) {
    approvalBlockingReasons.push('A valid Date of Review (YYYY-MM-DD) is required');
  }
  if (manpower === 'No') approvalBlockingReasons.push('Manpower unavailable (No)');
  if (equipment === 'Not OK') approvalBlockingReasons.push('Test equipment status is Not OK');
  if (reagents === 'No') approvalBlockingReasons.push('Reagents / CRM / Chemicals unavailable (No)');
  if (conformityConfirmed === 'Yes' && (!conformitySpec.trim() || !conformityRule.trim())) {
    approvalBlockingReasons.push('Conformity specification & decision rule are required');
  }
  if ((outsourcing === 'Yes' || methodDeviation === 'Yes') && reviewRemarks.trim().length < 5) {
    approvalBlockingReasons.push('Remarks (min 5 characters) required for outsourcing or method deviation');
  }
  const canSubmitApproval = approvalBlockingReasons.length === 0;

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
    for (const s of samples) {
      const st = allocations[s.id];
      if (!st?.sample_code_no?.trim() || !st?.sample_description?.trim() || !st?.given_by?.trim() || !st?.date_of_receipt) {
        showError({
          title: 'Sample Allotment Fields Required',
          message: `Please confirm Sample Code No., Description, Given By, and Date of Receipt for ${s.product_type}.`,
        });
        return;
      }
      if (!isValidCalendarIsoDate(st.date_of_receipt)) {
        showError({
          title: 'Invalid Date of Receipt',
          message: `Date of Receipt must be a valid YYYY-MM-DD calendar date for ${s.product_type}.`,
        });
        return;
      }
      const hasChem = Array.isArray(s.chemical_tests) && s.chemical_tests.length > 0;
      const hasMech = Array.isArray(s.mechanical_tests) && s.mechanical_tests.length > 0;
      if (hasChem && (st.chemical_tester_id || st.chemical_start_date || st.chemical_expected_completion_date)) {
        if (!st.chemical_start_date || !st.chemical_expected_completion_date) {
          showError({
            title: 'Chemical Testing Schedule Required',
            message: `Both Chemical Testing Start Date and Chemical Expected Completion Date are required for ${s.product_type}.`,
          });
          return;
        }
        if (!isValidCalendarIsoDate(st.chemical_start_date) || !isValidCalendarIsoDate(st.chemical_expected_completion_date)) {
          showError({
            title: 'Invalid Chemical Testing Date',
            message: `Chemical Testing dates must be valid YYYY-MM-DD calendar dates for ${s.product_type}.`,
          });
          return;
        }
        if (st.chemical_expected_completion_date < st.chemical_start_date) {
          showError({
            title: 'Invalid Chemical Testing Schedule',
            message: `Chemical Expected Completion Date cannot precede Chemical Start Date for ${s.product_type}.`,
          });
          return;
        }
      }
      if (hasMech && (st.mechanical_tester_id || st.mechanical_start_date || st.mechanical_expected_completion_date)) {
        if (!st.mechanical_start_date || !st.mechanical_expected_completion_date) {
          showError({
            title: 'Mechanical Testing Schedule Required',
            message: `Both Mechanical Testing Start Date and Mechanical Expected Completion Date are required for ${s.product_type}.`,
          });
          return;
        }
        if (!isValidCalendarIsoDate(st.mechanical_start_date) || !isValidCalendarIsoDate(st.mechanical_expected_completion_date)) {
          showError({
            title: 'Invalid Mechanical Testing Date',
            message: `Mechanical Testing dates must be valid YYYY-MM-DD calendar dates for ${s.product_type}.`,
          });
          return;
        }
        if (st.mechanical_expected_completion_date < st.mechanical_start_date) {
          showError({
            title: 'Invalid Mechanical Testing Schedule',
            message: `Mechanical Expected Completion Date cannot precede Mechanical Start Date for ${s.product_type}.`,
          });
          return;
        }
      }
    }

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
        showError({ title: 'Sample Allotment Failed', message: data.error || 'Unable to save sample allotment.' });
        return;
      }

      broadcastWorkflowSync('requests');
      const prog = data.progress;
      showSuccess({
        type: 'create',
        title: prog?.isFullyAllocated ? 'Sample Allotment Completed' : 'Partial Sample Allotment Saved',
        message: prog?.isFullyAllocated
          ? `All required Chemical & Mechanical work allotted for ${request.request_number}.`
          : `Saved ${prog?.completed || 0}/${prog?.totalRequired || 0} required allocations for ${request.request_number}.`,
      });
      onUpdated();
      onClose();
    } catch (err: any) {
      showError({ title: 'Network Error', message: err?.message || 'Failed to save sample allotment.' });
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

            {canReview && !canSubmitApproval && (
              <div className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-900 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Approval Blocked:</span> {approvalBlockingReasons.join(' • ')}
                </div>
              </div>
            )}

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
                  disabled={reviewSubmitting || !canSubmitApproval}
                  title={!canSubmitApproval ? `Approval blocked: ${approvalBlockingReasons.join('; ')}` : undefined}
                  onClick={() => handleReviewAction('approve')}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {reviewSubmitting ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  Approve Request
                </button>
              </div>
            )}
          </div>

          {/* Sample Allotment Section (Enabled ONLY after Feasibility Approval) */}
          {(request.status === 'approved' || request.status === 'assigned') && (() => {
            const liveProgress = computeAllocationProgress(
              samples.map((s) => ({
                chemical_tests: s.chemical_tests,
                mechanical_tests: s.mechanical_tests,
                chemical_tester_id: allocations[s.id]?.chemical_tester_id || null,
                mechanical_tester_id: allocations[s.id]?.mechanical_tester_id || null,
              }))
            );

            return (
              <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/30 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-900 flex items-center gap-1.5">
                      <Users className="w-4 h-4" /> Sample Allotment Register (ChittorTech QA Laboratories)
                    </h4>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      Progress: <strong>{liveProgress.completed}/{liveProgress.totalRequired}</strong> required testing allocations
                      {liveProgress.isPartiallyAllocated && (
                        <span className="text-amber-700 font-semibold ml-1.5">
                          ({liveProgress.remainingChemical} Chemical, {liveProgress.remainingMechanical} Mechanical remaining)
                        </span>
                      )}
                    </p>
                  </div>
                  {testers.length === 0 && (
                    <span className="text-xs text-rose-700 font-semibold flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" /> No active Testers found in User Management
                    </span>
                  )}
                </div>

                <div className="space-y-4">
                  {samples.map((s, idx) => {
                    const hasChem = Array.isArray(s.chemical_tests) && s.chemical_tests.length > 0;
                    const hasMech = Array.isArray(s.mechanical_tests) && s.mechanical_tests.length > 0;
                    const state = allocations[s.id] || {
                      sample_code_no: '',
                      sample_description: '',
                      given_by: '',
                      date_of_receipt: '',
                      chemical_tester_id: '',
                      chemical_start_date: '',
                      chemical_expected_completion_date: '',
                      mechanical_tester_id: '',
                      mechanical_start_date: '',
                      mechanical_expected_completion_date: '',
                      expected_completion_date: '',
                      allotment_remarks: '',
                    };

                    return (
                      <div key={s.id} className="p-4 rounded-xl bg-white border border-slate-200 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100">
                          <div className="text-xs font-bold text-slate-900">
                            Sample #{idx + 1}: {s.product_type} ({s.sample_quantity_kg ?? '—'} kg)
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Requested: {hasChem ? `${s.chemical_tests.length} Chemical` : 'No Chemical'} &bull;{' '}
                            {hasMech ? `${s.mechanical_tests.length} Mechanical` : 'No Mechanical'}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Sample Code No. <span className="text-rose-500">*</span>
                            </label>
                            <input
                              type="text"
                              disabled={!canAllocate}
                              value={state.sample_code_no}
                              onChange={(e) =>
                                setAllocations((prev) => ({
                                  ...prev,
                                  [s.id]: { ...state, sample_code_no: e.target.value },
                                }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono font-semibold disabled:bg-slate-100"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Description of Sample <span className="text-rose-500">*</span>
                            </label>
                            <input
                              type="text"
                              disabled={!canAllocate}
                              value={state.sample_description}
                              onChange={(e) =>
                                setAllocations((prev) => ({
                                  ...prev,
                                  [s.id]: { ...state, sample_description: e.target.value },
                                }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Given By <span className="text-rose-500">*</span>
                            </label>
                            <input
                              type="text"
                              disabled={!canAllocate}
                              value={state.given_by}
                              onChange={(e) =>
                                setAllocations((prev) => ({
                                  ...prev,
                                  [s.id]: { ...state, given_by: e.target.value },
                                }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              Date of Receipt <span className="text-rose-500">*</span>
                            </label>
                            <input
                              type="date"
                              disabled={!canAllocate}
                              value={state.date_of_receipt}
                              onChange={(e) =>
                                setAllocations((prev) => ({
                                  ...prev,
                                  [s.id]: { ...state, date_of_receipt: e.target.value },
                                }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                            />
                          </div>
                        </div>

                        {/* Independent Chemical & Mechanical Testing Schedules */}
                        <div className="space-y-3">
                          {hasChem && (
                            <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/40 grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div>
                                <label className="block text-[11px] font-semibold text-emerald-900 mb-1">
                                  Sample Allotted To (Chemical)
                                </label>
                                <select
                                  disabled={!canAllocate}
                                  value={state.chemical_tester_id}
                                  onChange={(e) =>
                                    setAllocations((prev) => ({
                                      ...prev,
                                      [s.id]: { ...state, chemical_tester_id: e.target.value },
                                    }))
                                  }
                                  className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                                >
                                  <option value="">Select Chemical Tester...</option>
                                  {testers.map((t) => (
                                    <option key={t.user_id} value={t.user_id}>
                                      {t.full_name} {t.qualified_tests ? `(${t.qualified_tests})` : `(${t.email})`}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-emerald-900 mb-1">
                                  Chemical Testing Start Date{' '}
                                  {state.chemical_tester_id && <span className="text-rose-500">*</span>}
                                </label>
                                <input
                                  type="date"
                                  disabled={!canAllocate}
                                  value={state.chemical_start_date}
                                  onChange={(e) =>
                                    setAllocations((prev) => ({
                                      ...prev,
                                      [s.id]: { ...state, chemical_start_date: e.target.value },
                                    }))
                                  }
                                  className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-emerald-900 mb-1">
                                  Chemical Expected Completion Date{' '}
                                  {state.chemical_tester_id && <span className="text-rose-500">*</span>}
                                </label>
                                <input
                                  type="date"
                                  disabled={!canAllocate}
                                  min={state.chemical_start_date || undefined}
                                  value={state.chemical_expected_completion_date}
                                  onChange={(e) =>
                                    setAllocations((prev) => ({
                                      ...prev,
                                      [s.id]: { ...state, chemical_expected_completion_date: e.target.value },
                                    }))
                                  }
                                  className="w-full rounded-lg border border-emerald-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                                />
                              </div>
                            </div>
                          )}

                          {hasMech && (
                            <div className="p-3 rounded-xl border border-blue-200 bg-blue-50/40 grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div>
                                <label className="block text-[11px] font-semibold text-blue-900 mb-1">
                                  Sample Allotted To (Mechanical)
                                </label>
                                <select
                                  disabled={!canAllocate}
                                  value={state.mechanical_tester_id}
                                  onChange={(e) =>
                                    setAllocations((prev) => ({
                                      ...prev,
                                      [s.id]: { ...state, mechanical_tester_id: e.target.value },
                                    }))
                                  }
                                  className="w-full rounded-lg border border-blue-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                                >
                                  <option value="">Select Mechanical Tester...</option>
                                  {testers.map((t) => (
                                    <option key={t.user_id} value={t.user_id}>
                                      {t.full_name} {t.qualified_tests ? `(${t.qualified_tests})` : `(${t.email})`}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-blue-900 mb-1">
                                  Mechanical Testing Start Date{' '}
                                  {state.mechanical_tester_id && <span className="text-rose-500">*</span>}
                                </label>
                                <input
                                  type="date"
                                  disabled={!canAllocate}
                                  value={state.mechanical_start_date}
                                  onChange={(e) =>
                                    setAllocations((prev) => ({
                                      ...prev,
                                      [s.id]: { ...state, mechanical_start_date: e.target.value },
                                    }))
                                  }
                                  className="w-full rounded-lg border border-blue-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                                />
                              </div>
                              <div>
                                <label className="block text-[11px] font-semibold text-blue-900 mb-1">
                                  Mechanical Expected Completion Date{' '}
                                  {state.mechanical_tester_id && <span className="text-rose-500">*</span>}
                                </label>
                                <input
                                  type="date"
                                  disabled={!canAllocate}
                                  min={state.mechanical_start_date || undefined}
                                  value={state.mechanical_expected_completion_date}
                                  onChange={(e) =>
                                    setAllocations((prev) => ({
                                      ...prev,
                                      [s.id]: { ...state, mechanical_expected_completion_date: e.target.value },
                                    }))
                                  }
                                  className="w-full rounded-lg border border-blue-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                                />
                              </div>
                            </div>
                          )}

                          <div>
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">Remarks</label>
                            <input
                              type="text"
                              disabled={!canAllocate}
                              value={state.allotment_remarks}
                              onChange={(e) =>
                                setAllocations((prev) => ({
                                  ...prev,
                                  [s.id]: { ...state, allotment_remarks: e.target.value },
                                }))
                              }
                              placeholder="Allocation remarks / instructions"
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                            />
                          </div>
                        </div>

                        {/* Future-stage tracking strip (recorded at later stages) */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                          <div>
                            Date of Testing: <strong className="text-slate-700">{s.date_of_testing ? formatDateDDMMYYYY(s.date_of_testing) : 'Pending'}</strong>
                          </div>
                          <div>
                            Testing Complete: <strong className="text-slate-700">{s.date_of_testing_complete ? formatDateDDMMYYYY(s.date_of_testing_complete) : 'Pending'}</strong>
                          </div>
                          <div>
                            Test Cert. No./Date: <strong className="text-slate-700">{s.test_certificate_no || 'Pending'}</strong>
                          </div>
                          <div>
                            Sample Disposal: <strong className="text-slate-700">{s.date_of_sample_disposal ? formatDateDDMMYYYY(s.date_of_sample_disposal) : 'Pending'}</strong>
                          </div>
                        </div>

                        {/* Previous Allocation History if reassigned */}
                        {Array.isArray(s.allocation_history) && s.allocation_history.length > 0 && (
                          <div className="pt-2 border-t border-slate-100 text-[11px] text-slate-600 space-y-1">
                            <div className="font-bold text-slate-700">Previous Allocation History:</div>
                            {s.allocation_history.map((ah, hIdx) => (
                              <div key={hIdx} className="bg-slate-50 px-2.5 py-1 rounded border border-slate-200">
                                Code: <span className="font-mono">{ah.sample_code_no || '—'}</span> &bull; Chem: <strong>{ah.chemical_tester_name || '—'}</strong> &bull; Mech: <strong>{ah.mechanical_tester_name || '—'}</strong> &bull; By {ah.allotted_by_name}
                              </div>
                            ))}
                          </div>
                        )}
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
                      <span>{request.status === 'assigned' ? 'Update Sample Allotment' : 'Confirm Sample Allotment'}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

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

