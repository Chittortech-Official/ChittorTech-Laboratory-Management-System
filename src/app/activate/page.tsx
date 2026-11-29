'use client';

import React from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, ShieldCheck } from 'lucide-react';

export default function ActivateRedirectPage() {
  return (
    <div className="min-h-screen bg-[#F5F8FC] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-[#E2E8F0] bg-white p-6 sm:p-8 shadow-sm text-center space-y-5">
        <div className="flex items-center justify-center gap-3">
          <Image
            src="/chittortech_logo.png"
            alt="ChittorTech QA"
            width={40}
            height={40}
            className="rounded-lg border border-slate-200 bg-white p-1"
          />
          <div className="text-left">
            <h1 className="text-base font-bold text-slate-900">ChittorTech QA LMS</h1>
            <p className="text-xs text-slate-500">Direct Sign-In Enabled</p>
          </div>
        </div>

        <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-xs text-blue-900 flex items-start gap-2.5 text-left">
          <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
          <span>
            Separate email activation links are no longer required. Once your account is approved or your password is reset by the QA Manager, sign in directly on the login page using the temporary password sent to your email.
          </span>
        </div>

        <Link
          href="/"
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 transition-colors"
        >
          <span>Go to Sign In</span>
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    </div>
  );
}
