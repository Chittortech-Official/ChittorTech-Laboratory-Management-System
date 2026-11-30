'use client';

import React, { useEffect } from 'react';
import { CheckCircle2, Edit3, ArrowRight } from 'lucide-react';

export type SectionStatus = 'not_started' | 'in_progress' | 'reviewed';

export const SectionStatusBadge: React.FC<{ status: SectionStatus }> = ({ status }) => {
  if (status === 'reviewed') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
        <CheckCircle2 className="w-3 h-3 text-emerald-600" />
        Reviewed
      </span>
    );
  }
  if (status === 'in_progress') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
        <span className="w-1.5 h-1.5 rounded-full bg-blue-600" />
        In Progress
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-slate-500 border border-slate-200">
      <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
      Not Started
    </span>
  );
};

export interface SectionReviewSummaryItem {
  label: string;
  value: string;
  isResult?: boolean;
}

export interface SectionReviewModalProps {
  open: boolean;
  sectionTitle: string;
  summaryItems: SectionReviewSummaryItem[];
  onReviewEdit: () => void;
  onConfirmContinue: () => void;
}

export const SectionReviewModal: React.FC<SectionReviewModalProps> = ({
  open,
  sectionTitle,
  summaryItems,
  onReviewEdit,
  onConfirmContinue,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onReviewEdit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onReviewEdit]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
      <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="p-5 text-center space-y-3">
          {/* Animated Green Tick (consistent with CentralConfirmationModal) */}
          <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-7 h-7 text-emerald-600 animate-bounce" />
          </div>

          <div>
            <h4 className="text-sm font-bold text-slate-900">
              {sectionTitle} &mdash; Section Completed
            </h4>
            <p className="text-xs text-slate-600 mt-1">
              All required observations have been entered. Review the entered values and calculated result before proceeding.
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-left pt-1">
            {summaryItems.map((item, idx) => (
              <div
                key={idx}
                className={`px-2.5 py-1.5 rounded border text-xs ${
                  item.isResult
                    ? 'bg-sky-50 border-sky-200 text-sky-900'
                    : 'bg-slate-50 border-slate-200 text-slate-800'
                }`}
              >
                <div className="text-[11px] text-slate-500">{item.label}</div>
                <div className="font-mono font-bold mt-0.5">{item.value}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onReviewEdit}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
          >
            <Edit3 className="w-3.5 h-3.5" />
            Review / Edit
          </button>
          <button
            type="button"
            autoFocus
            onClick={onConfirmContinue}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white shadow-2xs"
          >
            Confirm &amp; Continue
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
