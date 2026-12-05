'use client';

import React, { useState, useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import {
  LayoutDashboard, PlusCircle, Database, BarChart3,
  FileText, Mail, Settings, ShieldCheck, Beaker,
  Layers, Calendar, Clock, ArrowRight, CheckCircle2,
  Factory, User, AlertCircle, RefreshCw, Download, Sparkles, Zap
} from 'lucide-react';
import { ApprovalCounts, DashboardTab, LaboratoryRecord } from '@/types';
import { NewEntryForm } from './NewEntryForm';
import { PreviousRecords } from './PreviousRecords';
import { SubmittedApplicationsView } from './SubmittedApplicationsView';
import { LaboratoryApprovalsView } from './LaboratoryApprovalsView';
import { LaboratoryRequestsView } from './LaboratoryRequestsView';
import { AnalyticsView } from './AnalyticsView';
import { ReportsView } from './ReportsView';
import { LaboratoryResourcesView } from './LaboratoryResourcesView';
import { KnowledgeCentreView } from '../knowledge/KnowledgeCentreView';
import { AdministrationPanel } from '../admin/AdministrationPanel';
import { CHEMICAL_PARAMETERS } from '@/lib/laboratory/constants';
import { formatDateDDMMYYYY } from '@/lib/laboratory/exportService';
import { getRolePermissions } from '@/lib/auth/permissions';
import { formatDisplayFullName } from '@/lib/auth/userNameHelper';
import { useWorkflowSync } from '@/lib/realtime/workflowSync';
import { FolderKanban, BookOpen, Shield, ClipboardList, FileCheck2 } from 'lucide-react';
import { UnsavedChangesModal, useGuardedNavigation } from './bench/UnsavedChangesModal';

interface LaboratoryDashboardProps {
  activeTab?: DashboardTab;
  onTabChange?: (tab: DashboardTab) => void;
  onContactSupport?: () => void;
  entryMode?: 'daily_sheet' | 'single_sample';
  onEntryModeChange?: (mode: 'daily_sheet' | 'single_sample') => void;
}

export const LaboratoryDashboard: React.FC<LaboratoryDashboardProps> = ({
  activeTab: externalTab,
  onTabChange,
  onContactSupport,
  entryMode,
  onEntryModeChange,
}) => {
  const { user, logout, isConfigured } = useAuth();
  const [internalTab, setInternalTab] = useState<DashboardTab>('dashboard');

  const activeTab = externalTab !== undefined ? externalTab : internalTab;
  const setActiveTab = onTabChange || setInternalTab;

  const userId = user?.id || '';
  const userName = formatDisplayFullName(user?.fullName);
  const userEmail = user?.email || '';
  const plantName = user?.plantName || user?.companyName || 'ChittorTech Materials QA Laboratory';

  // Fast recent records fetch for the overview dashboard
  const [recentRecords, setRecentRecords] = useState<LaboratoryRecord[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [approvalCounts, setApprovalCounts] = useState<ApprovalCounts | null>(null);
  const [requestsBadgeCount, setRequestsBadgeCount] = useState(0);
  const [requestsInitialSubTab, setRequestsInitialSubTab] = useState<'new_request' | 'review_queue' | 'all_requests' | 'my_assigned' | undefined>(undefined);
  const [correctionRecord, setCorrectionRecord] = useState<LaboratoryRecord | null>(null);
  const [correctionEntryMode, setCorrectionEntryMode] = useState<'daily_sheet' | 'single_sample'>('single_sample');
  const [returnedFocusTrigger, setReturnedFocusTrigger] = useState(0);
  const { guardAndRun, unsavedModalProps } = useGuardedNavigation();

  useEffect(() => {
    if (!userId) {
      setCorrectionRecord(null);
    }
  }, [userId]);

  const fetchApprovalCountsOnly = React.useCallback(async () => {
    if (!userId) return;
    try {
      const appRes = await fetch('/api/approvals?summaryOnly=true', { cache: 'no-store' });
      if (appRes.ok) {
        const appData = await appRes.json();
        if (appData?.counts) {
          setApprovalCounts((prev) =>
            JSON.stringify(prev) === JSON.stringify(appData.counts) ? prev : appData.counts
          );
        }
      }
    } catch { }
  }, [userId]);

  const fetchRequestBadgeCountOnly = React.useCallback(async () => {
    if (!userId) return;
    try {
      const reqRes = await fetch('/api/laboratory-requests?summaryOnly=true', { cache: 'no-store' });
      if (reqRes.ok) {
        const reqData = await reqRes.json();
        if (reqData?.counts) {
          const badge =
            user?.role === 'technical_manager'
              ? (reqData.counts.pending_review || 0) +
                (reqData.counts.approved || 0) +
                (reqData.counts.returned_tests || 0)
              : user?.role === 'tester'
                ? reqData.counts.my_assigned || 0
                : reqData.counts.pending_review || 0;
          setRequestsBadgeCount((prev) => (prev === badge ? prev : badge));
        }
      }
    } catch { }
  }, [userId, user?.role]);

  const fetchRecentSummary = React.useCallback(
    async (silent = false, includeApprovalsSummary = true) => {
      if (!userId) return;
      if (!silent) setLoadingRecent(true);
      try {
        const recPromise = fetch(`/api/records?userId=${encodeURIComponent(userId)}&limit=5`, {
          cache: 'no-store',
        });
        const appPromise = includeApprovalsSummary
          ? fetch('/api/approvals?summaryOnly=true', { cache: 'no-store' })
          : Promise.resolve(null);

        const [recRes, appRes] = await Promise.all([recPromise, appPromise]);
        const data = await recRes.json();
        if (recRes.ok && data.records) {
          setRecentRecords((prev) =>
            JSON.stringify(prev) === JSON.stringify(data.records) ? prev : data.records
          );
          const nextTotal = data.total || data.records.length;
          setTotalCount((prev) => (prev === nextTotal ? prev : nextTotal));
        }
        if (appRes && appRes.ok) {
          const appData = await appRes.json();
          if (appData?.counts) {
            setApprovalCounts((prev) =>
              JSON.stringify(prev) === JSON.stringify(appData.counts) ? prev : appData.counts
            );
          }
        }
      } catch (e) {
        console.warn('Could not fetch recent records', e);
      } finally {
        if (!silent) setLoadingRecent(false);
      }
    },
    [userId]
  );

  // Initial badge fetch on user sign-in (and when landing on a non-self-updating tab)
  useEffect(() => {
    if (!userId) return;
    if (activeTab !== 'laboratory_requests') {
      fetchRequestBadgeCountOnly();
    }
  }, [userId, fetchRequestBadgeCountOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!userId) return;
    if (activeTab === 'dashboard' && !correctionRecord) {
      // Tester dashboard embeds SubmittedApplicationsView which already pushes approvalCounts via onCountsUpdated
      fetchRecentSummary(false, user?.role !== 'tester');
    } else if (
      activeTab !== 'laboratory_approvals' &&
      approvalCounts === null
    ) {
      fetchApprovalCountsOnly();
    }
  }, [userId, activeTab, correctionRecord, user?.role, fetchRecentSummary, fetchApprovalCountsOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  // Real-time pending approval badge sync across tabs without duplicating mounted child queries
  useWorkflowSync('approvals', () => {
    if (activeTab === 'dashboard' && !correctionRecord) {
      fetchRecentSummary(true, user?.role !== 'tester');
    } else if (activeTab === 'laboratory_approvals') {
      // Mounted LaboratoryApprovalsView updates counts via onCountsUpdated
      return;
    } else {
      fetchApprovalCountsOnly();
    }
  });

  useWorkflowSync('requests', () => {
    if (activeTab === 'laboratory_requests') {
      // Mounted LaboratoryRequestsView updates badge count via onCountsUpdated
      return;
    }
    fetchRequestBadgeCountOnly();
  });

  const perms = getRolePermissions(user?.role);

  const navItems: { id: DashboardTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    ...(perms.dashboard
      ? [
        {
          id: 'dashboard' as DashboardTab,
          label: 'Dashboard',
          icon: <LayoutDashboard className="w-4 h-4" />,
          badge: user?.role === 'tester' ? approvalCounts?.returned_for_correction || 0 : 0,
        },
      ]
      : []),
    ...(perms.newEntry
      ? [{ id: 'new_entry' as DashboardTab, label: 'New Entry', icon: <PlusCircle className="w-4 h-4" /> }]
      : []),
    ...(perms.previousRecords
      ? [{ id: 'previous_records' as DashboardTab, label: 'Previous Records', icon: <Database className="w-4 h-4" /> }]
      : []),
    ...(perms.analytics
      ? [{ id: 'analytics' as DashboardTab, label: 'Analytics', icon: <BarChart3 className="w-4 h-4" /> }]
      : []),
    ...(perms.reports
      ? [{ id: 'reports' as DashboardTab, label: 'Reports & Downloads', icon: <FileText className="w-4 h-4" /> }]
      : []),
    ...(perms.submittedApplications
      ? [
        {
          id: 'submitted_applications' as DashboardTab,
          label: 'Submitted Applications',
          icon: <ClipboardList className="w-4 h-4" />,
          badge: approvalCounts?.attention_count || 0,
        },
      ]
      : []),
    ...(perms.laboratoryApprovals
      ? [
        {
          id: 'laboratory_approvals' as DashboardTab,
          label: 'Laboratory Approvals',
          icon: <ShieldCheck className="w-4 h-4" />,
          badge: approvalCounts?.attention_count || 0,
        },
      ]
      : []),
    ...(perms.laboratoryRequests
      ? [
        {
          id: 'laboratory_requests' as DashboardTab,
          label: 'Laboratory Requests',
          icon: <FileCheck2 className="w-4 h-4" />,
          badge: requestsBadgeCount,
        },
      ]
      : []),
    ...(perms.resources
      ? [{ id: 'laboratory_resources' as DashboardTab, label: 'Laboratory Resources', icon: <FolderKanban className="w-4 h-4" /> }]
      : []),
    ...(perms.knowledgeCentre
      ? [{ id: 'knowledge_centre' as DashboardTab, label: 'Knowledge & Compliance Centre', icon: <BookOpen className="w-4 h-4" /> }]
      : []),
    ...(perms.administration
      ? [{ id: 'administration' as DashboardTab, label: 'Administration', icon: <Shield className="w-4 h-4" /> }]
      : []),
  ];

  return (
    <div className="w-full space-y-6">
      {/* Full-Width Adaptive Soft Sky Blue Navigation Bar (Never clips long labels) */}
      <div className="w-full bg-[#EAF3FF] rounded-2xl border border-[#D6E8FF] shadow-2xs p-1.5 overflow-x-auto">
        <nav className="flex items-stretch gap-1 w-full min-w-max">
          {navItems.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === activeTab && !correctionRecord) return;
                  guardAndRun(() => {
                    setCorrectionRecord(null);
                    if (item.id === 'laboratory_requests') setRequestsInitialSubTab(undefined);
                    setActiveTab(item.id);
                  });
                }}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all ${isActive
                    ? 'bg-[#D6E8FF] text-[#2563EB] shadow-2xs ring-1 ring-[#3B82F6]/25'
                    : 'text-[#64748B] hover:text-[#334155] hover:bg-white/60'
                  }`}
              >
                <span className={`shrink-0 ${isActive ? 'text-[#2563EB]' : 'text-[#64748B]'}`}>{item.icon}</span>
                <span>{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="ml-0.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full text-[10px] font-bold bg-rose-600 text-white">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
          {activeTab === 'new_entry' && perms.newEntry && (
            <button
              type="button"
              onClick={() => {
                setCorrectionRecord(null);
                setActiveTab('dashboard');
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#BFDBFE] bg-white hover:bg-slate-50 text-xs font-semibold text-[#334155] whitespace-nowrap transition-colors shadow-2xs shrink-0"
            >
              &larr; Back to Dashboard
            </button>
          )}
        </nav>
      </div>

      {/* TAB CONTENT */}

      {/* 1. MAIN DASHBOARD OVERVIEW TAB (or Dedicated Correction Mode inside Dashboard) */}
      {activeTab === 'dashboard' && correctionRecord && perms.newEntry && (
        <div className="space-y-4 animate-in fade-in">
          <div className="rounded-2xl border-2 border-rose-300 bg-rose-50 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase bg-rose-600 text-white">
                  Returned Application Correction Mode
                </span>
                <span className="font-mono text-xs font-bold text-blue-700 bg-white px-2 py-0.5 rounded border border-rose-200">
                  {correctionRecord.application_ref || correctionRecord.id.slice(0, 8)}
                </span>
                <span className="font-mono text-xs font-bold text-slate-800 bg-white px-2 py-0.5 rounded border border-rose-200">
                  Rev {correctionRecord.revision_number ?? 1}
                </span>
                <span className="text-xs font-semibold text-rose-950">
                  {correctionRecord.category} &bull; {correctionRecord.sample_id || 'NA'} &bull; {correctionRecord.shift || 'General'}
                </span>
              </div>
              <p className="text-xs text-rose-900">
                Correct the highlighted parameters below and click <strong>Save Correction</strong> or <strong>Resubmit</strong>. Fresh New Entry remains separate.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="inline-flex rounded-xl border border-rose-200 bg-white p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setCorrectionEntryMode('single_sample')}
                  className={`px-3 py-1.5 rounded-lg transition-colors ${
                    correctionEntryMode === 'single_sample' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Single Sample Entry
                </button>
                <button
                  type="button"
                  onClick={() => setCorrectionEntryMode('daily_sheet')}
                  className={`px-3 py-1.5 rounded-lg transition-colors ${
                    correctionEntryMode === 'daily_sheet' ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Daily Excel Sheet
                </button>
              </div>
              <button
                type="button"
                onClick={() => setCorrectionRecord(null)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-300 bg-white hover:bg-rose-100 text-xs font-bold text-rose-950 transition-colors"
              >
                &larr; Back to Dashboard
              </button>
            </div>
          </div>

          <NewEntryForm
            key={`correction-${correctionRecord.id}`}
            user={user}
            editRecord={correctionRecord}
            entryMode={correctionEntryMode}
            onEntryModeChange={setCorrectionEntryMode}
            onCancelEdit={() => setCorrectionRecord(null)}
            onRecordSaved={() => {
              setCorrectionRecord(null);
              fetchRecentSummary();
            }}
          />
        </div>
      )}

      {activeTab === 'dashboard' && !correctionRecord && (
        <div className="space-y-6 animate-in fade-in">
          {/* Welcome & Plant Status Banner (Clean Light White Card with Soft Accents) */}
          <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-6 sm:p-7 shadow-2xs">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-start gap-4">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#EAF3FF] text-[#2563EB] border border-[#D6E8FF]">
                  <Factory className="h-6 w-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#15803D] border border-[#BBF7D0]">
                      QA Node Active
                    </span>
                    <span className="text-xs text-[#64748B] font-mono font-bold bg-[#F5F8FC] px-2 py-0.5 rounded border border-[#E2E8F0]">
                      {formatDateDDMMYYYY(new Date())}
                    </span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-[#334155] mt-1.5">
                    {plantName}
                  </h2>
                  <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
                    Operator: <strong className="text-[#334155]">{userName}</strong> ({userEmail}) &bull; Ball Mill & Chemical Oxide Circuit
                  </p>
                </div>
              </div>

              {/* Quick Actions */}
              {((perms.laboratoryRequests && user?.role === 'tester') || perms.reports) && (
                <div className="flex items-center gap-2.5">
                  {perms.laboratoryRequests && user?.role === 'tester' && (
                    <button
                      onClick={() => {
                        setRequestsInitialSubTab('new_request');
                        setActiveTab('laboratory_requests');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#3B82F6] px-4 py-2.5 text-xs font-semibold text-white shadow-2xs hover:bg-[#2563EB] transition-colors"
                    >
                      <PlusCircle className="h-4 w-4" />
                      <span>New Test Request</span>
                    </button>
                  )}
                  {perms.reports && (
                    <button
                      onClick={() => setActiveTab('reports')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#CCFBF1] bg-[#CCFBF1]/60 px-3.5 py-2.5 text-xs font-semibold text-[#0F9D92] hover:bg-[#CCFBF1] transition-colors"
                    >
                      <Download className="h-4 w-4 text-[#0F9D92]" />
                      <span>Download PDF</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Quick Metrics Grid (White Cards with Subtle Light Pastel Accents) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#FFFFFF] p-5 rounded-2xl border border-[#E2E8F0] shadow-2xs flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Total Tests Logged</span>
                <div className="text-2xl font-bold text-[#334155] mt-1">{totalCount}</div>
                <span className="text-[11px] text-[#64748B]">Live Supabase Database</span>
              </div>
              <div className="w-11 h-11 rounded-xl bg-[#EAF3FF] text-[#2563EB] border border-[#D6E8FF] flex items-center justify-center">
                <Database className="w-5 h-5" />
              </div>
            </div>

            <div className="bg-[#FFFFFF] p-5 rounded-2xl border border-[#E2E8F0] shadow-2xs flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Monitored Oxides</span>
                <div className="text-2xl font-bold text-[#334155] mt-1">{CHEMICAL_PARAMETERS.length}</div>
                <span className="text-[11px] text-[#64748B]">LOI, IR, SO3, SiO2, Free Lime...</span>
              </div>
              <div className="w-11 h-11 rounded-xl bg-[#CCFBF1] text-[#0F9D92] border border-[#99F6E4] flex items-center justify-center">
                <Beaker className="w-5 h-5" />
              </div>
            </div>

            <div className="bg-[#FFFFFF] p-5 rounded-2xl border border-[#E2E8F0] shadow-2xs flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Primary Category</span>
                <div className="text-lg font-bold text-[#334155] mt-1 truncate max-w-[140px]">Ball Mill</div>
                <span className="text-[11px] text-[#64748B]">Grinding circuit</span>
              </div>
              <div className="w-11 h-11 rounded-xl bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A] flex items-center justify-center">
                <Layers className="w-5 h-5" />
              </div>
            </div>

            <div className="bg-[#FFFFFF] p-5 rounded-2xl border border-[#E2E8F0] shadow-2xs flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">QA Compliance</span>
                <div className="text-lg font-bold text-[#15803D] mt-1 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-[#15803D]" /> ASTM C114
                </div>
                <span className="text-[11px] text-[#64748B]">IS 4032 / EN 196-2</span>
              </div>
              <div className="w-11 h-11 rounded-xl bg-[#DCFCE7] text-[#15803D] border border-[#BBF7D0] flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
            </div>
          </div>

          {/* Tester Returned & Submitted Applications Tracking (embedded in Dashboard — keeps 3 main tabs) */}
          {user?.role === 'tester' && (
            <div className="space-y-4">
              {(approvalCounts?.returned_for_correction || 0) > 0 && (
                <button
                  type="button"
                  onClick={() => setReturnedFocusTrigger((n) => n + 1)}
                  className="w-full text-left rounded-2xl border border-rose-200 bg-rose-50 hover:bg-rose-100/80 transition-colors px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs cursor-pointer"
                >
                  <div className="flex items-start gap-3">
                    <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="text-sm font-bold text-rose-950">
                        Pending Corrections: {approvalCounts?.returned_for_correction} Returned Application
                        {(approvalCounts?.returned_for_correction || 0) > 1 ? 's' : ''}
                      </div>
                      <p className="text-xs text-rose-800 mt-0.5">
                        Click here to view returned applications, review Technical/QA Manager remarks, and open for correction &amp; resubmission.
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold shrink-0">
                    View Returned Applications &rarr;
                  </span>
                </button>
              )}

              <SubmittedApplicationsView
                userId={userId}
                returnedFocusTrigger={returnedFocusTrigger}
                onCreateNewEntry={() => {
                  setCorrectionRecord(null);
                  setActiveTab('new_entry');
                }}
                onEditRecord={(rec) => {
                  setCorrectionEntryMode('single_sample');
                  setCorrectionRecord(rec);
                }}
                onCountsUpdated={setApprovalCounts}
              />
            </div>
          )}

          {/* Recent Records */}
          <div className="w-full bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Recent Laboratory Test Entries</h3>
                <p className="text-xs text-slate-500">Latest batches recorded in the chemical testing node</p>
              </div>
              {perms.previousRecords && (
                <button
                  onClick={() => setActiveTab('previous_records')}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1"
                >
                  View All Records <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {loadingRecent ? (
              <div className="py-12 text-center text-slate-400 text-xs">
                <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-blue-600" />
                Loading latest test batches...
              </div>
            ) : recentRecords.length === 0 ? (
              <div className="py-12 text-center text-slate-400 text-xs border border-dashed border-slate-200 rounded-xl">
                <Beaker className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="font-semibold text-slate-600">No test entries saved yet.</p>
                {perms.newEntry ? (
                  <>
                    <p className="text-slate-400 mt-0.5">Click below to record your first Ball Mill chemical test.</p>
                    <button
                      onClick={() => setActiveTab('new_entry')}
                      className="mt-3 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700"
                    >
                      + Add New Entry
                    </button>
                  </>
                ) : (
                  <p className="text-slate-400 mt-0.5">Laboratory test entries recorded by testers will appear here.</p>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto border-t border-slate-300">
                <table className="w-full min-w-[550px] text-left border-collapse border border-slate-300 text-xs shadow-xs">
                  <thead>
                    <tr className="bg-slate-900 text-white uppercase text-[10px] font-extrabold tracking-wider border-b-2 border-slate-800">
                      <th className="py-3 px-3.5 border-r border-slate-700 font-bold">Date</th>
                      <th className="py-3 px-3 border-r border-slate-700 font-bold">Sample ID</th>
                      <th className="py-3 px-3 border-r border-slate-700 font-bold">Category</th>
                      <th className="py-3 px-3 text-right border-r border-slate-700 font-bold">Lime (CaO)</th>
                      <th className="py-3 px-3 text-right border-r border-slate-700 font-bold">Silica (SiO₂)</th>
                      <th className="py-3 px-3 text-right font-bold">SO₃</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recentRecords.map((r) => (
                      <tr key={r.id} className="odd:bg-white even:bg-slate-50/70 hover:bg-blue-50/50 transition-colors">
                        <td className="py-2.5 px-3 font-semibold font-mono text-slate-900 border-r border-b border-slate-200 whitespace-nowrap">{formatDateDDMMYYYY(r.test_date)}</td>
                        <td className="py-2.5 px-3 font-mono font-bold text-blue-700 border-r border-b border-slate-200">{r.sample_id}</td>
                        <td className="py-2.5 px-3 border-r border-b border-slate-200">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-800 border border-slate-300/80">
                            {r.category}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 border-r border-b border-slate-200">
                          {r.lime !== null ? `${r.lime.toFixed(2)}%` : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 border-r border-b border-slate-200">
                          {r.silica !== null ? `${r.silica.toFixed(2)}%` : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 border-b border-slate-200">
                          {r.so3 !== null ? `${r.so3.toFixed(2)}%` : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 2. FRESH NEW LABORATORY ENTRY VIEW (Strictly isolated from Correction Mode) */}
      {activeTab === 'new_entry' && perms.newEntry && (
        <div className="space-y-4">
          <NewEntryForm
            key="fresh-new-entry"
            user={user}
            editRecord={null}
            entryMode={entryMode}
            onEntryModeChange={onEntryModeChange}
            onCancelEdit={() => {
              setActiveTab('dashboard');
            }}
            onRecordSaved={() => {
              fetchRecentSummary();
              setActiveTab('dashboard');
            }}
          />
        </div>
      )}

      {/* 3. PREVIOUS RECORDS TAB */}
      {activeTab === 'previous_records' && perms.previousRecords && (
        <PreviousRecords
          userId={userId}
          userEmail={userEmail}
          userName={userName}
          plantName={plantName}
          onNavigateToNewEntry={
            perms.newEntry
              ? () => {
                setCorrectionRecord(null);
                setActiveTab('new_entry');
              }
              : undefined
          }
        />
      )}

      {/* 3.5 TESTER SUBMITTED APPLICATIONS TRACKING TAB */}
      {activeTab === 'submitted_applications' && perms.submittedApplications && (
        <SubmittedApplicationsView
          userId={userId}
          onCreateNewEntry={() => {
            setCorrectionRecord(null);
            setActiveTab('new_entry');
          }}
          onEditRecord={(rec) => {
            setCorrectionEntryMode('single_sample');
            setCorrectionRecord(rec);
            setActiveTab('dashboard');
          }}
          onCountsUpdated={setApprovalCounts}
        />
      )}

      {/* 3.6 MANAGER LABORATORY APPROVALS TAB */}
      {activeTab === 'laboratory_approvals' && perms.laboratoryApprovals && (
        <LaboratoryApprovalsView
          userId={userId}
          userRole={user?.role || ''}
          onCountsUpdated={setApprovalCounts}
        />
      )}

      {/* 3.7 LABORATORY SERVICE REQUESTS & FEASIBILITY REVIEW TAB */}
      {activeTab === 'laboratory_requests' && perms.laboratoryRequests && (
        <LaboratoryRequestsView
          user={user}
          initialSubTab={requestsInitialSubTab}
          onCountsUpdated={setRequestsBadgeCount}
        />
      )}

      {/* 4. ANALYTICS TAB */}
      {activeTab === 'analytics' && perms.analytics && (
        <AnalyticsView userId={userId} />
      )}

      {/* 5. REPORTS & DOWNLOADS TAB */}
      {activeTab === 'reports' && perms.reports && (
        <ReportsView
          userId={userId}
          userName={userName}
          userEmail={userEmail}
          plantName={plantName}
        />
      )}

      {/* 5.5 LABORATORY RESOURCES TAB (PHASE 2 ISO/IEC 17025) */}
      {activeTab === 'laboratory_resources' && perms.resources && (
        <LaboratoryResourcesView userId={userId} />
      )}

      {/* 5.6 KNOWLEDGE & COMPLIANCE CENTRE TAB */}
      {activeTab === 'knowledge_centre' && perms.knowledgeCentre && (
        <KnowledgeCentreView
          userId={userId}
          userName={userName}
          userRole={user?.role}
        />
      )}

      {/* 5.8 QA MANAGER ADMINISTRATION TAB */}
      {activeTab === 'administration' && perms.administration && (
        <AdministrationPanel currentUserId={userId} />
      )}

      {/* 6. ACCOUNT SETTINGS TAB */}
      {activeTab === 'settings' && perms.settings && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-6 animate-in fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
            <div>
              <h3 className="text-base font-bold text-slate-900">Laboratory Node & Account Settings</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Current authentication session and connected database node configuration.
              </p>
            </div>
            <button
              onClick={() => setActiveTab('dashboard')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors self-start sm:self-auto"
            >
              &larr; Back to Dashboard
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
              <span className="text-[11px] font-bold text-slate-400 uppercase">Operator Name</span>
              <p className="text-sm font-bold text-slate-800 mt-1">{userName}</p>
              <p className="text-xs text-slate-500 font-mono">{userEmail}</p>
            </div>

            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
              <span className="text-[11px] font-bold text-slate-400 uppercase">Plant / Facility</span>
              <p className="text-sm font-bold text-slate-800 mt-1">{plantName}</p>
              <p className="text-xs text-slate-500">Quality Assurance Department</p>
            </div>

            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
              <span className="text-[11px] font-bold text-slate-400 uppercase">Database Architecture</span>
              <p className="text-sm font-bold text-emerald-700 mt-1 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                Supabase Cloud DB Connected
              </p>
              <p className="text-xs text-slate-400 font-mono mt-0.5">Connected via Environment Configuration</p>
            </div>

            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200">
              <span className="text-[11px] font-bold text-slate-400 uppercase">SMTP Relay Service</span>
              <p className="text-sm font-bold text-blue-700 mt-1 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                GoDaddy Secure SMTP Relay (SSL: 465)
              </p>
              <p className="text-xs text-slate-400 font-mono mt-0.5">Configured via Server SMTP Relay</p>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
            <span className="text-xs text-slate-400">
              ChittorTech QA &bull; Industrial Laboratory Management System v2.0
            </span>
            <button
              onClick={logout}
              className="px-4 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl border border-rose-200 transition-colors"
            >
              Sign Out Session
            </button>
          </div>
        </div>
      )}

      <UnsavedChangesModal {...unsavedModalProps} />
    </div>
  );
};

