'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { AlertCircle, CheckCircle2, KeyRound, Lock, LogOut, ShieldCheck } from 'lucide-react';
import { AuthInput } from '@/components/auth/AuthInput';
import { useAuth } from '@/contexts/AuthContext';

export const InitialPasswordChangeView: React.FC<{ onSignOut: () => Promise<void> }> = ({ onSignOut }) => {
  const { user, completeInitialPasswordChange } = useAuth();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    const res = await completeInitialPasswordChange(newPassword, confirmPassword);
    setSubmitting(false);

    if (!res.success) {
      setError(res.error || 'Unable to update password.');
      return;
    }
    setDone(true);
  };

  return (
    <div className="min-h-[100dvh] bg-[#F5F8FC] flex flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-[#E2E8F0] bg-white p-6 sm:p-8 shadow-sm">
        <div className="flex items-center justify-between gap-3 mb-5 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <Image
              src="/chittortech_logo.png"
              alt="ChittorTech QA"
              width={40}
              height={40}
              className="rounded-lg border border-slate-200 bg-white p-1"
            />
            <div>
              <h1 className="text-base font-bold text-slate-900">Set Permanent Password</h1>
              <p className="text-xs text-slate-500">First-login security requirement</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 border border-slate-200"
          >
            <LogOut className="w-3.5 h-3.5" />
            Logout
          </button>
        </div>

        {done ? (
          <div className="text-center space-y-3 py-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 border border-emerald-200">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <p className="text-sm font-semibold text-slate-900">Password Updated Successfully</p>
            <p className="text-xs text-slate-600">Loading your laboratory workspace...</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-900 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <div>
                Signed in as <strong>{user?.email}</strong> using a temporary credential. Please choose a permanent password before accessing the dashboard.
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-700 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <AuthInput
              id="initial-new-password"
              label="New Password (min 8 characters)"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Enter new permanent password"
              icon={Lock}
              required
            />

            <AuthInput
              id="initial-confirm-password"
              label="Confirm New Password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              icon={KeyRound}
              required
            />

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60 transition-colors"
            >
              {submitting ? 'Updating Password...' : 'Save Permanent Password & Continue'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

