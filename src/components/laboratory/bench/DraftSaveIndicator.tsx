'use client';

import React from 'react';
import { AlertCircle, Check, Loader2, RefreshCw } from 'lucide-react';
import type { AutosaveState } from './useBenchAutosave';

export const DraftSaveIndicator: React.FC<{
  state: AutosaveState;
  lastSavedIST: string | null;
  error: string | null;
  onRetry: () => void;
}> = ({ state, lastSavedIST, error, onRetry }) => {
  if (state === 'saving') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium bg-blue-50 text-blue-700 border border-blue-200">
        <Loader2 className="w-3 h-3 animate-spin" />
        Saving draft...
      </span>
    );
  }
  if (state === 'error') {
    return (
      <button
        type="button"
        onClick={onRetry}
        title={error || 'Unable to save draft'}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100"
      >
        <AlertCircle className="w-3 h-3" />
        Unable to save &mdash; Retry
        <RefreshCw className="w-3 h-3" />
      </button>
    );
  }
  if (state === 'saved') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
        <Check className="w-3 h-3" />
        All changes saved
        {lastSavedIST ? <span className="text-emerald-600/90 font-mono">({lastSavedIST} IST)</span> : null}
      </span>
    );
  }
  return null;
};

