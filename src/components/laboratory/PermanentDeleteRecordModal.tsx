'use client';

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { LaboratoryRecord } from '@/types';
import { WORKFLOW_STATUS_META, normalizeWorkflowStatus } from '@/lib/laboratory/approvalWorkflow';
import { formatDateDDMMYYYY } from '@/lib/laboratory/exportService';
import { formatDisplayFullName } from '@/lib/auth/userNameHelper';

interface PermanentDeleteRecordModalProps {
  record: LaboratoryRecord;
  onClose: () => void;
  onDeleted: (deletedId: string) => void;
}

type ModalStage = 'level1' | 'level2' | 'level3' | 'success';

export function PermanentDeleteRecordModal({
  record,
  onClose,
  onDeleted,
}: PermanentDeleteRecordModalProps) {
  const [stage, setStage] = useState<ModalStage>('level1');
  const [reason, setReason] = useState('');
  const [confirmText, setConfirmText] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [authorizationToken, setAuthorizationToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [authExpiredError, setAuthExpiredError] = useState(false);

  const successBoxRef = useRef<HTMLDivElement | null>(null);
  const circleRef = useRef<HTMLDivElement | null>(null);
  const checkPathRef = useRef<SVGPathElement | null>(null);

  const wfStatus = normalizeWorkflowStatus(record);
  const statusMeta = WORKFLOW_STATUS_META[wfStatus];
  const isReasonValid = reason.trim().length >= 3;
  const isLevel2Ready =
    confirmText.trim() === 'DELETE' && password.length > 0 && acknowledged && !submitting;

  useEffect(() => {
    if (stage !== 'success') return;
    if (successBoxRef.current) {
      gsap.fromTo(
        successBoxRef.current,
        { opacity: 0, scale: 0.94, y: 12 },
        { opacity: 1, scale: 1, y: 0, duration: 0.3, ease: 'power3.out' }
      );
    }
    if (circleRef.current) {
      gsap.fromTo(
        circleRef.current,
        { scale: 0.4, opacity: 0 },
        { scale: 1, opacity: 1, duration: 0.4, ease: 'back.out(1.8)' }
      );
    }
    if (checkPathRef.current) {
      const length = checkPathRef.current.getTotalLength();
      gsap.set(checkPathRef.current, { strokeDasharray: length, strokeDashoffset: length });
      gsap.to(checkPathRef.current, {
        strokeDashoffset: 0,
        duration: 0.45,
        delay: 0.18,
        ease: 'power2.out',
      });
    }
  }, [stage]);

  // Level 2: Verify password & obtain short-lived single-use authorization token (NO deletion yet)
  const handleVerifyPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLevel2Ready) return;

    setSubmitting(true);
    setError(null);
    setPasswordError(null);

    try {
      const res = await fetch(`/api/approvals/${encodeURIComponent(record.id)}/permanent-delete/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: reason.trim(),
          confirmText: confirmText.trim(),
          password,
          acknowledged,
        }),
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok || !json.success || !json.authorizationToken) {
        if (json.code === 'INVALID_REAUTH_PASSWORD') {
          setPassword('');
          setPasswordError(
            json.error || 'Incorrect password. Please enter your current QA Manager password and try again.'
          );
          return;
        }
        if (json.code === 'REAUTH_RATE_LIMITED') {
          setPassword('');
          setError(
            json.error || 'Too many incorrect verification attempts. Please try again after 5 minutes.'
          );
          return;
        }
        setError(json.error || 'Unable to verify your password. Please try again.');
        return;
      }

      // Clear sensitive password from memory and proceed to Level 3
      setPassword('');
      setAuthorizationToken(String(json.authorizationToken));
      setAuthExpiredError(false);
      setStage('level3');
    } catch {
      setError('Unable to complete verification. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  // Level 3: Final confirmation -> execute atomic permanent deletion
  const handleExecutePermanentDelete = async () => {
    if (!authorizationToken || submitting) return;

    setSubmitting(true);
    setError(null);
    setAuthExpiredError(false);

    try {
      const res = await fetch(`/api/approvals/${encodeURIComponent(record.id)}/permanent-delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          authorizationToken,
          reason: reason.trim(),
        }),
      });
      const json = await res.json().catch(() => ({}));

      if (!res.ok || !json.success) {
        if (json.code === 'REAUTH_AUTHORIZATION_EXPIRED') {
          setAuthorizationToken(null);
          setAuthExpiredError(true);
          setError(
            json.error || 'Your deletion authorization has expired. Please verify your password again.'
          );
          return;
        }
        setError(
          json.error || 'Unable to complete permanent deletion. Please contact your system administrator.'
        );
        return;
      }

      setAuthorizationToken(null);
      setStage('success');
    } catch {
      setError('Unable to complete permanent deletion. Please contact your system administrator.');
    } finally {
      setSubmitting(false);
    }
  };

  if (stage === 'success') {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
        <div
          ref={successBoxRef}
          className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 text-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="perm-delete-success-title"
        >
          <div
            ref={circleRef}
            className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-emerald-50 border-2 border-emerald-500"
          >
            <svg className="h-8 w-8 text-emerald-600" viewBox="0 0 24 24" fill="none">
              <path
                ref={checkPathRef}
                d="M5 13l4 4L19 7"
                stroke="currentColor"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <h3 id="perm-delete-success-title" className="text-lg font-bold text-slate-900">
            Record Permanently Deleted
          </h3>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            The laboratory record has been permanently removed from all applicable operational modules.
          </p>
          <div className="mt-4 rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">
              {record.application_ref || record.sample_id}
            </span>{' '}
            · {record.category}
          </div>
          <button
            type="button"
            onClick={() => onDeleted(record.id)}
            className="mt-5 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
          >
            <Check className="w-4 h-4" />
            Done
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div
        className="w-full max-w-xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="perm-delete-modal-title"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-red-100 bg-red-50/70">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-100 text-red-700">
              {stage === 'level1' ? (
                <Trash2 className="w-5 h-5" />
              ) : stage === 'level2' ? (
                <Lock className="w-5 h-5" />
              ) : (
                <ShieldAlert className="w-5 h-5" />
              )}
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-red-700">
                {stage === 'level1'
                  ? 'Level 1 of 3 — Review Record'
                  : stage === 'level2'
                    ? 'Level 2 of 3 — Password Verification'
                    : 'Level 3 of 3 — Final Authorization'}
              </p>
              <h3 id="perm-delete-modal-title" className="text-base font-bold text-slate-900">
                {stage === 'level1'
                  ? 'Permanently Delete Record'
                  : stage === 'level2'
                    ? 'Verify QA Manager Identity'
                    : 'Final Confirmation — Permanent Record Deletion'}
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-white/80 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* LEVEL 1: REVIEW RECORD */}
        {stage === 'level1' && (
          <div className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Application Reference Number
                </p>
                <p className="mt-0.5 font-mono font-bold text-slate-900">
                  {record.application_ref || record.sample_id || record.id}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Sample Name
                </p>
                <p className="mt-0.5 font-semibold text-slate-900">{record.sample_id || '—'}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Laboratory Category
                </p>
                <p className="mt-0.5 font-semibold text-slate-900">{record.category || '—'}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Test Date and Shift
                </p>
                <p className="mt-0.5 font-semibold text-slate-900">
                  {record.test_date ? formatDateDDMMYYYY(record.test_date) : '—'} · {record.shift || 'General'}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Submitted By
                </p>
                <p className="mt-0.5 font-semibold text-slate-900">
                  {formatDisplayFullName(record.submitted_by_name)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Technical Reviewer
                </p>
                <p className="mt-0.5 font-semibold text-slate-900">
                  {record.tech_reviewed_by_name
                    ? formatDisplayFullName(record.tech_reviewed_by_name)
                    : 'Not Assigned'}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Current Approval Status
                </p>
                <span
                  className={`mt-1 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusMeta.badgeClass}`}
                >
                  {statusMeta.label}
                </span>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Current Revision Number
                </p>
                <p className="mt-0.5 font-semibold text-slate-900">
                  Revision {record.revision_number ?? 1}
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1.5">
                Reason for Permanent Deletion <span className="text-red-600">*</span>
              </label>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                maxLength={500}
                placeholder="Enter the compliance or administrative reason for permanently deleting this record..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-100"
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Minimum 3 characters required. This reason is recorded in the administrative audit log.
              </p>
            </div>

            <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 flex items-start gap-2.5 text-xs text-red-900 leading-relaxed">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <p>
                This action will permanently remove this laboratory record and its associated operational data from the
                system. The record will no longer be available to the Tester, Technical Manager, QA Manager, or reporting
                modules. This action cannot be undone through the application.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!isReasonValid}
                onClick={() => {
                  setError(null);
                  setPasswordError(null);
                  setStage('level2');
                }}
                className="px-4 py-2 rounded-xl bg-red-600 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                Continue to Authorization
              </button>
            </div>
          </div>
        )}

        {/* LEVEL 2: PASSWORD VERIFICATION (NO DELETION YET) */}
        {stage === 'level2' && (
          <form onSubmit={handleVerifyPassword} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
            <div className="rounded-xl border border-red-200 bg-red-50/70 px-4 py-3 text-xs text-red-900">
              Target Record:{' '}
              <span className="font-mono font-bold">{record.application_ref || record.sample_id}</span> ·{' '}
              <span className="font-semibold">{record.category}</span>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1.5">
                Type <span className="font-mono text-red-700">DELETE</span> to confirm{' '}
                <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="Type DELETE"
                autoComplete="off"
                className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono text-slate-900 placeholder:text-slate-400 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-100"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1.5">
                Re-enter QA Manager Password <span className="text-red-600">*</span>
              </label>
              <div className="relative">
                <Lock
                  className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 ${
                    passwordError ? 'text-red-500' : 'text-slate-400'
                  }`}
                />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (passwordError) setPasswordError(null);
                  }}
                  placeholder="Enter your current account password"
                  autoComplete="current-password"
                  className={`w-full rounded-xl border bg-white pl-10 pr-10 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
                    passwordError
                      ? 'border-red-500 focus:border-red-600 focus:ring-red-100'
                      : 'border-slate-300 focus:border-red-500 focus:ring-red-100'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {passwordError && (
                <p className="mt-1.5 text-xs font-semibold text-red-600">{passwordError}</p>
              )}
            </div>

            <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(e) => setAcknowledged(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
              />
              <span>
                I acknowledge that this permanent deletion cannot be reversed through the application and will remove
                the record from all operational and reporting modules.
              </span>
            </label>

            {error && (
              <div className="rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!isLevel2Ready}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                {submitting ? 'Verifying...' : 'Verify Password & Continue'}
              </button>
            </div>
          </form>
        )}

        {/* LEVEL 3: FINAL CONFIRMATION — PERMANENT RECORD DELETION */}
        {stage === 'level3' && (
          <div className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 flex items-center gap-2.5 text-xs font-semibold text-emerald-800">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>QA Manager Identity Successfully Verified</span>
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Application Reference Number
                </p>
                <p className="mt-0.5 font-mono font-bold text-slate-900">
                  {record.application_ref || record.sample_id || record.id}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Sample Name
                </p>
                <p className="mt-0.5 font-semibold text-slate-900">{record.sample_id || '—'}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Laboratory Category
                </p>
                <p className="mt-0.5 font-semibold text-slate-900">{record.category || '—'}</p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Test Date
                </p>
                <p className="mt-0.5 font-semibold text-slate-900">
                  {record.test_date ? formatDateDDMMYYYY(record.test_date) : '—'}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Current Approval Status
                </p>
                <span
                  className={`mt-1 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${statusMeta.badgeClass}`}
                >
                  {statusMeta.label}
                </span>
              </div>
              <div className="sm:col-span-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Deletion Reason
                </p>
                <p className="mt-0.5 text-slate-800 font-medium break-words">{reason.trim()}</p>
              </div>
            </div>

            <div className="rounded-xl border border-red-200 bg-red-50 p-3.5 flex items-start gap-2.5 text-xs text-red-900 leading-relaxed">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <p>
                You are about to permanently delete this laboratory record from all applicable operational modules.
                This action cannot be undone through the application. Are you sure you want to proceed?
              </p>
            </div>

            {error && (
              <div className="rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-800 space-y-2">
                <p>{error}</p>
                {authExpiredError && (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setAuthExpiredError(false);
                      setStage('level2');
                    }}
                    className="inline-flex items-center px-3 py-1 rounded-lg bg-white border border-red-200 text-red-700 hover:bg-red-100 text-xs font-semibold cursor-pointer"
                  >
                    Re-verify Password
                  </button>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting || !authorizationToken}
                onClick={handleExecutePermanentDelete}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                {submitting ? 'Deleting Permanently...' : 'Yes, Permanently Delete Record'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
