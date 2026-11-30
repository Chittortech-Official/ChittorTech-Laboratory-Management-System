'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  FilePlus,
  ClipboardCheck,
  ListChecks,
  Briefcase,
  RefreshCw,
  Eye,
  Clock,
  AlertCircle,
  FlaskConical,
  Hammer,
} from 'lucide-react';
import { BenchFormType, LabRole, LaboratoryServiceRequest, UserProfile } from '@/types';
import {
  CHEMICAL_TEST_OPTIONS,
  computeAllocationProgress,
  MECHANICAL_TEST_OPTIONS,
  SERVICE_REQUEST_STATUS_META,
} from '@/lib/laboratory/serviceRequestConstants';
import {
  countTesterPendingAssignments,
  getApplicableBenchForms,
  isCategoryStatusPending,
} from '@/lib/laboratory/benchDataEngine';
import { formatDateDDMMYYYY } from '@/lib/laboratory/exportService';
import { useWorkflowSync } from '@/lib/realtime/workflowSync';
import { TestRequestForm } from './TestRequestForm';
import { ActiveTesterOption, FeasibilityReviewModal } from './FeasibilityReviewModal';
import { BenchDataWorkspace } from './bench/BenchDataWorkspace';
import { UnsavedChangesModal, useGuardedNavigation } from './bench/UnsavedChangesModal';

interface LaboratoryRequestsViewProps {
  user: UserProfile | null;
  initialSubTab?: RequestsSubTab;
  onCountsUpdated?: (pendingCount: number) => void;
}

type RequestsSubTab = 'new_request' | 'review_queue' | 'all_requests' | 'my_assigned';

const MECH_MAP = Object.fromEntries(MECHANICAL_TEST_OPTIONS.map((t) => [t.key, t.label]));
const CHEM_MAP = Object.fromEntries(CHEMICAL_TEST_OPTIONS.map((t) => [t.key, t.label]));

export const LaboratoryRequestsView: React.FC<LaboratoryRequestsViewProps> = ({
  user,
  initialSubTab,
  onCountsUpdated,
}) => {
  const role: LabRole | string = user?.role || 'tester';
  const isTechManager = role === 'technical_manager';
  const isQaManager = role === 'qa_manager';
  const isTester = role === 'tester';

  const [subTab, setSubTab] = useState<RequestsSubTab>(
    initialSubTab && (initialSubTab !== 'new_request' || isTester)
      ? initialSubTab
      : isTechManager
      ? 'review_queue'
      : isTester
      ? 'my_assigned'
      : 'all_requests'
  );

  useEffect(() => {
    if (initialSubTab === 'new_request' && isTester) {
      setSubTab('new_request');
    }
  }, [initialSubTab, isTester]);
  const [requests, setRequests] = useState<LaboratoryServiceRequest[]>([]);
  const [testers, setTesters] = useState<ActiveTesterOption[]>([]);
  const [counts, setCounts] = useState({
    pending_review: 0,
    clarification_required: 0,
    approved: 0,
    assigned: 0,
    rejected: 0,
    my_assigned: 0,
  });
  const [loading, setLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedRequest, setSelectedRequest] = useState<LaboratoryServiceRequest | null>(null);
  const [activeBenchTarget, setActiveBenchTarget] = useState<{
    sampleId: string;
    formType: BenchFormType;
  } | null>(null);
  const { guardAndRun, unsavedModalProps } = useGuardedNavigation();

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/laboratory-requests', { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok || !data.success) {
          if (!silent) setError(data.error || 'Failed to load laboratory service requests.');
          return;
        }
        setTableMissing(Boolean(data.tableMissing));
        setRequests(data.requests || []);
        setTesters(data.testers || []);
        if (data.counts) {
          setCounts(data.counts);
          const attention = isTechManager
            ? (data.counts.pending_review || 0) + (data.counts.approved || 0)
            : isTester
            ? data.counts.my_assigned || 0
            : data.counts.pending_review || 0;
          onCountsUpdated?.(attention);
        }
      } catch (err: any) {
        if (!silent) setError(err?.message || 'Unable to load laboratory requests.');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [isTechManager, isTester, onCountsUpdated]
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  useWorkflowSync('requests', () => {
    loadData(true);
  });

  // Assigned samples for Tester's "My Assigned Work"
  const myAssignedSamples = requests.flatMap((req) =>
    (req.samples || [])
      .filter(
        (s) =>
          s.chemical_tester_id === user?.id ||
          s.mechanical_tester_id === user?.id ||
          s.assigned_tester_id === user?.id
      )
      .map((s) => ({ request: req, sample: s }))
  );

  const myAssignedPendingCount =
    isTester && user?.id
      ? countTesterPendingAssignments(
          myAssignedSamples.map((x) => x.sample),
          user.id
        )
      : 0;

  // Review queue for Technical Manager (Pending Review, Clarification Required, Approved awaiting allocation)
  const reviewQueue = requests.filter(
    (r) => r.status === 'pending_review' || r.status === 'clarification_required' || r.status === 'approved'
  );

  const subTabs: { id: RequestsSubTab; label: string; icon: React.ReactNode; badge?: number; visible: boolean }[] = [
    {
      id: 'new_request',
      label: 'New Test Request',
      icon: <FilePlus className="w-3.5 h-3.5" />,
      visible: isTester,
    },
    {
      id: 'review_queue',
      label: 'Review of Test Request',
      icon: <ClipboardCheck className="w-3.5 h-3.5" />,
      badge: reviewQueue.length,
      visible: isTechManager || isQaManager,
    },
    {
      id: 'all_requests',
      label: 'All Requests',
      icon: <ListChecks className="w-3.5 h-3.5" />,
      badge: requests.length,
      visible: true,
    },
    {
      id: 'my_assigned',
      label: 'My Assigned Work',
      icon: <Briefcase className="w-3.5 h-3.5" />,
      badge: myAssignedPendingCount,
      visible: isTester,
    },
  ];

  const renderRequestsTable = (rows: LaboratoryServiceRequest[], emptyMsg: string) => {
    if (loading) {
      return <div className="p-10 text-center text-xs text-slate-500">Loading laboratory service requests...</div>;
    }
    if (rows.length === 0) {
      return (
        <div className="p-10 text-center space-y-2">
          <Clock className="w-8 h-8 text-slate-300 mx-auto" />
          <p className="text-sm font-semibold text-slate-700">{emptyMsg}</p>
        </div>
      );
    }
    return (
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <th className="py-3 px-4">Request #</th>
              <th className="py-3 px-4">Date &amp; BIS Week</th>
              <th className="py-3 px-4">Customer / Dept</th>
              <th className="py-3 px-4">Products &amp; Samples</th>
              <th className="py-3 px-4">Status</th>
              <th className="py-3 px-4">Reviewer</th>
              <th className="py-3 px-4 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => {
              const meta = SERVICE_REQUEST_STATUS_META[r.status];
              const samples = r.samples || [];
              return (
                <tr key={r.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                    {r.request_number}
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <div className="font-semibold text-slate-800">{formatDateDDMMYYYY(r.request_date)}</div>
                    <div className="text-[11px] text-slate-500">Week {r.bis_week_number}</div>
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="font-bold text-slate-900">{r.customer_name}</div>
                    <div className="text-[11px] text-slate-500">
                      {r.department} &bull; {r.requester_type === 'external' ? 'External' : 'Internal'}
                    </div>
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="font-semibold text-slate-800">{samples.length} sample(s)</div>
                    <div className="text-[11px] text-slate-500">
                      {samples.map((s) => s.product_type).join(', ') || '—'}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    {(() => {
                      const prog = computeAllocationProgress(samples);
                      if (r.status === 'approved' && prog.isPartiallyAllocated) {
                        return (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border bg-indigo-50 text-indigo-800 border-indigo-300">
                            <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                            Partially Allotted ({prog.completed}/{prog.totalRequired})
                          </span>
                        );
                      }
                      return (
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${meta.badgeClass}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                          {meta.label}
                        </span>
                      );
                    })()}
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="font-medium text-slate-800">{r.reviewed_by_name || '—'}</div>
                    <div className="text-[11px] text-slate-500">
                      {r.review_date ? formatDateDDMMYYYY(r.review_date) : 'Pending'}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setSelectedRequest(r)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        isTechManager && (r.status === 'pending_review' || r.status === 'approved')
                          ? 'bg-blue-600 hover:bg-blue-700 text-white'
                          : 'border border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {isTechManager && r.status === 'pending_review'
                        ? 'Review Feasibility'
                        : isTechManager && r.status === 'approved'
                        ? 'Allocate Work'
                        : 'View Details'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in">
      {/* Sub-navigation & Refresh */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {subTabs
            .filter((t) => t.visible)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => guardAndRun(() => {
                  setActiveBenchTarget(null);
                  setSubTab(t.id);
                })}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                  subTab === t.id
                    ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
                {t.badge !== undefined && t.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                      subTab === t.id ? 'bg-white/20 text-white' : 'bg-blue-100 text-blue-800'
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            ))}
        </div>

        <div className="flex items-center gap-2 text-[11px] text-slate-500">
          <span>Pending Review: <strong>{counts.pending_review}</strong></span>
          <span>&bull;</span>
          <span>Approved: <strong>{counts.approved}</strong></span>
          <span>&bull;</span>
          <span>Assigned: <strong>{counts.assigned}</strong></span>
          <button
            type="button"
            onClick={() => guardAndRun(() => loadData(false))}
            className="ml-2 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-semibold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {tableMissing && (
        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <strong>Database Migration Required:</strong> Please run <code>supabase/laboratory_requests_migration.sql</code> in the Supabase SQL Editor to enable Laboratory Requests.
          </div>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>
      )}

      {/* 1. New Test Request */}
      {subTab === 'new_request' && isTester && (
        <TestRequestForm
          user={user}
          onCreated={() => {
            loadData(true);
            setSubTab('all_requests');
          }}
        />
      )}

      {/* 2. Review of Test Request */}
      {subTab === 'review_queue' && (isTechManager || isQaManager) && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70">
            <h3 className="text-sm font-bold text-slate-900">Review of Test Request &amp; Work Allocation Queue</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {isTechManager
                ? 'Perform feasibility review on pending requests and allocate approved samples to active Testers.'
                : 'Read-only monitoring of pending feasibility reviews and approved work allocations.'}
            </p>
          </div>
          {renderRequestsTable(reviewQueue, 'No requests currently awaiting feasibility review or allocation.')}
        </div>
      )}

      {/* 3. All Requests */}
      {subTab === 'all_requests' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70">
            <h3 className="text-sm font-bold text-slate-900">All Laboratory Service Requests</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Complete log of internal and external cement testing requests and feasibility decisions.
            </p>
          </div>
          {renderRequestsTable(requests, 'No laboratory service requests have been submitted yet.')}
        </div>
      )}

      {/* 4. My Assigned Work (Tester) */}
      {subTab === 'my_assigned' && isTester && activeBenchTarget && (
        <BenchDataWorkspace
          sampleId={activeBenchTarget.sampleId}
          initialFormType={activeBenchTarget.formType}
          user={user}
          onBack={() => {
            setActiveBenchTarget(null);
            loadData(true);
          }}
        />
      )}

      {subTab === 'my_assigned' && isTester && !activeBenchTarget && (
        <div className="space-y-4">
          {loading ? (
            <div className="bg-white rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-500">
              Loading assigned samples...
            </div>
          ) : myAssignedSamples.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200 p-10 text-center space-y-2">
              <Briefcase className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">No work currently assigned to you</p>
              <p className="text-xs text-slate-500">
                Approved requests allocated by the Technical Manager will appear here automatically.
              </p>
            </div>
          ) : (
            (() => {
              const uid = user?.id || '';
              const sectionDefs: {
                formType: BenchFormType;
                title: string;
                subtitle: string;
                icon: React.ReactNode;
              }[] = [
                {
                  formType: 'chemical_opc',
                  title: 'Chemical Analysis — OPC',
                  subtitle: 'OPC Grade 43 & OPC Grade 53 chemical bench assignments (IS 4032)',
                  icon: <FlaskConical className="w-4 h-4 text-blue-600" />,
                },
                {
                  formType: 'chemical_ppc',
                  title: 'Chemical Analysis — PPC',
                  subtitle: 'PPC & PPC perf. + chemical bench assignments (IS 4032 / IS 1489)',
                  icon: <FlaskConical className="w-4 h-4 text-indigo-600" />,
                },
                {
                  formType: 'mechanical',
                  title: 'Mechanical Testing',
                  subtitle: 'Physical & compressive strength assignments (IS 4031 Parts 2–6)',
                  icon: <Hammer className="w-4 h-4 text-emerald-600" />,
                },
              ];

              return sectionDefs.map((sec) => {
                const items = myAssignedSamples.filter(({ sample }) =>
                  getApplicableBenchForms(sample, uid).includes(sec.formType)
                );
                const getCatStatus = (sample: typeof items[number]['sample']) =>
                  sec.formType === 'mechanical'
                    ? sample.mechanical_testing_status || 'pending'
                    : sample.chemical_testing_status || 'pending';
                const pendingItems = items.filter(({ sample }) => isCategoryStatusPending(getCatStatus(sample)));
                const submittedItems = items.filter(({ sample }) => !isCategoryStatusPending(getCatStatus(sample)));
                const newCount = pendingItems.filter(({ sample }) => getCatStatus(sample) === 'pending').length;

                const renderRows = (rowItems: typeof items) =>
                  rowItems.map(({ request, sample }) => {
                    const isMechSec = sec.formType === 'mechanical';
                    const st = getCatStatus(sample);
                    const paramList = isMechSec
                      ? sample.mechanical_tests.map((k) => MECH_MAP[k] || k)
                      : sample.chemical_tests.map((k) => CHEM_MAP[k] || k);

                    const isNew = st === 'pending';
                    const isReturned = st === 'returned';
                    const isSubmittedOrDone =
                      st === 'submitted' || st === 'tech_approved' || st === 'completed';

                    const statusBadgeCls = isNew
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : isReturned
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : isSubmittedOrDone
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-blue-50 text-blue-800 border-blue-200';

                    const actionLabel = isSubmittedOrDone
                      ? 'View Results'
                      : isReturned
                      ? 'Correct & Resubmit'
                      : st === 'draft' || st === 'in_progress'
                      ? 'Continue Testing'
                      : 'Enter Test Results';

                    return (
                      <tr
                        key={`${sample.id}-${sec.formType}`}
                        className="hover:bg-slate-50/70"
                      >
                        <td className="py-3 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span>{request.request_number}</span>
                            {isNew && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-bold uppercase">
                                New
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono font-bold text-blue-800">
                            {sample.sample_code_no || sample.sample_lab_id || 'Pending Code'}
                          </div>
                          <div className="font-semibold text-slate-900">{sample.product_type}</div>
                          {sample.sample_description && (
                            <div className="text-[11px] text-slate-500">{sample.sample_description}</div>
                          )}
                        </td>
                        <td className="py-3 px-4 max-w-[300px] text-[11px] text-slate-700">
                          {paramList.join(', ') || 'None'}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-semibold text-slate-800">
                            {sample.allotted_by_name || sample.assigned_by_name || 'Technical Manager'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {sample.allotted_at
                              ? formatDateDDMMYYYY(sample.allotted_at)
                              : sample.assignment_date
                              ? formatDateDDMMYYYY(sample.assignment_date)
                              : '—'}
                          </div>
                          {sample.expected_completion_date && (
                            <div className="text-[11px] text-blue-700 font-mono">
                              Due: {formatDateDDMMYYYY(sample.expected_completion_date)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${statusBadgeCls}`}
                          >
                            {st === 'pending' ? 'Newly Assigned' : st.replace(/_/g, ' ')}
                          </span>
                          {(sample.allotment_remarks || sample.special_instructions) && (
                            <div className="text-[11px] text-slate-600 mt-1">
                              {sample.allotment_remarks || sample.special_instructions}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setActiveBenchTarget({ sampleId: sample.id, formType: sec.formType })
                            }
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                              isSubmittedOrDone
                                ? 'border border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                                : 'bg-blue-600 hover:bg-blue-700 text-white shadow-2xs'
                            }`}
                          >
                            <FlaskConical className="w-3.5 h-3.5" />
                            {actionLabel}
                          </button>
                        </td>
                      </tr>
                    );
                  });

                return (
                  <div
                    key={sec.formType}
                    className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden"
                  >
                    <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {sec.icon}
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-sm font-bold text-slate-900">{sec.title}</h3>
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-100 text-blue-800">
                              {pendingItems.length} Pending
                            </span>
                            {newCount > 0 && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-600 text-white">
                                {newCount} New
                              </span>
                            )}
                            {submittedItems.length > 0 && (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                {submittedItems.length} Submitted
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500">{sec.subtitle}</p>
                        </div>
                      </div>
                    </div>

                    {pendingItems.length === 0 ? (
                      <div className="px-4 py-4 text-xs text-slate-500">
                        {submittedItems.length > 0
                          ? `All ${sec.title} assignments have been submitted.`
                          : `No ${sec.title} samples currently pending.`}
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                              <th className="py-2.5 px-4">Request #</th>
                              <th className="py-2.5 px-4">Sample Code &amp; Product</th>
                              <th className="py-2.5 px-4">Requested Parameters</th>
                              <th className="py-2.5 px-4">Assigned By &amp; Date</th>
                              <th className="py-2.5 px-4">Progress Status</th>
                              <th className="py-2.5 px-4 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {renderRows(pendingItems)}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {submittedItems.length > 0 && (
                      <div className="border-t border-slate-200 bg-slate-50/40">
                        <div className="px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-emerald-800 bg-emerald-50/50 border-b border-slate-200">
                          Submitted Results ({submittedItems.length})
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <tbody className="divide-y divide-slate-100">
                              {renderRows(submittedItems)}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                );
              });
            })()
          )}
        </div>
      )}

      {selectedRequest && (
        <FeasibilityReviewModal
          request={selectedRequest}
          userRole={role}
          userName={user?.fullName || 'QA User'}
          testers={testers}
          onClose={() => setSelectedRequest(null)}
          onUpdated={() => loadData(true)}
        />
      )}

      <UnsavedChangesModal {...unsavedModalProps} />
    </div>
  );
};

