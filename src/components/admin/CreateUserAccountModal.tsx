'use client';

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { Building2, Check, Lock, Mail, ShieldCheck, UserPlus, X } from 'lucide-react';
import { DEFAULT_COMPANY_NAME, DEFAULT_PLANT_NAME, LAB_ROLE_LABELS } from '@/lib/auth/roleStore';
import { validateFullNameInput } from '@/lib/auth/userNameHelper';
import { LabRole } from '@/types';

interface CreateUserAccountModalProps {
  companyName?: string;
  plantName?: string;
  onClose: () => void;
  onCreated: () => void;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function CreateUserAccountModal({
  companyName = DEFAULT_COMPANY_NAME,
  plantName = DEFAULT_PLANT_NAME,
  onClose,
  onCreated,
}: CreateUserAccountModalProps) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<LabRole>('tester');
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    fullName: string;
    email: string;
    role: LabRole;
    emailSent: boolean;
    emailError?: string | null;
  } | null>(null);

  const successBoxRef = useRef<HTMLDivElement | null>(null);
  const circleRef = useRef<HTMLDivElement | null>(null);
  const checkPathRef = useRef<SVGPathElement | null>(null);

  const nameValidation = validateFullNameInput(fullName);
  const emailValid = EMAIL_REGEX.test(email.trim());
  const canSubmit = nameValidation.valid && emailValid && confirmed && !submitting;

  useEffect(() => {
    if (!createdResult) return;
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
  }, [createdResult]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;

    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: nameValidation.value,
          email: email.trim().toLowerCase(),
          role,
          companyName,
          plantName,
          confirmed: true,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setError(json.error || 'Failed to create user account.');
        return;
      }

      setCreatedResult({
        fullName: json.user?.fullName || nameValidation.value,
        email: json.user?.email || email.trim().toLowerCase(),
        role: (json.user?.role as LabRole) || role,
        emailSent: Boolean(json.emailSent),
        emailError: json.emailError || null,
      });
    } catch (err: any) {
      setError(err?.message || 'Network error while creating user account.');
    } finally {
      setSubmitting(false);
    }
  };

  if (createdResult) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
        <div
          ref={successBoxRef}
          className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 text-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-user-success-title"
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
          <h3 id="create-user-success-title" className="text-lg font-bold text-slate-900">
            Account Created &amp; Activated
          </h3>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            The employee account has been directly provisioned, auto-approved, and marked{' '}
            <strong className="text-emerald-700">ACTIVE</strong>.
          </p>
          <div className="mt-4 rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-left text-xs space-y-1.5">
            <div className="flex justify-between">
              <span className="text-slate-500">Full Name</span>
              <strong className="text-slate-900">{createdResult.fullName}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Email</span>
              <span className="font-mono text-slate-800">{createdResult.email}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Role</span>
              <strong className="text-blue-700">{LAB_ROLE_LABELS[createdResult.role]}</strong>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Notification</span>
              <span className={createdResult.emailSent ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                {createdResult.emailSent
                  ? 'Onboarding email sent'
                  : 'Account active (email delivery failed)'}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onCreated}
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
        className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-user-modal-title"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700 border border-blue-200">
              <UserPlus className="w-5 h-5" />
            </div>
            <div>
              <h3 id="create-user-modal-title" className="text-base font-bold text-slate-900">
                Create Employee Account
              </h3>
              <p className="text-[11px] text-slate-500">
                Direct QA Manager provisioning &amp; automatic activation
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-white rounded-lg cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1.5">
              Full Name <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                if (error) setError(null);
              }}
              maxLength={100}
              placeholder="e.g. Rajesh Kumar Sharma"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              autoFocus
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1.5">
              Email Address <span className="text-red-600">*</span>
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError(null);
                }}
                maxLength={254}
                placeholder="employee@plant.cementcorp.com"
                className="w-full rounded-xl border border-slate-300 bg-white pl-10 pr-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1.5">
              Employee Role <span className="text-red-600">*</span>
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as LabRole)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-800 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            >
              <option value="tester">Tester</option>
              <option value="technical_manager">Technical Manager</option>
              <option value="qa_manager">QA Manager</option>
            </select>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 flex items-center gap-1">
                <Building2 className="w-3.5 h-3.5" /> Organization
              </span>
              <strong className="text-slate-900 mt-0.5 block">{companyName}</strong>
            </div>
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 block">
                Plant / Laboratory Scope
              </span>
              <strong className="text-slate-900 mt-0.5 block">{plantName}</strong>
            </div>
          </div>

          <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3.5 flex items-start gap-2.5 text-xs text-blue-900">
            <Lock className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">Initial Password (Server-Generated)</p>
              <p className="text-[11px] text-blue-800 mt-0.5">
                A unique 16-character temporary password will be securely generated on the server, emailed to the
                employee, and enforced for mandatory replacement on first login.
              </p>
            </div>
          </div>

          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span>
              Confirm account creation: I authorize direct creation and immediate <strong>ACTIVE</strong> activation of
              this employee account under {plantName}.
            </span>
          </label>

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {submitting ? 'Creating Account...' : 'Create Account'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

