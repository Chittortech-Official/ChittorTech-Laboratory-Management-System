'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  ClipboardList,
  RefreshCw,
  Eye,
  Edit3,
  Lock,
  AlertTriangle,
  CheckCircle2,
  Clock,
  FilePlus,
  Send,
} from 'lucide-react';
import { ApprovalCounts, LaboratoryRecord, LaboratoryRecordWithHistory } from '@/types';
import { getWorkflowStatusMeta, normalizeWorkflowStatus } from '@/lib/laboratory/approvalWorkflow';
import { formatDateDDMMYYYY } from '@/lib/laboratory/exportService';
import { ApprovalTimelineModal } from './ApprovalTimelineModal';
import { useWorkflowSync } from '@/lib/realtime/workflowSync';
import { PaginationControls } from '@/components/ui/PaginationControls';

interface SubmittedApplicationsViewProps {
  userId: string;
  onCreateNewEntry: () => void;
  onEditRecord: (record: LaboratoryRecord) => void;
  onCountsUpdated?: (counts: ApprovalCounts) => void;
  returnedFocusTrigger?: number;
}

type TesterFilter =
  | 'all'
  | 'draft'
  | 'pending_technical_review'
  | 'pending_qa_approval'
  | 'returned_for_correction'
  | 'historical_returns'
  | 'finalized';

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

export const SubmittedApplicationsView: React.FC<SubmittedApplicationsViewProps> = ({
  userId,
  onCreateNewEntry,
  onEditRecord,
  onCountsUpdated,
  returnedFocusTrigger,
}) => {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const [records, setRecords] = useState<LaboratoryRecordWithHistory[]>([]);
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
  const [filter, setFilter] = useState<TesterFilter>('all');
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

  useEffect(() => {
    if (returnedFocusTrigger && returnedFocusTrigger > 0) {
      setFilter('returned_for_correction');
      setPage(1);
      containerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [returnedFocusTrigger]);

  const loadApplications = useCallback(async (silent = false) => {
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
        if (!silent) setError(data.error || 'Failed to load submitted applications.');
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
      if (!silent) setError(err?.message || 'Unable to connect to approval tracking service.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [onCountsUpdated, filter, page, pageSize, debouncedSearch]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  useWorkflowSync('approvals', () => {
    loadApplications(true);
  });

  const filtered = records;
  const totalAllApps =
    (counts.draft || 0) +
    (counts.pending_technical_review || 0) +
    (counts.pending_qa_approval || 0) +
    (counts.returned_for_correction || 0) +
    (counts.finalized || 0);

  const filterTabs: { id: TesterFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All Applications', count: totalAllApps },
    { id: 'draft', label: 'My Drafts', count: counts.draft },
    { id: 'pending_technical_review', label: 'Pending Tech Review', count: counts.pending_technical_review },
    { id: 'pending_qa_approval', label: 'Pending QA Approval', count: counts.pending_qa_approval },
    { id: 'returned_for_correction', label: 'Currently Returned', count: counts.returned_for_correction },
    { id: 'historical_returns', label: 'Historical Returns', count: counts.historical_returns || 0 },
    { id: 'finalized', label: 'Finalized & Locked', count: counts.finalized },
  ];

  return (
    <div ref={containerRef} className="space-y-6 animate-in fade-in">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center shrink-0">
            <ClipboardList className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">Submitted Applications &amp; Approval Tracking</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Track your laboratory drafts, technical review progress, QA final approval, and correction requests in real time.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => loadApplications(false)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={onCreateNewEntry}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-2xs transition-colors"
          >
            <FilePlus className="w-3.5 h-3.5" />
            New Laboratory Entry
          </button>
        </div>
      </div>

      {/* Attention Alert for Returned Records */}
      {counts.returned_for_correction > 0 && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
            <div className="text-xs text-rose-900">
              <strong>{counts.returned_for_correction}</strong> application{counts.returned_for_correction > 1 ? 's' : ''} returned for correction. Please review remarks and click <strong>Edit &amp; Resubmit</strong>.
            </div>
          </div>
          <button
            onClick={() => setFilter('returned_for_correction')}
            className="px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 shrink-0"
          >
            View Returned
          </button>
        </div>
      )}

      {/* Database-Driven Summary Counters (Current + Historical) */}
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
        <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-2xs">
          <div className="text-[11px] font-bold uppercase text-slate-500">Submitted Revisions</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{counts.total_revisions_submitted || counts.total_submitted}</div>
        </div>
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
        <div className="bg-white p-4 rounded-2xl border border-emerald-200 shadow-2xs">
          <div className="text-[11px] font-bold uppercase text-emerald-700">Finalized</div>
          <div className="text-2xl font-bold text-emerald-800 mt-1">{counts.finalized}</div>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {filterTabs.map((tab) => (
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
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] ${filter === tab.id ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'}`}>
              {tab.count}
            </span>
          </button>
        ))}
      </div>

      {/* Error State */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {error}
        </div>
      )}

      {/* Applications Table */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-slate-500">Loading your laboratory applications...</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Clock className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-semibold text-slate-700">No applications found in this view</p>
            <p className="text-xs text-slate-500">Create a new laboratory entry from the Dashboard or switch status filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Application Ref</th>
                  <th className="py-3 px-4">Sample &amp; Category</th>
                  <th className="py-3 px-4">Test Date / Submitted</th>
                  <th className="py-3 px-4">Status &amp; Level</th>
                  <th className="py-3 px-4">Rev</th>
                  <th className="py-3 px-4">Technical Review</th>
                  <th className="py-3 px-4">QA Approval</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filtered.map((rec) => {
                  const st = normalizeWorkflowStatus(rec);
                  const meta = getWorkflowStatusMeta(rec);
                  const rev = Number(rec.revision_number ?? 1);
                  const isReturned = st === 'returned_for_correction';
                  const isDraft = st === 'draft';

                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4 font-mono font-bold text-slate-800 whitespace-nowrap">
                        {rec.application_ref || `REC-${rec.id.slice(0, 6).toUpperCase()}`}
                        {rec.is_locked && (
                          <span className="ml-1.5 inline-flex items-center text-emerald-700" title="Finalized & Locked">
                            <Lock className="w-3 h-3" />
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">{rec.sample_id || 'Sample-1'}</div>
                        <div className="text-[11px] text-slate-500">
                          {rec.category} &bull; {rec.shift || 'General'}
                        </div>
                        {isReturned && rec.return_remarks && (
                          <div className="text-[11px] text-rose-700 font-medium truncate max-w-[200px] mt-0.5" title={rec.return_remarks}>
                            &ldquo;{rec.return_remarks}&rdquo;
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-medium text-slate-800">{formatDateDDMMYYYY(rec.test_date)}</div>
                        <div className="text-[11px] text-slate-500">{formatIST(rec.submitted_at)}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${meta.badgeClass}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                          {meta.label}
                        </span>
                        <div className="text-[11px] text-slate-500 mt-1">{meta.levelLabel}</div>
                      </td>
                      <td className="py-3.5 px-4 font-mono font-semibold text-slate-700">
                        Rev {rev}
                      </td>
                      <td className="py-3.5 px-4 max-w-[200px]">
                        <div className="font-medium text-slate-800">{rec.tech_reviewed_by_name || '—'}</div>
                        <div className="text-[11px] text-slate-500">{formatIST(rec.tech_reviewed_at)}</div>
                        {rec.tech_remarks && (
                          <div className="text-[11px] text-slate-600 truncate mt-0.5" title={rec.tech_remarks}>
                            &ldquo;{rec.tech_remarks}&rdquo;
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 max-w-[200px]">
                        <div className="font-medium text-slate-800">{rec.qa_reviewed_by_name || '—'}</div>
                        <div className="text-[11px] text-slate-500">{formatIST(rec.qa_reviewed_at || rec.finalized_at)}</div>
                        {rec.qa_remarks && (
                          <div className="text-[11px] text-slate-600 truncate mt-0.5" title={rec.qa_remarks}>
                            &ldquo;{rec.qa_remarks}&rdquo;
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            onClick={() => setSelectedRecord(rec)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            View History
                          </button>
                          {(isReturned || isDraft) && (
                            <button
                              onClick={() => onEditRecord(rec)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-semibold text-white ${
                                isReturned ? 'bg-rose-600 hover:bg-rose-700' : 'bg-blue-600 hover:bg-blue-700'
                              }`}
                            >
                              {isReturned ? <Edit3 className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
                              {isReturned ? 'Edit & Resubmit' : 'Edit Draft'}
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
          userRole="tester"
          userId={userId}
          onClose={() => setSelectedRecord(null)}
          onTransitionComplete={loadApplications}
          onEditReturnedOrDraft={onEditRecord}
        />
      )}
    </div>
  );
};

