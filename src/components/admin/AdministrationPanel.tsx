'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Eye,
  KeyRound,
  Mail,
  Pencil,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
  XCircle,
} from 'lucide-react';
import { LabRole } from '@/types';
import { DEFAULT_PLANT_NAME, LAB_ROLE_LABELS } from '@/lib/auth/roleStore';
import { useAuth } from '@/contexts/AuthContext';
import { useConfirmationModal } from '@/contexts/ConfirmationModalContext';
import { formatDateDDMMYYYY } from '@/lib/laboratory/exportService';
import { formatDisplayFullName } from '@/lib/auth/userNameHelper';
import { broadcastWorkflowSync, useWorkflowSync } from '@/lib/realtime/workflowSync';
import { EditableFullNameUser, UpdateUserFullNameModal } from './UpdateUserFullNameModal';
import { CreateUserAccountModal } from './CreateUserAccountModal';

type AdminSubTab = 'account_requests' | 'users' | 'role_upgrades';

interface AccountRequestRow {
  id: string;
  full_name: string;
  work_email: string;
  company_name: string;
  plant_name: string;
  designation: string;
  phone: string;
  city: string;
  state: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected' | 'archived';
  provisioning_status?: string;
  admin_notes?: string | null;
  reviewed_by_name?: string | null;
  reviewed_at?: string | null;
  created_at: string;
}

interface AdminUserRow {
  id: string;
  email: string;
  fullName: string;
  role: LabRole;
  isActive: boolean;
  pendingActivation?: boolean;
  lastSignInAt?: string | null;
  createdAt?: string;
}

interface RoleUpgradeRow {
  id: string;
  user_id: string;
  email: string;
  full_name?: string | null;
  existing_role: LabRole;
  requested_role: LabRole;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewed_by_name?: string | null;
  review_note?: string | null;
  reviewed_at?: string | null;
  created_at: string;
}

interface AdministrationPanelProps {
  currentUserId: string;
}

const ROLE_BADGE_CLASS: Record<LabRole, string> = {
  tester: 'bg-sky-50 text-sky-700 border-sky-200',
  technical_manager: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  qa_manager: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

export const AdministrationPanel: React.FC<AdministrationPanelProps> = ({ currentUserId }) => {
  const { user, updateProfile } = useAuth();
  const { showSuccess, showError } = useConfirmationModal();
  const activePlantName = user?.plantName || DEFAULT_PLANT_NAME;
  const [subTab, setSubTab] = useState<AdminSubTab>('account_requests');

  // Summary metrics
  const [summary, setSummary] = useState({
    totalUsers: 0,
    activeUsers: 0,
    pendingAccountRequests: 0,
    pendingRoleUpgradeRequests: 0,
  });

  // Account Requests state
  const [accRequests, setAccRequests] = useState<AccountRequestRow[]>([]);
  const [accTotal, setAccTotal] = useState(0);
  const [accStatus, setAccStatus] = useState('pending');
  const [accSearch, setAccSearch] = useState('');
  const [accSort, setAccSort] = useState<'desc' | 'asc'>('desc');
  const [accPage, setAccPage] = useState(1);
  const [loadingAcc, setLoadingAcc] = useState(false);

  // User Management state
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('all');
  const [userStatusFilter, setUserStatusFilter] = useState('all');
  const [userPage, setUserPage] = useState(1);
  const [loadingUsers, setLoadingUsers] = useState(false);

  // Role Upgrade Requests state
  const [upgradeRequests, setUpgradeRequests] = useState<RoleUpgradeRow[]>([]);
  const [upgradeStatusFilter, setUpgradeStatusFilter] = useState('pending');
  const [loadingUpgrades, setLoadingUpgrades] = useState(false);

  // Modals
  const [selectedRequest, setSelectedRequest] = useState<AccountRequestRow | null>(null);
  const [selectedUserDetail, setSelectedUserDetail] = useState<{
    user: AdminUserRow & { assignedBy?: string; assignedReason?: string };
    history: any[];
  } | null>(null);
  const [editingFullNameUser, setEditingFullNameUser] = useState<EditableFullNameUser | null>(null);
  const [showCreateUserModal, setShowCreateUserModal] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    kind: 'approve_acc' | 'reject_acc' | 'change_role' | 'toggle_active' | 'reset_password' | 'approve_upgrade' | 'reject_upgrade';
    targetId: string;
    title: string;
    description: string;
    payload?: Record<string, any>;
    tone: 'blue' | 'emerald' | 'rose' | 'amber';
  } | null>(null);
  const [actionNote, setActionNote] = useState('');
  const [busy, setBusy] = useState(false);

  const loadAccountRequests = useCallback(async (silent = false) => {
    if (!silent) setLoadingAcc(true);
    try {
      const qs = new URLSearchParams({
        status: accStatus,
        search: accSearch,
        sort: accSort,
        page: String(accPage),
        pageSize: '10',
      });
      const res = await fetch(`/api/admin/account-requests?${qs.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load account requests.');
      setAccRequests(data.requests || []);
      setAccTotal(data.total || 0);
      setSummary((prev) => ({ ...prev, pendingAccountRequests: data.pendingCount ?? prev.pendingAccountRequests }));
    } catch (err: any) {
      if (!silent) showError({ title: 'Load Failed', message: err?.message || 'Unable to load account requests.' });
    } finally {
      if (!silent) setLoadingAcc(false);
    }
  }, [accStatus, accSearch, accSort, accPage, showError]);

  const loadUsers = useCallback(async (silent = false) => {
    if (!silent) setLoadingUsers(true);
    try {
      const qs = new URLSearchParams({
        search: userSearch,
        role: userRoleFilter,
        status: userStatusFilter,
        page: String(userPage),
        pageSize: '10',
      });
      const res = await fetch(`/api/admin/users?${qs.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load users.');
      setUsers(data.users || []);
      setUsersTotal(data.total || 0);
      if (data.summary) setSummary(data.summary);
    } catch (err: any) {
      if (!silent) showError({ title: 'Load Failed', message: err?.message || 'Unable to load user directory.' });
    } finally {
      if (!silent) setLoadingUsers(false);
    }
  }, [userSearch, userRoleFilter, userStatusFilter, userPage, showError]);

  const loadRoleUpgrades = useCallback(async (silent = false) => {
    if (!silent) setLoadingUpgrades(true);
    try {
      const res = await fetch(`/api/admin/role-upgrade-requests?status=${encodeURIComponent(upgradeStatusFilter)}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to load role upgrade requests.');
      setUpgradeRequests(data.requests || []);
      setSummary((prev) => ({ ...prev, pendingRoleUpgradeRequests: data.pendingCount ?? prev.pendingRoleUpgradeRequests }));
    } catch (err: any) {
      if (!silent) showError({ title: 'Load Failed', message: err?.message || 'Unable to load role upgrade requests.' });
    } finally {
      if (!silent) setLoadingUpgrades(false);
    }
  }, [upgradeStatusFilter, showError]);

  useEffect(() => {
    loadUsers();
    loadAccountRequests();
    loadRoleUpgrades();
  }, [loadUsers, loadAccountRequests, loadRoleUpgrades]);

  // Real-time sync for Account Requests, Role Upgrade Requests, and Users
  useWorkflowSync('admin', () => {
    loadUsers(true);
    loadAccountRequests(true);
    loadRoleUpgrades(true);
  });

  const handleViewUserDetails = async (u: AdminUserRow) => {
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(u.id)}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Failed to fetch user details.');
      setSelectedUserDetail({ user: { ...u, ...data.user }, history: data.history || [] });
    } catch (err: any) {
      showError({ title: 'User Details Error', message: err?.message || 'Unable to fetch user details.' });
    }
  };

  const handleRetryInvite = async (reqRow: AccountRequestRow) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/account-requests/${encodeURIComponent(reqRow.id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'retry_invite' }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Retry invitation failed.');
      showSuccess({
        type: 'email',
        title: 'Credentials Sent',
        message: `Direct-login temporary credentials delivered to ${reqRow.work_email}.`,
      });
      await Promise.all([loadAccountRequests(), loadUsers()]);
    } catch (err: any) {
      showError({ title: 'Retry Failed', message: err?.message || 'Unable to resend invitation.' });
    } finally {
      setBusy(false);
    }
  };

  const executeConfirmedAction = async () => {
    if (!confirmAction) return;
    setBusy(true);
    try {
      if (confirmAction.kind === 'approve_acc' || confirmAction.kind === 'reject_acc') {
        const res = await fetch(`/api/admin/account-requests/${encodeURIComponent(confirmAction.targetId)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: confirmAction.kind === 'approve_acc' ? 'approve' : 'reject',
            adminNotes: actionNote.trim() || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Account request action failed.');

        if (confirmAction.kind === 'approve_acc' && data.emailSent === false) {
          showSuccess({
            type: 'update',
            title: 'Account Provisioned (Email Pending)',
            message: 'Tester account created, but invitation email failed. Use "Retry Invite" to resend.',
            description: data.emailError || undefined,
          });
        } else {
          showSuccess({
            type: confirmAction.kind === 'approve_acc' ? 'create' : 'update',
            title: confirmAction.kind === 'approve_acc' ? 'Account Request Approved' : 'Account Request Rejected',
            message:
              confirmAction.kind === 'approve_acc'
                ? 'Account request approved successfully.'
                : 'Account request rejected and preserved in history.',
          });
        }
        setSelectedRequest(null);
        await Promise.all([loadAccountRequests(), loadUsers(), loadRoleUpgrades()]);
      } else if (confirmAction.kind === 'change_role' || confirmAction.kind === 'toggle_active') {
        const res = await fetch(`/api/admin/users/${encodeURIComponent(confirmAction.targetId)}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...confirmAction.payload, reason: actionNote.trim() || undefined }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'User update failed.');
        showSuccess({
          type: 'update',
          title: confirmAction.kind === 'change_role' ? 'User Role Updated' : 'Account Status Updated',
          message:
            confirmAction.kind === 'change_role'
              ? 'User role updated successfully.'
              : confirmAction.payload?.isActive
                ? 'User account activated successfully.'
                : 'User account deactivated successfully.',
        });
        await Promise.all([loadUsers(), loadAccountRequests(), loadRoleUpgrades()]);
      } else if (confirmAction.kind === 'reset_password') {
        const res = await fetch(`/api/admin/users/${encodeURIComponent(confirmAction.targetId)}/reset-password`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: actionNote.trim() || undefined }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Password reset failed.');
        showSuccess({
          type: 'update',
          title: 'Password Reset Completed',
          message: 'Temporary replacement password emailed to the user and prior sessions revoked.',
        });
        await loadUsers();
      } else if (confirmAction.kind === 'approve_upgrade' || confirmAction.kind === 'reject_upgrade') {
        const res = await fetch(`/api/admin/role-upgrade-requests/${encodeURIComponent(confirmAction.targetId)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: confirmAction.kind === 'approve_upgrade' ? 'approve' : 'reject',
            reviewNote: actionNote.trim() || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || 'Role upgrade decision failed.');
        showSuccess({
          type: 'update',
          title: confirmAction.kind === 'approve_upgrade' ? 'Role Upgrade Approved' : 'Role Upgrade Rejected',
          message:
            confirmAction.kind === 'approve_upgrade'
              ? 'Role upgrade request approved successfully.'
              : 'Role upgrade request rejected.',
        });
        await Promise.all([loadRoleUpgrades(), loadUsers(), loadAccountRequests()]);
      }

      setConfirmAction(null);
      setActionNote('');
    } catch (err: any) {
      showError({ title: 'Action Failed', message: err?.message || 'Operation could not be completed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in">
      {/* Header Banner */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 sm:p-6 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="h-11 w-11 rounded-xl bg-[#EAF3FF] border border-[#D6E8FF] text-[#2563EB] flex items-center justify-center shrink-0">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg sm:text-xl font-bold text-[#334155]">
                QA Manager Administration
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 uppercase">
                {activePlantName}
              </span>
            </div>
            <p className="text-xs text-[#64748B] mt-0.5">
              Approve incoming account requests, manage laboratory user roles &amp; activation, and review role-upgrade requests.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            loadAccountRequests();
            loadUsers();
            loadRoleUpgrades();
          }}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#334155] bg-[#F5F8FC] hover:bg-[#EAF3FF] border border-[#E2E8F0] rounded-xl transition-colors self-start sm:self-auto"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh All
        </button>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Total Users</span>
            <div className="text-2xl font-bold text-[#334155] mt-1">{summary.totalUsers}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#EAF3FF] text-[#2563EB] border border-[#D6E8FF] flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Active Users</span>
            <div className="text-2xl font-bold text-[#15803D] mt-1">{summary.activeUsers}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#DCFCE7] text-[#15803D] border border-[#BBF7D0] flex items-center justify-center">
            <UserCheck className="w-5 h-5" />
          </div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Pending Account Requests</span>
            <div className="text-2xl font-bold text-[#B45309] mt-1">{summary.pendingAccountRequests}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A] flex items-center justify-center">
            <UserPlus className="w-5 h-5" />
          </div>
        </div>
        <div className="bg-white p-4 rounded-2xl border border-[#E2E8F0] shadow-2xs flex items-center justify-between">
          <div>
            <span className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">Pending Role Upgrades</span>
            <div className="text-2xl font-bold text-[#2563EB] mt-1">{summary.pendingRoleUpgradeRequests}</div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-[#EAF3FF] text-[#2563EB] border border-[#D6E8FF] flex items-center justify-center">
            <ArrowUpRight className="w-5 h-5" />
          </div>
        </div>
      </div>

      {/* Internal Section Tabs */}
      <div className="bg-white rounded-2xl border border-[#E2E8F0] shadow-2xs overflow-hidden">
        <div className="px-4 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap gap-2">
          {[
            { id: 'account_requests' as AdminSubTab, label: 'Account Requests', badge: summary.pendingAccountRequests },
            { id: 'users' as AdminSubTab, label: 'User Management', badge: 0 },
            { id: 'role_upgrades' as AdminSubTab, label: 'Role Upgrade Requests', badge: summary.pendingRoleUpgradeRequests },
          ].map((t) => {
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all ${
                  active
                    ? 'bg-[#D6E8FF] text-[#2563EB] ring-1 ring-[#3B82F6]/30'
                    : 'text-[#64748B] hover:text-[#334155] hover:bg-white'
                }`}
              >
                <span>{t.label}</span>
                {t.badge > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-mono bg-[#2563EB] text-white">
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* SECTION A: ACCOUNT REQUESTS */}
        {subTab === 'account_requests' && (
          <div className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row gap-3 justify-between">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={accSearch}
                  onChange={(e) => {
                    setAccSearch(e.target.value);
                    setAccPage(1);
                  }}
                  placeholder="Search applicant name or email..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  value={accStatus}
                  onChange={(e) => {
                    setAccStatus(e.target.value);
                    setAccPage(1);
                  }}
                  className="px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
                >
                  <option value="pending">Pending</option>
                  <option value="approved">Approved</option>
                  <option value="rejected">Rejected</option>
                  <option value="all">All Statuses</option>
                </select>
                <select
                  value={accSort}
                  onChange={(e) => setAccSort(e.target.value as 'desc' | 'asc')}
                  className="px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
                >
                  <option value="desc">Newest First</option>
                  <option value="asc">Oldest First</option>
                </select>
              </div>
            </div>

            {loadingAcc ? (
              <div className="py-12 text-center text-xs text-slate-500">
                <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-blue-600" />
                Loading account requests...
              </div>
            ) : accRequests.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                No account requests match the current filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500 bg-slate-50/70">
                      <th className="py-2.5 px-3 font-bold">Applicant</th>
                      <th className="py-2.5 px-3 font-bold">Email</th>
                      <th className="py-2.5 px-3 font-bold hidden md:table-cell">Company / Contact</th>
                      <th className="py-2.5 px-3 font-bold hidden sm:table-cell">Requested</th>
                      <th className="py-2.5 px-3 font-bold">Status</th>
                      <th className="py-2.5 px-3 font-bold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {accRequests.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-800">{r.full_name}</div>
                          <div className="text-[11px] text-slate-500">{r.designation}</div>
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-700">{r.work_email}</td>
                        <td className="py-3 px-3 hidden md:table-cell text-slate-600">
                          <div>{r.company_name}</div>
                          <div className="text-[11px] text-slate-400">{r.phone}</div>
                        </td>
                        <td className="py-3 px-3 hidden sm:table-cell text-slate-500">
                          {formatDateDDMMYYYY(r.created_at)}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                              r.status === 'approved'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : r.status === 'rejected'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-amber-50 text-amber-700 border-amber-200'
                            }`}
                          >
                            {r.status}
                          </span>
                          {r.provisioning_status === 'delivery_failed' && (
                            <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                              Email Failed
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSelectedRequest(r)}
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                              title="View Request Details"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            {r.status === 'pending' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActionNote('');
                                    setConfirmAction({
                                      kind: 'approve_acc',
                                      targetId: r.id,
                                      title: `Approve & Provision ${r.full_name}`,
                                      description: `This will create a Supabase Auth account for ${r.work_email}, assign the default Tester role, generate a secure temporary password, and send direct-login credentials via SMTP.`,
                                      tone: 'emerald',
                                    });
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px]"
                                >
                                  Verify &amp; Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActionNote('');
                                    setConfirmAction({
                                      kind: 'reject_acc',
                                      targetId: r.id,
                                      title: `Reject Request from ${r.full_name}`,
                                      description: `The request from ${r.work_email} will be marked rejected and preserved in history.`,
                                      tone: 'rose',
                                    });
                                  }}
                                  className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold text-[11px]"
                                >
                                  Reject
                                </button>
                              </>
                            )}
                            {r.status === 'approved' && r.provisioning_status === 'delivery_failed' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => handleRetryInvite(r)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-[11px]"
                              >
                                <Mail className="w-3 h-3" />
                                Retry Invite
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {accTotal > 10 && (
              <div className="flex items-center justify-between pt-2 text-xs text-slate-500">
                <span>
                  Page {accPage} of {Math.ceil(accTotal / 10)} ({accTotal} total)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={accPage <= 1}
                    onClick={() => setAccPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-50"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={accPage * 10 >= accTotal}
                    onClick={() => setAccPage((p) => p + 1)}
                    className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* SECTION B: USER MANAGEMENT */}
        {subTab === 'users' && (
          <div className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row gap-3 justify-between">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => {
                    setUserSearch(e.target.value);
                    setUserPage(1);
                  }}
                  placeholder="Search user name or email..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  value={userRoleFilter}
                  onChange={(e) => {
                    setUserRoleFilter(e.target.value);
                    setUserPage(1);
                  }}
                  className="px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
                >
                  <option value="all">All Roles</option>
                  <option value="tester">Tester</option>
                  <option value="technical_manager">Technical Manager</option>
                  <option value="qa_manager">QA Manager</option>
                </select>
                <select
                  value={userStatusFilter}
                  onChange={(e) => {
                    setUserStatusFilter(e.target.value);
                    setUserPage(1);
                  }}
                  className="px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
                <button
                  type="button"
                  onClick={() => setShowCreateUserModal(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-2xs transition-colors cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  + Create Account
                </button>
              </div>
            </div>

            {loadingUsers ? (
              <div className="py-12 text-center text-xs text-slate-500">
                <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-blue-600" />
                Loading laboratory users...
              </div>
            ) : users.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                No users found.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500 bg-slate-50/70">
                      <th className="py-2.5 px-3 font-bold">Full Name</th>
                      <th className="py-2.5 px-3 font-bold">Email</th>
                      <th className="py-2.5 px-3 font-bold">Role</th>
                      <th className="py-2.5 px-3 font-bold">Status</th>
                      <th className="py-2.5 px-3 font-bold hidden md:table-cell">Last Sign-In</th>
                      <th className="py-2.5 px-3 font-bold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {users.map((u) => {
                      const isSelf = u.id === currentUserId;
                      return (
                        <tr key={u.id} className="hover:bg-slate-50/70">
                          <td className="py-3 px-3">
                            <div className="font-bold text-slate-800 flex items-center gap-1.5">
                              <span>{formatDisplayFullName(u.fullName)}</span>
                              {isSelf && (
                                <span className="px-1.5 py-0.5 text-[9px] font-bold rounded bg-blue-50 text-blue-700 border border-blue-200">
                                  YOU
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-700">{u.email}</td>
                          <td className="py-3 px-3">
                            <select
                              value={u.role}
                              disabled={isSelf}
                              onChange={(e) => {
                                const nextRole = e.target.value as LabRole;
                                if (nextRole === u.role) return;
                                setActionNote('');
                                setConfirmAction({
                                  kind: 'change_role',
                                  targetId: u.id,
                                  title: `Change Role for ${u.fullName}`,
                                  description: `Change role from ${LAB_ROLE_LABELS[u.role]} to ${LAB_ROLE_LABELS[nextRole]}?`,
                                  payload: { role: nextRole },
                                  tone: 'blue',
                                });
                              }}
                              className={`px-2 py-1 rounded-lg border text-[11px] font-bold disabled:opacity-60 ${ROLE_BADGE_CLASS[u.role]}`}
                            >
                              <option value="tester">Tester</option>
                              <option value="technical_manager">Technical Manager</option>
                              <option value="qa_manager">QA Manager</option>
                            </select>
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                                !u.isActive
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : u.pendingActivation
                                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}
                            >
                              {!u.isActive ? 'Inactive' : u.pendingActivation ? 'Pending Activation' : 'Active'}
                            </span>
                          </td>
                          <td className="py-3 px-3 hidden md:table-cell text-slate-500">
                            {u.lastSignInAt ? formatDateDDMMYYYY(u.lastSignInAt) : 'Never'}
                          </td>
                          <td className="py-3 px-3 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleViewUserDetails(u)}
                                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                                title="View User Details & History"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingFullNameUser({
                                    id: u.id,
                                    email: u.email,
                                    fullName: u.fullName,
                                    role: u.role,
                                    isActive: u.isActive,
                                    pendingActivation: u.pendingActivation,
                                  })
                                }
                                className="p-1.5 rounded-lg border border-blue-200 bg-blue-50/70 text-blue-700 hover:bg-blue-100 cursor-pointer"
                                title="Edit Full Name"
                                aria-label={`Edit Full Name for ${u.email}`}
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActionNote('');
                                  setConfirmAction({
                                    kind: 'reset_password',
                                    targetId: u.id,
                                    title: `Reset Password for ${u.fullName}`,
                                    description: `Generate a secure temporary replacement password for ${u.email}, email it directly via SMTP, and revoke all existing active sessions?`,
                                    tone: 'blue',
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold text-[11px] bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200"
                              >
                                <KeyRound className="w-3 h-3" />
                                Reset Password
                              </button>
                              {!isSelf && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActionNote('');
                                    setConfirmAction({
                                      kind: 'toggle_active',
                                      targetId: u.id,
                                      title: u.isActive ? `Deactivate ${u.fullName}` : `Activate ${u.fullName}`,
                                      description: u.isActive
                                        ? `Deactivating ${u.email} immediately blocks API access while preserving all laboratory records and audit logs.`
                                        : `Reactivate ${u.email} with their assigned role (${LAB_ROLE_LABELS[u.role]})?`,
                                      payload: { isActive: !u.isActive },
                                      tone: u.isActive ? 'rose' : 'emerald',
                                    });
                                  }}
                                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-semibold text-[11px] border ${
                                    u.isActive
                                      ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200'
                                      : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                                  }`}
                                >
                                  {u.isActive ? <UserX className="w-3 h-3" /> : <UserCheck className="w-3 h-3" />}
                                  {u.isActive ? 'Deactivate' : 'Activate'}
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

            {usersTotal > 10 && (
              <div className="flex items-center justify-between pt-2 text-xs text-slate-500">
                <span>
                  Page {userPage} of {Math.ceil(usersTotal / 10)} ({usersTotal} users)
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={userPage <= 1}
                    onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-50"
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={userPage * 10 >= usersTotal}
                    onClick={() => setUserPage((p) => p + 1)}
                    className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* SECTION C: ROLE UPGRADE REQUESTS */}
        {subTab === 'role_upgrades' && (
          <div className="p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                Review role-upgrade requests submitted by laboratory employees from their Profile section.
              </p>
              <select
                value={upgradeStatusFilter}
                onChange={(e) => setUpgradeStatusFilter(e.target.value)}
                className="px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-700"
              >
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="rejected">Rejected</option>
                <option value="all">All Requests</option>
              </select>
            </div>

            {loadingUpgrades ? (
              <div className="py-12 text-center text-xs text-slate-500">
                <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-blue-600" />
                Loading role upgrade requests...
              </div>
            ) : upgradeRequests.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
                No role upgrade requests found.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] uppercase text-slate-500 bg-slate-50/70">
                      <th className="py-2.5 px-3 font-bold">Employee</th>
                      <th className="py-2.5 px-3 font-bold">Role Transition</th>
                      <th className="py-2.5 px-3 font-bold">Reason</th>
                      <th className="py-2.5 px-3 font-bold hidden sm:table-cell">Submitted</th>
                      <th className="py-2.5 px-3 font-bold">Status</th>
                      <th className="py-2.5 px-3 font-bold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {upgradeRequests.map((rq) => (
                      <tr key={rq.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-800">{rq.full_name || rq.email}</div>
                          <div className="text-[11px] font-mono text-slate-500">{rq.email}</div>
                        </td>
                        <td className="py-3 px-3">
                          <span className="font-semibold text-slate-600">{LAB_ROLE_LABELS[rq.existing_role]}</span>
                          <span className="mx-1.5 text-slate-400">→</span>
                          <span className="font-bold text-blue-700">{LAB_ROLE_LABELS[rq.requested_role]}</span>
                        </td>
                        <td className="py-3 px-3 max-w-xs text-slate-600">{rq.reason}</td>
                        <td className="py-3 px-3 hidden sm:table-cell text-slate-500">
                          {formatDateDDMMYYYY(rq.created_at)}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                              rq.status === 'approved'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : rq.status === 'rejected'
                                  ? 'bg-rose-50 text-rose-700 border-rose-200'
                                  : 'bg-amber-50 text-amber-700 border-amber-200'
                            }`}
                          >
                            {rq.status}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-right">
                          {rq.status === 'pending' ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setActionNote('');
                                  setConfirmAction({
                                    kind: 'approve_upgrade',
                                    targetId: rq.id,
                                    title: `Approve Upgrade for ${rq.full_name || rq.email}`,
                                    description: `Atomically promote user from ${LAB_ROLE_LABELS[rq.existing_role]} to ${LAB_ROLE_LABELS[rq.requested_role]}?`,
                                    tone: 'emerald',
                                  });
                                }}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px]"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setActionNote('');
                                  setConfirmAction({
                                    kind: 'reject_upgrade',
                                    targetId: rq.id,
                                    title: `Reject Upgrade for ${rq.full_name || rq.email}`,
                                    description: `Reject request to upgrade to ${LAB_ROLE_LABELS[rq.requested_role]}?`,
                                    tone: 'rose',
                                  });
                                }}
                                className="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold text-[11px]"
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">
                              {rq.reviewed_by_name ? `By ${rq.reviewed_by_name}` : 'Processed'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Account Request Details Modal */}
      {selectedRequest && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Account Request Details</h3>
              <button
                type="button"
                onClick={() => setSelectedRequest(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-slate-700">
              <div className="grid grid-cols-2 gap-3">
                <div><span className="text-slate-400 block">Applicant</span><strong>{selectedRequest.full_name}</strong></div>
                <div><span className="text-slate-400 block">Work Email</span><span className="font-mono">{selectedRequest.work_email}</span></div>
                <div><span className="text-slate-400 block">Company / Plant</span>{selectedRequest.company_name} — {selectedRequest.plant_name}</div>
                <div><span className="text-slate-400 block">Designation</span>{selectedRequest.designation}</div>
                <div><span className="text-slate-400 block">Phone</span>{selectedRequest.phone}</div>
                <div><span className="text-slate-400 block">Location</span>{selectedRequest.city}, {selectedRequest.state}</div>
              </div>
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Reason for Requesting Access</span>
                {selectedRequest.reason}
              </div>
              {selectedRequest.admin_notes && (
                <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl">
                  <span className="text-[10px] font-bold uppercase text-blue-600 block mb-1">Administrator Notes</span>
                  {selectedRequest.admin_notes}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* User Details & History Modal */}
      {selectedUserDetail && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">User Account Details</h3>
              <button
                type="button"
                onClick={() => setSelectedUserDetail(null)}
                className="p-1 text-slate-400 hover:text-slate-600 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-2 gap-3 p-3.5 bg-slate-50 rounded-xl border border-slate-200">
                <div>
                  <span className="text-slate-400 block">Name</span>
                  <div className="flex items-center gap-2">
                    <strong>{formatDisplayFullName(selectedUserDetail.user.fullName)}</strong>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingFullNameUser({
                          id: selectedUserDetail.user.id,
                          email: selectedUserDetail.user.email,
                          fullName: selectedUserDetail.user.fullName,
                          role: selectedUserDetail.user.role,
                          isActive: selectedUserDetail.user.isActive,
                          pendingActivation: selectedUserDetail.user.pendingActivation,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-blue-200 bg-blue-50 text-[10px] font-semibold text-blue-700 hover:bg-blue-100 cursor-pointer"
                      title="Edit Full Name"
                    >
                      <Pencil className="w-3 h-3" />
                      Edit Full Name
                    </button>
                  </div>
                </div>
                <div><span className="text-slate-400 block">Email</span><span className="font-mono">{selectedUserDetail.user.email}</span></div>
                <div><span className="text-slate-400 block">Assigned Role</span><strong>{LAB_ROLE_LABELS[selectedUserDetail.user.role]}</strong></div>
                <div><span className="text-slate-400 block">Status</span><strong>{selectedUserDetail.user.isActive ? 'Active' : 'Inactive'}</strong></div>
              </div>
              <div>
                <h4 className="text-[11px] font-bold uppercase text-slate-500 mb-2">Administrative Action History</h4>
                {selectedUserDetail.history.length === 0 ? (
                  <p className="text-slate-400">No administrative audit events recorded yet.</p>
                ) : (
                  <div className="space-y-2">
                    {selectedUserDetail.history.map((h) => (
                      <div key={h.id} className="p-2.5 rounded-xl border border-slate-200 bg-white">
                        <div className="flex justify-between font-semibold text-slate-800">
                          <span>{h.action}</span>
                          <span className="text-slate-400 font-normal">{formatDateDDMMYYYY(h.created_at)}</span>
                        </div>
                        <div className="text-slate-600 mt-0.5">{h.reason}</div>
                        <div className="text-[10px] text-slate-400 mt-0.5">By: {h.changed_by_name}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {showCreateUserModal && (
        <CreateUserAccountModal
          companyName={user?.companyName}
          plantName={user?.plantName}
          onClose={() => setShowCreateUserModal(false)}
          onCreated={() => {
            setShowCreateUserModal(false);
            loadUsers(true);
            broadcastWorkflowSync('admin');
          }}
        />
      )}

      {editingFullNameUser && (
        <UpdateUserFullNameModal
          user={editingFullNameUser}
          onClose={() => setEditingFullNameUser(null)}
          onUpdated={async (updatedUserId, newFullName) => {
            setEditingFullNameUser(null);
            setUsers((prev) =>
              prev.map((row) => (row.id === updatedUserId ? { ...row, fullName: newFullName } : row))
            );
            setSelectedUserDetail((prev) =>
              prev && prev.user.id === updatedUserId
                ? { ...prev, user: { ...prev.user, fullName: newFullName } }
                : prev
            );
            if (updatedUserId === currentUserId && updateProfile) {
              await updateProfile({ fullName: newFullName }).catch(() => {});
            }
            loadUsers(true);
            broadcastWorkflowSync('admin');
            broadcastWorkflowSync('approvals');
            broadcastWorkflowSync('requests');
          }}
        />
      )}

      {/* Confirmation Dialog */}
      {confirmAction && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-5 space-y-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">{confirmAction.title}</h3>
                <p className="text-xs text-slate-600 mt-1">{confirmAction.description}</p>
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Optional Remarks / Reason
              </label>
              <textarea
                rows={2}
                value={actionNote}
                onChange={(e) => setActionNote(e.target.value)}
                placeholder="Enter administrative note (optional)..."
                className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmAction(null)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={executeConfirmedAction}
                className={`px-4 py-2 text-xs font-bold text-white rounded-xl disabled:opacity-50 ${
                  confirmAction.tone === 'emerald'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : confirmAction.tone === 'rose'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {busy ? 'Processing...' : 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

