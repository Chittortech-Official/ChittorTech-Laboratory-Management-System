'use client';

import React, { useCallback, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Save, Trash2, X } from 'lucide-react';
import { getUnsavedBenchGuard, setUnsavedBenchGuard } from './unsavedGuard';

export function useGuardedNavigation() {
  const [open, setOpen] = useState(false);
  const pendingActionRef = useRef<(() => void) | null>(null);

  const guardAndRun = useCallback((action: () => void) => {
    const guard = getUnsavedBenchGuard();
    if (guard?.isDirty) {
      pendingActionRef.current = action;
      setOpen(true);
      return;
    }
    action();
  }, []);

  const onSaveAndContinue = useCallback(async () => {
    const guard = getUnsavedBenchGuard();
    if (guard) {
      const ok = await guard.saveDraft();
      if (!ok) {
        // Stay on form if save failed
        setOpen(false);
        return;
      }
    }
    setOpen(false);
    const fn = pendingActionRef.current;
    pendingActionRef.current = null;
    fn?.();
  }, []);

  const onDiscardChanges = useCallback(() => {
    setUnsavedBenchGuard(null);
    setOpen(false);
    const fn = pendingActionRef.current;
    pendingActionRef.current = null;
    fn?.();
  }, []);

  const onCancel = useCallback(() => {
    setOpen(false);
    pendingActionRef.current = null;
  }, []);

  return {
    guardAndRun,
    unsavedModalProps: {
      open,
      onSaveAndContinue,
      onDiscardChanges,
      onCancel,
    },
  };
}

interface UnsavedChangesModalProps {
  open: boolean;
  onSaveAndContinue: () => Promise<void>;
  onDiscardChanges: () => void;
  onCancel: () => void;
}

export const UnsavedChangesModal: React.FC<UnsavedChangesModalProps> = ({
  open,
  onSaveAndContinue,
  onDiscardChanges,
  onCancel,
}) => {
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSaveAndContinue();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="unsaved-modal-title"
        className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden animate-in fade-in zoom-in-95"
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-amber-50/60">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 id="unsaved-modal-title" className="text-sm font-bold text-slate-900">
              Unsaved Changes
            </h3>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 disabled:opacity-50"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-4 text-xs text-slate-600 leading-relaxed">
          You have unsaved laboratory observations. Please save your changes before leaving this form.
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onDiscardChanges}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-700 disabled:opacity-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Discard Changes
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-xs font-semibold text-white disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            {saving ? 'Saving...' : 'Save & Continue'}
          </button>
        </div>
      </div>
    </div>
  );
};
