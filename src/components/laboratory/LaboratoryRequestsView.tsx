'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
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
  RotateCcw,
} from 'lucide-react';
import { BenchFormType, LabRole, LaboratoryRecord, LaboratoryServiceRequest, SampleCategoryRecordSummary, UserProfile } from '@/types';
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
import { getWorkflowStatusMeta } from '@/lib/laboratory/approvalWorkflow';
import { useWorkflowSync } from '@/lib/realtime/workflowSync';
import { TestRequestForm } from './TestRequestForm';
import { ActiveTesterOption, FeasibilityReviewModal } from './FeasibilityReviewModal';
import { BenchDataWorkspace } from './bench/BenchDataWorkspace';
import { UnsavedChangesModal, useGuardedNavigation } from './bench/UnsavedChangesModal';
import { ApprovalTimelineModal } from './ApprovalTimelineModal';
import { PaginationControls } from '@/components/ui/PaginationControls';

interface LaboratoryRequestsViewProps {
  user: UserProfile | null;
  initialSubTab?: RequestsSubTab;
  onCountsUpdated?: (pendingCount: number) => void;
}

type RequestsSubTab = 'new_request' | 'review_queue' | 'returned_tests' | 'all_requests' | 'my_assigned';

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
  const [myAssignedRequests, setMyAssignedRequests] = useState<LaboratoryServiceRequest[]>([]);
  const [testers, setTesters] = useState<ActiveTesterOption[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 25, total: 0, totalPages: 1, hasMore: false });
  const [counts, setCounts] = useState({
    pending_review: 0,
    clarification_required: 0,
    approved: 0,
    assigned: 0,
    completed: 0,
    rejected: 0,
    my_assigned: 0,
    returned_tests: 0,
  });
  const [loading, setLoading] = useState(true);
  const [tableMissing, setTableMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedRequest, setSelectedRequest] = useState<LaboratoryServiceRequest | null>(null);
  const activeSelectedRequest = useMemo(() => {
    if (!selectedRequest) return null;
    return (
      requests.find((r) => r.id === selectedRequest.id) ??
      myAssignedRequests.find((r) => r.id === selectedRequest.id) ??
      selectedRequest
    );
  }, [requests, myAssignedRequests, selectedRequest]);
  const [timelineRecord, setTimelineRecord] = useState<LaboratoryRecord | null>(null);
  const [loadingTimelineId, setLoadingTimelineId] = useState<string | null>(null);
  const [taskPickerRequest, setTaskPickerRequest] = useState<LaboratoryServiceRequest | null>(null);
  const [activeBenchTarget, setActiveBenchTarget] = useState<{
    sampleId: string;
    formType: BenchFormType;
  } | null>(null);
  const { guardAndRun, unsavedModalProps } = useGuardedNavigation();

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const loadData = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError(null);
      try {
        const qs = new URLSearchParams({
          page: String(page),
          pageSize: String(pageSize),
        });
        if (subTab === 'returned_tests' && (isTechManager || isQaManager)) {
          qs.set('status', 'returned_tests');
        }
        if (debouncedSearch) qs.set('search', debouncedSearch);
        const res = await fetch(`/api/laboratory-requests?${qs.toString()}`, { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok || !data.success) {
          if (!silent) setError(data.error || 'Failed to load laboratory service requests.');
          return;
        }
        setTableMissing(Boolean(data.tableMissing));
        setRequests(data.requests || []);
        setMyAssignedRequests(data.myAssignedRequests || data.requests || []);
        if (data.pagination) {
          setPagination(data.pagination);
        }
        setTesters(data.testers || []);
        if (data.counts) {
          setCounts(data.counts);
          const attention = isTechManager
            ? (data.counts.pending_review || 0) +
              (data.counts.approved || 0) +
              (data.counts.returned_tests || 0)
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
    [isTechManager, isQaManager, isTester, onCountsUpdated, page, pageSize, debouncedSearch, subTab]
  );

  const handleOpenReturnHistory = async (recordId: string) => {
    setLoadingTimelineId(recordId);
    try {
      const res = await fetch(`/api/approvals?recordId=${encodeURIComponent(recordId)}`, { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.success && data.record) {
        setTimelineRecord(data.record);
      } else {
        setError(data.error || 'Unable to load return history for this record.');
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load return history.');
    } finally {
      setLoadingTimelineId(null);
    }
  };

  useEffect(() => {
    loadData();
  }, [loadData]);

  useWorkflowSync('requests', () => {
    loadData(true);
  });

  // Assigned samples for Tester's "My Assigned Work" (DB-filtered independently of All Requests page)
  const myAssignedSamples = myAssignedRequests.flatMap((req) =>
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
      id: 'returned_tests',
      label: 'Returned Tests',
      icon: <RotateCcw className="w-3.5 h-3.5" />,
      badge: counts.returned_tests || 0,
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
    const formatCatStatus = (st?: string | null) => {
      const s = String(st || 'pending').toLowerCase();
      if (s === 'not_required') return 'Pending';
      if (s === 'tech_approved') return 'Tech Approved';
      return s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    };

    const getTesterTasksForRequest = (req: LaboratoryServiceRequest) => {
      if (!isTester || !user?.id) return [];
      const tasks: {
        sample: NonNullable<LaboratoryServiceRequest['samples']>[number];
        formType: BenchFormType;
        categoryLabel: string;
        status: string;
        isPending: boolean;
      }[] = [];
      for (const s of req.samples || []) {
        const forms = getApplicableBenchForms(s, user.id);
        for (const ft of forms) {
          const st =
            ft === 'mechanical' ? s.mechanical_testing_status || 'pending' : s.chemical_testing_status || 'pending';
          tasks.push({
            sample: s,
            formType: ft,
            categoryLabel:
              ft === 'mechanical'
                ? 'Mechanical Testing'
                : ft === 'chemical_ppc'
                ? 'Chemical Analysis (PPC)'
                : 'Chemical Analysis (OPC)',
            status: st,
            isPending: isCategoryStatusPending(st),
          });
        }
      }
      return tasks;
    };

    const handleOpenTesterResult = (req: LaboratoryServiceRequest) => {
      const tasks = getTesterTasksForRequest(req);
      if (tasks.length === 0) return;
      if (tasks.length === 1) {
        setActiveBenchTarget({ sampleId: tasks[0].sample.id, formType: tasks[0].formType });
        setSubTab('my_assigned');
        return;
      }
      setTaskPickerRequest(req);
    };

    return (
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
              <th className="py-3 px-4">Request # &amp; Requested By</th>
              <th className="py-3 px-4">Date &amp; BIS Week</th>
              <th className="py-3 px-4">Customer / Dept</th>
              <th className="py-3 px-4">Products &amp; Samples</th>
              <th className="py-3 px-4">Assigned To &amp; Testing</th>
              <th className="py-3 px-4">Request Status</th>
              <th className="py-3 px-4">Reviewed By</th>
              <th className="py-3 px-4 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => {
              const meta = SERVICE_REQUEST_STATUS_META[r.status];
              const samples = r.samples || [];
              const myTasks = getTesterTasksForRequest(r);
              const hasPendingTask = myTasks.some((t) => t.isPending);
              const hasReturnedTask = myTasks.some((t) => t.status === 'returned');
              return (
                <tr key={r.id} className="hover:bg-slate-50/70 transition-colors">
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <div className="font-mono font-bold text-slate-900">{r.request_number}</div>
                    <div className="text-[11px] text-slate-500">
                      Requested by: <strong className="text-slate-700">{r.created_by_name}</strong>
                    </div>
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
                  <td className="py-3.5 px-4 min-w-[210px]">
                    {samples.length === 0 ? (
                      <span className="text-slate-400">—</span>
                    ) : (
                      <div className="space-y-1">
                        {samples.map((s) => {
                          const hasChem = (s.chemical_tests?.length || 0) > 0;
                          const hasMech = (s.mechanical_tests?.length || 0) > 0;
                          const chemName = s.chemical_tester_name || (!s.mechanical_tester_name ? s.assigned_tester_name : null);
                          const mechName = s.mechanical_tester_name || (!s.chemical_tester_name ? s.assigned_tester_name : null);
                          return (
                            <div key={s.id} className="text-[11px] leading-snug">
                              {hasChem && (
                                <div>
                                  <span className="font-semibold text-blue-700">Chem:</span>{' '}
                                  <span className="text-slate-800 font-medium">{chemName || 'Unassigned'}</span>
                                  {chemName && (
                                    <span className={s.chemical_testing_status === 'returned' ? 'text-rose-700 font-semibold' : 'text-slate-500'}>
                                      {' '}({formatCatStatus(s.chemical_testing_status)})
                                    </span>
                                  )}
                                  {(isTechManager || isQaManager) &&
                                    (s.chemical_testing_status === 'returned' || s.chemical_record_summary?.last_returned_by_role === 'qa_manager') &&
                                    s.chemical_record_summary && (
                                      <div className="mt-1 pl-2 border-l-2 border-rose-300 space-y-0.5">
                                        {s.chemical_record_summary.return_remarks && (
                                          <div className="text-[10px] text-rose-800 line-clamp-2">
                                            &ldquo;{s.chemical_record_summary.return_remarks}&rdquo;
                                          </div>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => handleOpenReturnHistory(s.chemical_record_summary!.record_id)}
                                          className="text-[10px] font-semibold text-blue-700 hover:underline"
                                        >
                                          {loadingTimelineId === s.chemical_record_summary.record_id ? 'Loading...' : 'View Return History'}
                                        </button>
                                      </div>
                                    )}
                                </div>
                              )}
                              {hasMech && (
                                <div>
                                  <span className="font-semibold text-emerald-700">Mech:</span>{' '}
                                  <span className="text-slate-800 font-medium">{mechName || 'Unassigned'}</span>
                                  {mechName && (
                                    <span className={s.mechanical_testing_status === 'returned' ? 'text-rose-700 font-semibold' : 'text-slate-500'}>
                                      {' '}({formatCatStatus(s.mechanical_testing_status)})
                                    </span>
                                  )}
                                  {(isTechManager || isQaManager) &&
                                    (s.mechanical_testing_status === 'returned' || s.mechanical_record_summary?.last_returned_by_role === 'qa_manager') &&
                                    s.mechanical_record_summary && (
                                      <div className="mt-1 pl-2 border-l-2 border-rose-300 space-y-0.5">
                                        {s.mechanical_record_summary.return_remarks && (
                                          <div className="text-[10px] text-rose-800 line-clamp-2">
                                            &ldquo;{s.mechanical_record_summary.return_remarks}&rdquo;
                                          </div>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => handleOpenReturnHistory(s.mechanical_record_summary!.record_id)}
                                          className="text-[10px] font-semibold text-blue-700 hover:underline"
                                        >
                                          {loadingTimelineId === s.mechanical_record_summary.record_id ? 'Loading...' : 'View Return History'}
                                        </button>
                                      </div>
                                    )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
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
                    <div className="inline-flex items-center gap-1.5">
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
                      {isTester && myTasks.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleOpenTesterResult(r)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                            hasPendingTask
                              ? hasReturnedTask
                                ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-2xs'
                                : 'bg-blue-600 hover:bg-blue-700 text-white shadow-2xs'
                              : 'border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          <FlaskConical className="w-3.5 h-3.5" />
                          {hasPendingTask
                            ? hasReturnedTask
                              ? 'Correct & Submit Result'
                              : 'Submit Result'
                            : 'View Results'}
                        </button>
                      )}
                    </div>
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

        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
          <span>Pending Review: <strong>{counts.pending_review}</strong></span>
          <span>&bull;</span>
          <span>Approved: <strong>{counts.approved}</strong></span>
          <span>&bull;</span>
          <span>All Assigned (Plant): <strong>{counts.assigned}</strong></span>
          <span>&bull;</span>
          <span className="text-emerald-700 font-semibold">Completed: <strong>{counts.completed}</strong></span>
          {isTester && (
            <>
              <span>&bull;</span>
              <span className="text-blue-700 font-semibold">
                Assigned to Me: <strong>{myAssignedPendingCount}</strong>
              </span>
            </>
          )}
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

      {/* 2b. Returned Tests Monitoring Queue (Technical Manager & QA Manager) */}
      {subTab === 'returned_tests' && (isTechManager || isQaManager) && (() => {
        const returnedRows: {
          request: LaboratoryServiceRequest;
          sample: NonNullable<LaboratoryServiceRequest['samples']>[number];
          category: 'Chemical' | 'Mechanical';
          testerName: string;
          summary: SampleCategoryRecordSummary | null;
        }[] = [];

        for (const req of requests) {
          for (const s of req.samples || []) {
            if (
              s.chemical_testing_status === 'returned' ||
              s.chemical_record_summary?.workflow_status === 'returned_for_correction' ||
              s.chemical_record_summary?.last_returned_by_role === 'qa_manager'
            ) {
              returnedRows.push({
                request: req,
                sample: s,
                category: 'Chemical',
                testerName: s.chemical_tester_name || s.assigned_tester_name || 'Unassigned',
                summary: s.chemical_record_summary || null,
              });
            }
            if (
              s.mechanical_testing_status === 'returned' ||
              s.mechanical_record_summary?.workflow_status === 'returned_for_correction' ||
              s.mechanical_record_summary?.last_returned_by_role === 'qa_manager'
            ) {
              returnedRows.push({
                request: req,
                sample: s,
                category: 'Mechanical',
                testerName: s.mechanical_tester_name || s.assigned_tester_name || 'Unassigned',
                summary: s.mechanical_record_summary || null,
              });
            }
          }
        }

        return (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-rose-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Returned Testing Records (QA &amp; Technical Monitoring)</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Read-only visibility of testing categories returned for correction, QA Manager comments, assigned Tester, and resubmission status.
                </p>
              </div>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search request #, customer, dept..."
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 w-full sm:w-64 focus:outline-none focus:border-blue-500"
              />
            </div>

            {loading ? (
              <div className="p-10 text-center text-xs text-slate-500">Loading returned testing records...</div>
            ) : returnedRows.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <RotateCcw className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-700">No returned testing records found.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                      <th className="py-3 px-4">Request / Sample ID</th>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4">Assigned Tester</th>
                      <th className="py-3 px-4">Returned By &amp; Date</th>
                      <th className="py-3 px-4 min-w-[240px]">QA Manager Return Remarks</th>
                      <th className="py-3 px-4">Correction Status</th>
                      <th className="py-3 px-4 text-right">History</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {returnedRows.map(({ request: req, sample: s, category, testerName, summary }) => {
                      const wfMeta = summary?.workflow_status
                        ? getWorkflowStatusMeta({ workflow_status: summary.workflow_status })
                        : null;
                      const returnedAtFormatted = summary?.last_returned_at
                        ? new Date(summary.last_returned_at).toLocaleString('en-IN', {
                            timeZone: 'Asia/Kolkata',
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                            hour12: true,
                          })
                        : '—';
                      return (
                        <tr key={`${s.id}-${category}`} className="hover:bg-slate-50/70 align-top">
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="font-mono font-bold text-slate-900">{req.request_number}</div>
                            <div className="font-mono text-[11px] font-semibold text-blue-700">
                              {s.sample_code_no || s.sample_lab_id || 'Pending Code'}
                            </div>
                            <div className="text-[11px] text-slate-500">{s.product_type}</div>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                                category === 'Chemical'
                                  ? 'bg-blue-50 text-blue-800 border-blue-200'
                                  : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              }`}
                            >
                              {category} Testing
                            </span>
                          </td>
                          <td className="py-3 px-4 font-semibold text-slate-800 whitespace-nowrap">{testerName}</td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="font-semibold text-slate-800">
                              {summary?.last_returned_by_name || 'QA Manager'}
                            </div>
                            <div className="text-[11px] text-slate-500">{returnedAtFormatted}</div>
                          </td>
                          <td className="py-3 px-4 max-w-md">
                            <p className="text-xs text-slate-800 whitespace-pre-wrap break-words">
                              {summary?.return_remarks || 'No return remarks recorded.'}
                            </p>
                          </td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            {wfMeta ? (
                              <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${wfMeta.badgeClass}`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${wfMeta.dotClass}`} />
                                {wfMeta.label}
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border bg-rose-50 text-rose-800 border-rose-200">
                                Returned for Correction
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            {summary?.record_id ? (
                              <button
                                type="button"
                                onClick={() => handleOpenReturnHistory(summary.record_id)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                {loadingTimelineId === summary.record_id ? 'Loading...' : 'View Return History'}
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-400">Unavailable</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })()}

      {/* 3. All Requests */}
      {subTab === 'all_requests' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">All Laboratory Service Requests</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Complete log of internal and external cement testing requests and feasibility decisions.
              </p>
            </div>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search request #, customer, dept..."
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 w-full sm:w-64 focus:outline-none focus:border-blue-500"
            />
          </div>
          {renderRequestsTable(requests, 'No laboratory service requests have been submitted yet.')}
          {!loading && (
            <PaginationControls
              page={pagination.page || page}
              pageSize={pagination.pageSize || pageSize}
              total={pagination.total}
              totalPages={pagination.totalPages}
              loading={loading}
              onPageChange={(nextP) => setPage(nextP)}
              onPageSizeChange={(nextS) => {
                setPageSize(nextS);
                setPage(1);
              }}
            />
          )}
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
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {counts.assigned > 0
                  ? `There ${counts.assigned === 1 ? 'is' : 'are'} ${counts.assigned} plant-wide assigned request${counts.assigned === 1 ? '' : 's'} in All Requests, currently allotted to other Testers. Only samples specifically assigned to you appear here.`
                  : 'Approved requests allocated to you by the Technical Manager will appear here automatically.'}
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

                    const isNew = st === 'pending' || st === 'not_required';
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
                          {!isMechSec ? (
                            <>
                              {sample.chemical_start_date && (
                                <div className="text-[11px] text-emerald-700 font-mono">
                                  Chem Start: {formatDateDDMMYYYY(sample.chemical_start_date)}
                                </div>
                              )}
                              {sample.chemical_expected_completion_date ? (
                                <div className="text-[11px] text-emerald-800 font-mono font-semibold">
                                  Chem Due: {formatDateDDMMYYYY(sample.chemical_expected_completion_date)}
                                </div>
                              ) : (
                                !sample.chemical_start_date &&
                                sample.expected_completion_date && (
                                  <div className="text-[11px] text-slate-500 font-mono">
                                    Legacy Shared Due: {formatDateDDMMYYYY(sample.expected_completion_date)}
                                  </div>
                                )
                              )}
                            </>
                          ) : (
                            <>
                              {sample.mechanical_start_date && (
                                <div className="text-[11px] text-blue-700 font-mono">
                                  Mech Start: {formatDateDDMMYYYY(sample.mechanical_start_date)}
                                </div>
                              )}
                              {sample.mechanical_expected_completion_date ? (
                                <div className="text-[11px] text-blue-800 font-mono font-semibold">
                                  Mech Due: {formatDateDDMMYYYY(sample.mechanical_expected_completion_date)}
                                </div>
                              ) : (
                                !sample.mechanical_start_date &&
                                sample.expected_completion_date && (
                                  <div className="text-[11px] text-slate-500 font-mono">
                                    Legacy Shared Due: {formatDateDDMMYYYY(sample.expected_completion_date)}
                                  </div>
                                )
                              )}
                            </>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${statusBadgeCls}`}
                          >
                            {st === 'pending' || st === 'not_required' ? 'Newly Assigned' : st.replace(/_/g, ' ')}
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

      {taskPickerRequest && isTester && user?.id && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Select Sample &amp; Testing Category ({taskPickerRequest.request_number})
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Multiple assigned testing tasks found. Choose the specific task to open.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTaskPickerRequest(null)}
                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                Close
              </button>
            </div>
            <div className="p-4 space-y-2.5 max-h-[65vh] overflow-y-auto">
              {(taskPickerRequest.samples || []).flatMap((s) =>
                getApplicableBenchForms(s, user.id).map((ft) => {
                  const st =
                    ft === 'mechanical'
                      ? s.mechanical_testing_status || 'pending'
                      : s.chemical_testing_status || 'pending';
                  const isPending = isCategoryStatusPending(st);
                  return (
                    <div
                      key={`${s.id}-${ft}`}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/60"
                    >
                      <div className="text-xs space-y-0.5">
                        <div className="font-mono font-bold text-blue-800">
                          {s.sample_code_no || s.sample_lab_id || s.id.slice(0, 8)} &bull; {s.product_type}
                        </div>
                        <div className="font-semibold text-slate-800">
                          {ft === 'mechanical'
                            ? 'Mechanical Testing'
                            : ft === 'chemical_ppc'
                            ? 'Chemical Analysis (PPC)'
                            : 'Chemical Analysis (OPC)'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Status: {st === 'pending' || st === 'not_required' ? 'Newly Assigned' : st.replace(/_/g, ' ')}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setTaskPickerRequest(null);
                          setActiveBenchTarget({ sampleId: s.id, formType: ft });
                          setSubTab('my_assigned');
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold shrink-0 ${
                          isPending
                            ? 'bg-blue-600 hover:bg-blue-700 text-white'
                            : 'border border-slate-200 bg-white hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        {isPending ? 'Open Result Form' : 'View Results'}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {activeSelectedRequest && (
        <FeasibilityReviewModal
          request={activeSelectedRequest}
          userRole={role}
          userName={user?.fullName || 'QA User'}
          testers={testers}
          onClose={() => setSelectedRequest(null)}
          onUpdated={() => loadData(true)}
        />
      )}

      {timelineRecord && user && (
        <ApprovalTimelineModal
          record={timelineRecord}
          userRole={role}
          userId={user.id}
          onClose={() => setTimelineRecord(null)}
          onTransitionComplete={() => loadData(true)}
        />
      )}

      <UnsavedChangesModal {...unsavedModalProps} />
    </div>
  );
};

