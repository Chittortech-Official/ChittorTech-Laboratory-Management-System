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
} from 'lucide-react';
import { LabRole, LaboratoryServiceRequest, UserProfile } from '@/types';
import {
  CHEMICAL_TEST_OPTIONS,
  computeAllocationProgress,
  MECHANICAL_TEST_OPTIONS,
  SERVICE_REQUEST_STATUS_META,
} from '@/lib/laboratory/serviceRequestConstants';
import { formatDateDDMMYYYY } from '@/lib/laboratory/exportService';
import { useWorkflowSync } from '@/lib/realtime/workflowSync';
import { TestRequestForm } from './TestRequestForm';
import { ActiveTesterOption, FeasibilityReviewModal } from './FeasibilityReviewModal';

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
      badge: myAssignedSamples.length,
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
                onClick={() => setSubTab(t.id)}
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
            onClick={() => loadData(false)}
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
      {subTab === 'my_assigned' && isTester && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70">
            <h3 className="text-sm font-bold text-slate-900">My Assigned Work</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Samples allocated to you by the Technical Manager after feasibility approval.
            </p>
          </div>
          {loading ? (
            <div className="p-10 text-center text-xs text-slate-500">Loading assigned samples...</div>
          ) : myAssignedSamples.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <Briefcase className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">No work currently assigned to you</p>
              <p className="text-xs text-slate-500">Approved requests allocated by the Technical Manager will appear here automatically.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-4">Request #</th>
                    <th className="py-3 px-4">Sample Code &amp; Product</th>
                    <th className="py-3 px-4">Assigned Category</th>
                    <th className="py-3 px-4">Requested Testing Parameters</th>
                    <th className="py-3 px-4">Assigned By &amp; Date</th>
                    <th className="py-3 px-4">Status &amp; Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {myAssignedSamples.map(({ request, sample }) => {
                    const isChemAssigned = sample.chemical_tester_id === user?.id;
                    const isMechAssigned = sample.mechanical_tester_id === user?.id;
                    const legacyBoth = !isChemAssigned && !isMechAssigned && sample.assigned_tester_id === user?.id;
                    const showChem = isChemAssigned || (legacyBoth && sample.chemical_tests.length > 0);
                    const showMech = isMechAssigned || (legacyBoth && sample.mechanical_tests.length > 0);

                    const categoryLabel =
                      showChem && showMech
                        ? 'Chemical & Mechanical'
                        : showChem
                        ? 'Chemical Testing'
                        : 'Mechanical Testing';

                    return (
                      <tr key={sample.id} className="hover:bg-slate-50/70">
                        <td className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                          {request.request_number}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-mono font-bold text-blue-800">
                            {sample.sample_code_no || sample.sample_lab_id || 'Pending Code'}
                          </div>
                          <div className="font-semibold text-slate-900">{sample.product_type}</div>
                          {sample.sample_description && (
                            <div className="text-[11px] text-slate-500">{sample.sample_description}</div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-800 border border-blue-200">
                            {categoryLabel}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 max-w-[300px]">
                          {showMech && (
                            <div className="text-[11px] text-slate-700">
                              <strong>Mech:</strong>{' '}
                              {sample.mechanical_tests.map((k) => MECH_MAP[k] || k).join(', ') || 'None'}
                            </div>
                          )}
                          {showChem && (
                            <div className="text-[11px] text-slate-700 mt-0.5">
                              <strong>Chem:</strong>{' '}
                              {sample.chemical_tests.map((k) => CHEM_MAP[k] || k).join(', ') || 'None'}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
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
                        <td className="py-3.5 px-4">
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                            Assigned
                          </span>
                          <div className="text-[11px] text-slate-600 mt-1">
                            {sample.allotment_remarks || sample.special_instructions || '—'}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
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
    </div>
  );
};

