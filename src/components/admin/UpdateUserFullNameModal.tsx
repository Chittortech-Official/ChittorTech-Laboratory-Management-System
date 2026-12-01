'use client';

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { Check, Pencil, X } from 'lucide-react';
import { LAB_ROLE_LABELS } from '@/lib/auth/roleStore';
import { formatDisplayFullName, validateFullNameInput } from '@/lib/auth/userNameHelper';
import { LabRole } from '@/types';

export interface EditableFullNameUser {
  id: string;
  email: string;
  fullName: string;
  role: LabRole;
  isActive: boolean;
  pendingActivation?: boolean;
}

interface UpdateUserFullNameModalProps {
  user: EditableFullNameUser;
  onClose: () => void;
  onUpdated: (updatedUserId: string, newFullName: string) => void;
}

export function UpdateUserFullNameModal({
  user,
  onClose,
  onUpdated,
}: UpdateUserFullNameModalProps) {
  const [newFullName, setNewFullName] = useState(user.fullName?.trim() || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedName, setSavedName] = useState<string | null>(null);

  const successBoxRef = useRef<HTMLDivElement | null>(null);
  const circleRef = useRef<HTMLDivElement | null>(null);
  const checkPathRef = useRef<SVGPathElement | null>(null);

  const validation = validateFullNameInput(newFullName);
  const isUnchanged = validation.valid && validation.value === (user.fullName?.trim() || '');

  useEffect(() => {
    if (!savedName) return;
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
  }, [savedName]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateFullNameInput(newFullName);
    if (!check.valid) {
      setError(check.error || 'Please enter a valid full name.');
      return;
    }
    if (check.value === (user.fullName?.trim() || '')) {
      setError('New full name is identical to the current full name.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullName: check.value }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        setError(json.error || 'Failed to update user full name.');
        return;
      }
      setSavedName(json.user?.full_name || check.value);
    } catch (err: any) {
      setError(err?.message || 'Network error while updating user full name.');
    } finally {
      setSubmitting(false);
    }
  };

  if (savedName) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
        <div
          ref={successBoxRef}
          className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl p-6 text-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-name-updated-title"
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
          <h3 id="user-name-updated-title" className="text-lg font-bold text-slate-900">
            User Full Name Updated
          </h3>
          <p className="mt-2 text-sm text-slate-600 leading-relaxed">
            The user&apos;s full name has been successfully updated and synchronized across the applicable system modules.
          </p>
          <div className="mt-4 rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700">
            <span className="font-bold text-slate-900">{savedName}</span> ·{' '}
            <span className="font-mono text-slate-500">{user.email}</span>
          </div>
          <button
            type="button"
            onClick={() => onUpdated(user.id, savedName)}
            className="mt-5 w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
          >
            <Check className="w-4 h-4" />
            Done
          </button>
        </div>
      </div>
    );
  }

  const accountStatusLabel = !user.isActive
    ? 'Inactive'
    : user.pendingActivation
      ? 'Pending Activation'
      : 'Active';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div
        className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-full-name-title"
      >
        <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700 border border-blue-200">
              <Pencil className="w-4 h-4" />
            </div>
            <div>
              <h3 id="update-full-name-title" className="text-sm font-bold text-slate-900">
                Update User Full Name
              </h3>
              <p className="text-[11px] text-slate-500">
                QA Manager Administrative Directory Synchronization
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="p-1 text-slate-400 hover:text-slate-600 rounded-lg cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 block">
                Current Full Name
              </span>
              <strong className="text-slate-900 mt-0.5 block">
                {formatDisplayFullName(user.fullName)}
              </strong>
            </div>
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 block">
                Registered Email
              </span>
              <span className="font-mono text-slate-700 mt-0.5 block break-all">
                {user.email}
              </span>
            </div>
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 block">
                Assigned Role
              </span>
              <strong className="text-slate-900 mt-0.5 block">
                {LAB_ROLE_LABELS[user.role]}
              </strong>
            </div>
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 block">
                Account Status
              </span>
              <strong className="text-slate-900 mt-0.5 block">{accountStatusLabel}</strong>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-800 mb-1.5">
              New Full Name <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              value={newFullName}
              onChange={(e) => {
                setNewFullName(e.target.value);
                if (error) setError(null);
              }}
              maxLength={100}
              placeholder="Enter user's full name (e.g. Rajesh Kumar Sharma)"
              className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              autoFocus
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Allows spaces, initials, Unicode characters, hyphens, and apostrophes (2–100 characters).
            </p>
          </div>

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
              disabled={submitting || !validation.valid || isUnchanged}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
              {submitting ? 'Saving...' : 'Save Full Name'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

