'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  RefreshCw,
  Eye,
  Lock,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Trash2,
} from 'lucide-react';
import { ApprovalCounts, LabRole, LaboratoryRecord, LaboratoryRecordWithHistory } from '@/types';
import { getWorkflowStatusMeta, normalizeWorkflowStatus } from '@/lib/laboratory/approvalWorkflow';
import { formatDateDDMMYYYY } from '@/lib/laboratory/exportService';
import { ApprovalTimelineModal } from './ApprovalTimelineModal';
import { PermanentDeleteRecordModal } from './PermanentDeleteRecordModal';
import { broadcastWorkflowSync, useWorkflowSync } from '@/lib/realtime/workflowSync';
import { PaginationControls } from '@/components/ui/PaginationControls';

interface LaboratoryApprovalsViewProps {
  userId: string;
  userRole: LabRole | string;
  onCountsUpdated?: (counts: ApprovalCounts) => void;
}

type ManagerFilter =
  | 'pending_technical_review'
  | 'pending_qa_approval'
  | 'historical_tech_reviewed'
  | 'returned_for_correction'
  | 'historical_returns'
  | 'finalized'
  | 'all';

function formatIST(iso?: string | null): string {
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

export const LaboratoryApprovalsView: React.FC<LaboratoryApprovalsViewProps> = ({
  userId,
  userRole,
  onCountsUpdated,
}) => {
  const isTechManager = userRole === 'technical_manager';
  const isQaManager = userRole === 'qa_manager';

  const [records, setRecords] = useState<LaboratoryRecordWithHistory[]>([]);
  const [permanentDeleteRecord, setPermanentDeleteRecord] = useState<LaboratoryRecord | null>(null);
  const [counts, setCounts] = useState<ApprovalCounts>({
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
  });
  const [filter, setFilter] = useState<ManagerFilter>(
    isQaManager ? 'pending_qa_approval' : 'pending_technical_review'
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 25, total: 0, totalPages: 1, hasMore: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<LaboratoryRecord | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchQuery.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const loadApprovals = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        status: filter,
        page: String(page),
        pageSize: String(pageSize),
      });
      if (debouncedSearch) qs.set('search', debouncedSearch);
      const res = await fetch(`/api/approvals?${qs.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        if (!silent) setError(data.error || 'Failed to load laboratory approvals.');
        return;
      }
      setRecords(data.records || []);
      if (data.pagination) {
        setPagination(data.pagination);
      }
      if (data.counts) {
        setCounts(data.counts);
        onCountsUpdated?.(data.counts);
      }
    } catch (err: any) {
      if (!silent) setError(err?.message || 'Unable to connect to laboratory approvals service.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [onCountsUpdated, filter, page, pageSize, debouncedSearch]);

  useEffect(() => {
    loadApprovals();
  }, [loadApprovals]);

  useWorkflowSync('approvals', () => {
    loadApprovals(true);
  });

  const filtered = records;
  const totalAllSubmissions =
    (counts.pending_technical_review || 0) +
    (counts.pending_qa_approval || 0) +
    (counts.returned_for_correction || 0) +
    (counts.finalized || 0);

  const tabs: { id: ManagerFilter; label: string; count: number }[] = isTechManager
    ? [
        { id: 'pending_technical_review', label: 'Pending Technical Review', count: counts.pending_technical_review },
        { id: 'historical_tech_reviewed', label: 'Reviewed & Forwarded (All)', count: counts.historical_tech_reviewed || 0 },
        { id: 'returned_for_correction', label: 'Currently Returned', count: counts.returned_for_correction },
        { id: 'historical_returns', label: 'Historical Returns', count: counts.historical_returns || 0 },
        { id: 'finalized', label: 'Finalized & Locked', count: counts.finalized },
        { id: 'all', label: 'All Submissions', count: totalAllSubmissions },
      ]
    : [
        { id: 'pending_qa_approval', label: 'Pending QA Approval', count: counts.pending_qa_approval },
        { id: 'pending_technical_review', label: 'Pending Tech Review (Read-Only)', count: counts.pending_technical_review },
        { id: 'returned_for_correction', label: 'Currently Returned', count: counts.returned_for_correction },
        { id: 'historical_returns', label: 'Historical Returns', count: counts.historical_returns || 0 },
        { id: 'finalized', label: 'Finalized & Locked', count: counts.finalized },
        { id: 'all', label: 'All Submissions', count: totalAllSubmissions },
      ];

  return (
    <div className="space-y-6 animate-in fade-in">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Laboratory Approvals &mdash; {isTechManager ? 'Level 2 Technical Review' : 'Level 3 QA Final Approval'}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {isTechManager
                ? 'Inspect Tester submissions, verify calculations, and approve to forward to QA Manager or return for correction.'
                : 'Review technically approved laboratory records, grant final QA approval & lock, or return for correction.'}
            </p>
          </div>
        </div>
        <button
          onClick={() => loadApprovals(false)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Queue
        </button>
      </div>

      {/* Queue Summary Cards (Current + Historical) */}
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-amber-200 shadow-2xs">
          <div className="text-[11px] font-bold uppercase text-amber-700">Pending Tech</div>
          <div className="text-2xl font-bold text-amber-800 mt-1">{counts.pending_technical_review}</div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-blue-200 shadow-2xs">
          <div className="text-[11px] font-bold uppercase text-blue-700">Pending QA</div>
          <div className="text-2xl font-bold text-blue-800 mt-1">{counts.pending_qa_approval}</div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-rose-200 shadow-2xs">
          <div className="text-[11px] font-bold uppercase text-rose-700">Currently Returned</div>
          <div className="text-2xl font-bold text-rose-800 mt-1">{counts.returned_for_correction}</div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-orange-200 shadow-2xs">
          <div className="text-[11px] font-bold uppercase text-orange-700">Historical Returns</div>
          <div className="text-2xl font-bold text-orange-800 mt-1">{counts.historical_returns}</div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-indigo-200 shadow-2xs">
          <div className="text-[11px] font-bold uppercase text-indigo-700">Tech Approved Revs</div>
          <div className="text-2xl font-bold text-indigo-800 mt-1">{counts.historical_tech_reviewed}</div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-2xs">
          <div className="text-[11px] font-bold uppercase text-emerald-700">Finalized &amp; Locked</div>
          <div className="text-2xl font-bold text-emerald-800 mt-1">{counts.finalized}</div>
        </div>
      </div>

      {/* Filter Tabs + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => {
                setFilter(tab.id);
                setPage(1);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                filter === tab.id
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span>{tab.label}</span>
              <span className={`px-1.5 rounded-full text-[10px] ${filter === tab.id ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'}`}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search ref, sample ID, category..."
          className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 w-full sm:w-64 focus:outline-none focus:border-blue-500"
        />
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {error}
        </div>
      )}

      {/* Records Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-slate-500">Loading laboratory approval queue...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <CheckCircle2 className="w-8 h-8 text-emerald-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">No records in this approval queue</p>
            <p className="text-xs text-slate-500">All matching laboratory records have been processed.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Application Ref</th>
                  <th className="py-3 px-4">Sample &amp; Category</th>
                  <th className="py-3 px-4">Submitted By</th>
                  <th className="py-3 px-4">Test Date / Shift</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Rev</th>
                  <th className="py-3 px-4">Tech Reviewer</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((rec) => {
                  const st = normalizeWorkflowStatus(rec);
                  const meta = getWorkflowStatusMeta(rec);
                  const rev = Number(rec.revision_number ?? 1);
                  const needsAction =
                    (isTechManager && st === 'pending_technical_review') ||
                    (isQaManager && st === 'pending_qa_approval');

                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-800 whitespace-nowrap">
                        {rec.application_ref || `REC-${rec.id.slice(0, 6).toUpperCase()}`}
                        {rec.is_locked && <Lock className="inline w-3 h-3 ml-1.5 text-emerald-700" />}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{rec.sample_id || 'Sample-1'}</div>
                        <div className="text-[11px] text-slate-500">{rec.category}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-800">{rec.submitted_by_name || 'Tester'}</div>
                        <div className="text-[11px] text-slate-500">{formatIST(rec.submitted_at)}</div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-medium text-slate-800">{formatDateDDMMYYYY(rec.test_date)}</div>
                        <div className="text-[11px] text-slate-500">{rec.shift || 'General'}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${meta.badgeClass}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono font-semibold text-slate-700">
                        Rev {rev}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-medium text-slate-800">{rec.tech_reviewed_by_name || '—'}</div>
                        <div className="text-[11px] text-slate-500">{formatIST(rec.tech_reviewed_at)}</div>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => setSelectedRecord(rec)}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                              needsAction
                                ? 'bg-blue-600 hover:bg-blue-700 text-white shadow-2xs'
                                : 'border border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                            }`}
                          >
                            <Eye className="w-3.5 h-3.5" />
                            {needsAction ? 'Inspect & Review' : 'View History'}
                          </button>
                          {isQaManager && (
                            <button
                              type="button"
                              onClick={() => setPermanentDeleteRecord(rec)}
                              title="Permanently Delete Record"
                              aria-label="Permanently Delete Record"
                              className="p-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 text-red-700 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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
        )}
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

      {selectedRecord && (
        <ApprovalTimelineModal
          record={selectedRecord}
          userRole={userRole}
          userId={userId}
          onClose={() => setSelectedRecord(null)}
          onTransitionComplete={() => loadApprovals(true)}
          onPermanentDelete={(rec) => {
            setSelectedRecord(null);
            setPermanentDeleteRecord(rec);
          }}
        />
      )}

      {permanentDeleteRecord && isQaManager && (
        <PermanentDeleteRecordModal
          record={permanentDeleteRecord}
          onClose={() => setPermanentDeleteRecord(null)}
          onDeleted={(deletedId) => {
            setPermanentDeleteRecord(null);
            setRecords((prev) => prev.filter((item) => item.id !== deletedId));
            loadApprovals(true);
            broadcastWorkflowSync('approvals');
            broadcastWorkflowSync('requests');
            broadcastWorkflowSync('admin');
          }}
        />
      )}
    </div>
  );
};

