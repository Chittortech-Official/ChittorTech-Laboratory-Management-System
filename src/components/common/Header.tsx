'use client';

import React, { useState, useRef, useEffect } from 'react';
import Image from 'next/image';
import { 
  LogOut, User, ShieldCheck, Building2, ChevronDown, 
  Copy, Check, Settings, Mail, Database, Edit3, 
  Sparkles, Award, Shield, X, RefreshCw, CheckCircle2, LifeBuoy, ArrowUpRight, AlertCircle
} from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useConfirmationModal } from '@/contexts/ConfirmationModalContext';
import { getRolePermissions } from '@/lib/auth/permissions';
import { broadcastWorkflowSync } from '@/lib/realtime/workflowSync';
import { LAB_ROLE_LABELS, normalizeLabRole } from '@/lib/auth/roleStore';
import { formatDisplayFullName } from '@/lib/auth/userNameHelper';
import { LiveIstClockPill } from './LiveIstClockPill';

interface HeaderProps {
  onLogout?: () => void;
  onOpenSettings?: () => void;
  onOpenSupport?: () => void;
  showEntryMode?: boolean;
  entryMode?: 'daily_sheet' | 'single_sample';
  onEntryModeChange?: (mode: 'daily_sheet' | 'single_sample') => void;
}

export const Header: React.FC<HeaderProps> = ({
  onLogout,
  onOpenSettings,
  onOpenSupport,
  showEntryMode,
  entryMode,
  onEntryModeChange,
}) => {
  const { user, logout, isConfigured, updateProfile } = useAuth();
  const perms = getRolePermissions(user?.role);
  const { showSuccess, showError } = useConfirmationModal();
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  // Edit Profile Modal State
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editFullName, setEditFullName] = useState('');
  const [editDesignation, setEditDesignation] = useState('');
  const [editPlantName, setEditPlantName] = useState('');
  const [editCompanyName, setEditCompanyName] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);

  // Role Upgrade Request Modal State
  const normalizedRole = normalizeLabRole(user?.role);
  const canRequestRoleUpgrade = normalizedRole === 'tester' || normalizedRole === 'technical_manager';
  const nextUpgradeRole = normalizedRole === 'tester' ? 'technical_manager' : normalizedRole === 'technical_manager' ? 'qa_manager' : null;
  const [isRoleUpgradeOpen, setIsRoleUpgradeOpen] = useState(false);
  const [upgradeLoading, setUpgradeLoading] = useState(false);
  const [upgradeSubmitting, setUpgradeSubmitting] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState('');
  const [upgradeError, setUpgradeError] = useState<string | null>(null);
  const [upgradeSubmitted, setUpgradeSubmitted] = useState(false);
  const [hasPendingUpgrade, setHasPendingUpgrade] = useState(false);
  const [latestUpgrade, setLatestUpgrade] = useState<{
    id: string;
    existing_role: string;
    requested_role: string;
    reason: string;
    status: 'pending' | 'approved' | 'rejected';
    review_note?: string | null;
    created_at: string;
  } | null>(null);

  const handleOpenRoleUpgrade = async () => {
    if (!canRequestRoleUpgrade) return;
    setIsProfileOpen(false);
    setUpgradeError(null);
    setUpgradeSubmitted(false);
    setUpgradeReason('');
    setIsRoleUpgradeOpen(true);
    setUpgradeLoading(true);
    try {
      const res = await fetch('/api/role-upgrade-requests', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && data.success) {
        setHasPendingUpgrade(Boolean(data.hasPending));
        setLatestUpgrade(data.latestRequest || null);
      }
    } catch {
      // Non-fatal; modal still shows form
    } finally {
      setUpgradeLoading(false);
    }
  };

  const handleSubmitRoleUpgrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRequestRoleUpgrade || !nextUpgradeRole || hasPendingUpgrade) return;
    setUpgradeError(null);

    const trimmed = upgradeReason.trim();
    if (trimmed.length < 10) {
      setUpgradeError('Please enter at least 10 characters explaining your reason for the role upgrade.');
      return;
    }

    setUpgradeSubmitting(true);
    try {
      const res = await fetch('/api/role-upgrade-requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestedRole: nextUpgradeRole, reason: trimmed }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setUpgradeError(data.error || 'Failed to submit role upgrade request.');
        return;
      }
      setHasPendingUpgrade(true);
      setLatestUpgrade(data.request || null);
      setUpgradeSubmitted(true);
      broadcastWorkflowSync('admin');
    } catch {
      setUpgradeError('Network error while submitting your role upgrade request.');
    } finally {
      setUpgradeSubmitting(false);
    }
  };

  // Open Edit Profile Modal with current values
  const handleOpenEdit = () => {
    if (!perms.editProfile) return;
    setEditFullName(user?.fullName || (user?.email ? user.email.split('@')[0] : 'QA Chemist'));
    setEditDesignation(user?.designation || 'Quality Assurance Specialist');
    setEditPlantName(user?.plantName || 'ChittorTech Plant');
    setEditCompanyName(user?.companyName || 'ChittorTech');
    setSaveSuccess(false);
    setIsProfileOpen(false);
    setIsEditingProfile(true);
  };

  // Save Profile Changes
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!perms.editProfile) return;
    setIsSaving(true);
    try {
      await updateProfile({
        fullName: editFullName.trim(),
        designation: editDesignation.trim(),
        plantName: editPlantName.trim(),
        companyName: editCompanyName.trim(),
      });
      setIsSaving(false);
      setSaveSuccess(true);
      showSuccess({
        type: 'profile',
        title: 'Profile Updated',
        message: 'Your profile has been successfully updated.',
        description: `${editFullName.trim()} • ${editPlantName.trim()}`,
      });
      setTimeout(() => {
        setIsEditingProfile(false);
        setSaveSuccess(false);
      }, 900);
    } catch (err: any) {
      setIsSaving(false);
      showError({
        title: 'Profile Update Failed',
        message: err?.message || 'Failed to update profile details.',
      });
    }
  };

  const handleSignOut = async () => {
    setIsProfileOpen(false);
    if (onLogout) {
      onLogout();
    } else {
      await logout();
    }
  };

  const handleCopyEmail = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!user?.email) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(user.email);
      }
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 2000);
    } catch (err) {
      console.warn('Clipboard write notice:', err);
    }
  };

  // Click outside to close dropdown
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setIsProfileOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsProfileOpen(false);
      }
    };

    if (isProfileOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleEscape);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isProfileOpen]);

  // Derived user display details
  const displayName = formatDisplayFullName(user?.fullName);
  const userInitials = displayName
    .split(' ')
    .filter(Boolean)
    .map((n) => n[0])
    .join('')
    .substring(0, 2)
    .toUpperCase() || 'QA';

  const plantName = user?.plantName || 'ChittorTech Plant';
  const roleLabelMap: Record<string, string> = {
    tester: 'Tester',
    technical_manager: 'Technical Manager',
    qa_manager: 'QA Manager (Administrator)',
  };
  const roleName = roleLabelMap[String(user?.role || '').toLowerCase()] || 'Tester';
  const companyName = user?.companyName || 'ChittorTech';

  return (
    <>
      <header className="sticky top-0 z-40 w-full border-b border-[#E2E8F0] bg-[#FFFFFF] shadow-2xs">
        <div className="flex h-16 w-full items-center justify-between px-3 sm:px-5 lg:px-6">
          {/* ChittorTech QA Branding */}
          <div className="flex items-center gap-3">
            <div className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-1.5 shadow-2xs">
              <Image
                src="/assets/images/ct-logo.png"
                alt="ChittorTech Logo"
                width={34}
                height={34}
                className="object-contain"
              />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="font-heading text-base font-extrabold tracking-tight text-[#334155]">
                  Chittor<span className="text-[#2563EB]">Tech</span>
                </span>
                <span className="rounded-md bg-[#EAF3FF] border border-[#D6E8FF] px-1.5 py-0.5 text-[9px] font-bold text-[#2563EB] uppercase tracking-wider">
                  QA LMS
                </span>
              </div>
              <p className="text-[11px] font-medium text-[#64748B] leading-none">
                QA Laboratory Management System
              </p>
            </div>
          </div>

          {/* User Info & Actions */}
          <div className="flex items-center gap-2.5 sm:gap-3">
            {/* Contact Support Button */}
            {onOpenSupport && perms.contactSupport && (
              <button
                type="button"
                onClick={onOpenSupport}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D6E8FF] bg-[#EAF3FF] px-3 py-1.5 text-xs font-semibold text-[#2563EB] hover:bg-[#D6E8FF] transition-colors"
                title="Contact ChittorTech Support or Report a Bug"
              >
                <LifeBuoy className="h-3.5 w-3.5" />
                <span>Contact Support</span>
              </button>
            )}

            {/* Data Entry Mode Switcher (shown in New Entry tab next to Live Date & Time) */}
            {showEntryMode && entryMode && onEntryModeChange && (
              <div className="hidden md:inline-flex items-center gap-1.5 bg-[#F8FAFC] p-1 rounded-xl border border-[#E2E8F0]">
                <span className="text-[11px] font-bold text-[#475569] pl-2 pr-1 whitespace-nowrap">
                  Data Entry Mode
                </span>
                <button
                  type="button"
                  onClick={() => onEntryModeChange('daily_sheet')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all ${
                    entryMode === 'daily_sheet'
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                  }`}
                >
                  Daily Excel Sheet (19 Categories)
                </button>
                <button
                  type="button"
                  onClick={() => onEntryModeChange('single_sample')}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all ${
                    entryMode === 'single_sample'
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                  }`}
                >
                  Single Sample Entry
                </button>
              </div>
            )}

            {/* Live IST Clock (HH:MM:SS + Date) Pill */}
            <div className="hidden sm:flex">
              <LiveIstClockPill />
            </div>

            {/* ENTERPRISE PROFILE TRIGGER & DROPDOWN (Settings is accessible inside) */}
            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => setIsProfileOpen((prev) => !prev)}
                aria-expanded={isProfileOpen}
                className={`flex items-center gap-2.5 p-1.5 sm:px-3 sm:py-1.5 rounded-xl border transition-all ${
                  isProfileOpen
                    ? 'bg-[#EAF3FF] border-[#3B82F6] ring-2 ring-[#3B82F6]/20'
                    : 'bg-[#FFFFFF] border-[#E2E8F0] hover:border-[#CBD5E1] hover:bg-[#F5F8FC]'
                }`}
              >
                {/* Avatar Circle */}
                <div className="relative flex h-8 w-8 items-center justify-center rounded-lg bg-[#3B82F6] text-white font-extrabold text-xs shadow-2xs shrink-0">
                  <span>{userInitials}</span>
                  <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-[#15803D] ring-2 ring-white" />
                </div>

                {/* Name & Plant snippet (desktop) */}
                <div className="hidden md:block text-left">
                  <p className="text-xs font-bold text-[#334155] leading-tight truncate max-w-[220px]">
                    {displayName}
                  </p>
                  <p className="text-[10px] text-[#64748B] leading-tight flex items-center gap-1 truncate max-w-[220px]">
                    <Building2 className="h-2.5 w-2.5 text-[#0F9D92] shrink-0" />
                    <span className="truncate">{plantName}</span>
                  </p>
                </div>

                <ChevronDown className={`h-4 w-4 text-[#64748B] transition-transform duration-200 ${
                  isProfileOpen ? 'rotate-180 text-blue-600' : ''
                }`} />
              </button>

              {/* BIG TECH CORPORATE PROFILE FLYOUT MENU */}
              {isProfileOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-2xl z-50 animate-in fade-in zoom-in-95 duration-150">
                  {/* 1. Header Profile Banner */}
                  <div className="flex items-start gap-3.5 pb-4 border-b border-slate-100">
                    {/* Big Branded Avatar Circle */}
                    <div className="relative flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-blue-600 bg-gradient-to-br from-blue-600 via-blue-700 to-indigo-800 text-white font-extrabold text-xl shadow-md ring-4 ring-blue-50">
                      <span>{userInitials}</span>
                      <div className="absolute -bottom-1 -right-1 p-0.5 rounded-full bg-white shadow-xs">
                        <div className="w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white flex items-center justify-center">
                          <Check className="w-2 h-2 text-white stroke-[3]" />
                        </div>
                      </div>
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h4 className="text-sm font-bold text-slate-900 truncate">
                          {displayName}
                        </h4>
                        <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[9px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                          <ShieldCheck className="w-3 h-3" />
                          VERIFIED
                        </span>
                      </div>

                      {/* Email with copy button */}
                      <div className="flex items-center gap-1.5 mt-1">
                        <p className="text-xs text-slate-500 font-mono truncate" title={user?.email}>
                          {user?.email || '—'}
                        </p>
                        <button
                          onClick={handleCopyEmail}
                          title="Copy email address"
                          className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-md transition-colors"
                        >
                          {copiedEmail ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>

                      <div className="text-[11px] font-semibold text-slate-600 mt-0.5">
                        {roleName}
                      </div>
                    </div>
                  </div>

                  {/* 2. Facility & Company Overview */}
                  <div className="py-3.5 space-y-2 border-b border-slate-100">
                    <div className="flex items-center justify-between text-xs p-2 rounded-xl bg-slate-50/80 border border-slate-100">
                      <span className="text-slate-500 flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5 text-blue-600" />
                        Facility / Plant
                      </span>
                      <span className="font-semibold text-slate-800 text-right truncate max-w-[160px]">
                        {plantName}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs p-2 rounded-xl bg-slate-50/80 border border-slate-100">
                      <span className="text-slate-500 flex items-center gap-1.5">
                        <Award className="w-3.5 h-3.5 text-amber-600" />
                        Organization
                      </span>
                      <span className="font-semibold text-slate-800 text-right truncate max-w-[160px]">
                        {companyName}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs p-2 rounded-xl bg-slate-50/80 border border-slate-100">
                      <span className="text-slate-500 flex items-center gap-1.5">
                        <Database className="w-3.5 h-3.5 text-emerald-600" />
                        Cloud Node
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-emerald-700">
                        Supabase PostgreSQL Active
                      </span>
                    </div>
                  </div>

                  {/* 3. Security & Compliance Protocol */}
                  <div className="py-2.5 text-[11px] text-slate-500 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 text-slate-400" />
                      Security Protocol
                    </span>
                    <span className="text-slate-700 font-medium">
                      ISO / ASTM / BIS Audit Ready
                    </span>
                  </div>

                  {/* 4. Action Buttons (Edit Profile + Settings + Sign Out) */}
                  <div className="pt-2 space-y-2">
                    {onOpenSupport && perms.contactSupport && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsProfileOpen(false);
                          onOpenSupport();
                        }}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-[#2563EB] bg-[#EAF3FF] hover:bg-[#D6E8FF] rounded-xl border border-[#D6E8FF] transition-colors"
                      >
                        <LifeBuoy className="w-3.5 h-3.5" />
                        Contact Support &amp; Report Bug
                      </button>
                    )}

                    {perms.editProfile && (
                      <button
                        type="button"
                        onClick={handleOpenEdit}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-xl border border-blue-200/80 transition-colors"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Edit Profile & Facility Info
                      </button>
                    )}

                    {onOpenSettings && perms.settings && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsProfileOpen(false);
                          onOpenSettings();
                        }}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold text-slate-700 bg-slate-50 hover:bg-slate-100 rounded-xl border border-slate-200 transition-colors"
                      >
                        <Settings className="w-3.5 h-3.5 text-slate-500" />
                        Account & Laboratory Node Settings
                      </button>
                    )}

                    {canRequestRoleUpgrade && (
                      <button
                        type="button"
                        onClick={handleOpenRoleUpgrade}
                        className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-xl border border-indigo-200/80 transition-colors"
                      >
                        <ArrowUpRight className="w-3.5 h-3.5" />
                        Request Role Upgrade
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="w-full flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-xl border border-rose-200/80 transition-colors"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign Out of System
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* EDIT PROFILE MODAL */}
      {isEditingProfile && perms.editProfile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md max-h-[90vh] flex flex-col my-auto overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="shrink-0 flex items-center justify-between px-6 py-4 border-b border-slate-100 bg-slate-50/60">
              <div className="flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-blue-50 text-blue-600">
                  <Edit3 className="w-4 h-4" />
                </span>
                <h3 className="text-base font-bold text-slate-900">Edit Profile & Facility</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsEditingProfile(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSaveProfile} className="flex-1 overflow-y-auto p-6 space-y-4">
              {saveSuccess && (
                <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Profile updated successfully!</span>
                </div>
              )}

              {/* Full Name */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Full Name / Operator *
                </label>
                <input
                  type="text"
                  required
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  placeholder="e.g. Kush Sharma"
                  className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-800 font-medium"
                />
              </div>

              {/* Designation / Role */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Designation / Role Title
                </label>
                <input
                  type="text"
                  value={editDesignation}
                  onChange={(e) => setEditDesignation(e.target.value)}
                  placeholder="e.g. Quality Assurance Chemist / Lab Incharge"
                  className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-800 font-medium"
                />
              </div>

              {/* Plant / Facility Name */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Assigned Plant / Facility Name
                </label>
                <input
                  type="text"
                  value={editPlantName}
                  onChange={(e) => setEditPlantName(e.target.value)}
                  placeholder="e.g. Main QA Lab - Ball Mill Circuit"
                  className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-800 font-medium"
                />
              </div>

              {/* Company / Organization Name */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Company / Organization Name
                </label>
                <input
                  type="text"
                  value={editCompanyName}
                  onChange={(e) => setEditCompanyName(e.target.value)}
                  placeholder="e.g. ChittorTech Materials Ltd"
                  className="w-full px-3.5 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 text-slate-800 font-medium"
                />
              </div>

              {/* Read-only email notice */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-[11px] text-slate-500">
                <span className="font-semibold text-slate-700">Work Email:</span> {user?.email} (managed via Supabase Auth)
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsEditingProfile(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors disabled:opacity-50"
                >
                  {isSaving ? (
                    <>
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    'Save Profile'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* REQUEST ROLE UPGRADE MODAL */}
      {isRoleUpgradeOpen && canRequestRoleUpgrade && nextUpgradeRole && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-indigo-50 text-indigo-600 border border-indigo-200">
                  <ArrowUpRight className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Request Role Upgrade</h3>
                  <p className="text-[11px] text-slate-500">QA Manager authorization required</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsRoleUpgradeOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 hover:bg-slate-200/60 rounded-lg transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {upgradeSubmitted ? (
              <div className="p-6 text-center space-y-4">
                <div className="mx-auto w-14 h-14 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 animate-in zoom-in-75 duration-200">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm font-bold text-slate-900">
                    Role Upgrade Request Submitted Successfully
                  </h4>
                  <p className="text-xs text-slate-600">
                    Your request has been forwarded to the QA Manager for review.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsRoleUpgradeOpen(false)}
                  className="w-full px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors"
                >
                  Close
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmitRoleUpgrade} className="p-6 space-y-4">
                {upgradeLoading ? (
                  <div className="py-3 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin text-blue-600" />
                    Checking request status...
                  </div>
                ) : latestUpgrade && (
                  <div className={`p-3 rounded-xl border text-xs space-y-1 ${
                    latestUpgrade.status === 'pending'
                      ? 'bg-amber-50 border-amber-200 text-amber-900'
                      : latestUpgrade.status === 'approved'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}>
                    <div className="flex items-center justify-between font-bold">
                      <span>Latest Request Status</span>
                      <span className="uppercase text-[10px] px-2 py-0.5 rounded-full bg-white/80 border border-current">
                        {latestUpgrade.status}
                      </span>
                    </div>
                    <p className="text-[11px]">
                      {LAB_ROLE_LABELS[normalizeLabRole(latestUpgrade.existing_role)]} → {LAB_ROLE_LABELS[normalizeLabRole(latestUpgrade.requested_role)]}
                    </p>
                    {latestUpgrade.review_note && (
                      <p className="text-[11px] italic">QA Manager Note: {latestUpgrade.review_note}</p>
                    )}
                  </div>
                )}

                {upgradeError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{upgradeError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Full Name</label>
                    <input
                      type="text"
                      value={displayName}
                      readOnly
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-700 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Registered Email</label>
                    <input
                      type="text"
                      value={user?.email || ''}
                      readOnly
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-700 font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Current Role</label>
                    <input
                      type="text"
                      value={LAB_ROLE_LABELS[normalizedRole]}
                      readOnly
                      className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-700 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 uppercase mb-1">Requested Role</label>
                    <input
                      type="text"
                      value={LAB_ROLE_LABELS[nextUpgradeRole]}
                      readOnly
                      className="w-full px-3 py-2 text-xs bg-indigo-50/70 border border-indigo-200 rounded-xl text-indigo-800 font-bold"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Reason for Role Upgrade <span className="text-rose-600">*</span>
                  </label>
                  <textarea
                    rows={3}
                    value={upgradeReason}
                    onChange={(e) => setUpgradeReason(e.target.value)}
                    disabled={hasPendingUpgrade}
                    required
                    placeholder={
                      hasPendingUpgrade
                        ? 'A pending request is already under QA Manager review.'
                        : 'Explain your laboratory responsibilities and justification for this role upgrade...'
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 disabled:bg-slate-50 disabled:text-slate-400"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsRoleUpgradeOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={upgradeSubmitting || hasPendingUpgrade || upgradeLoading}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition-colors disabled:opacity-50"
                  >
                    {upgradeSubmitting ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        Submitting...
                      </>
                    ) : (
                      'Submit Request'
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  );
};
