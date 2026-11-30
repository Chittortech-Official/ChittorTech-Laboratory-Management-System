'use client';

import React from 'react';
import { AlertCircle, Check, Clock, Loader2, RefreshCw } from 'lucide-react';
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
        Saving Draft...
      </span>
    );
  }
  if (state === 'error') {
    return (
      <button
        type="button"
        onClick={onRetry}
        title={error || 'Save Failed — Please Retry'}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100"
      >
        <AlertCircle className="w-3 h-3" />
        Save Failed &mdash; Please Retry
        <RefreshCw className="w-3 h-3" />
      </button>
    );
  }
  if (state === 'unsaved') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
        <Clock className="w-3 h-3" />
        Unsaved Changes
      </span>
    );
  }
  if (state === 'saved') {
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
        <Check className="w-3 h-3" />
        All Changes Saved &#10003;
        {lastSavedIST ? (
          <span className="text-emerald-700/90 font-mono">
            &bull; Last Saved at {lastSavedIST} IST
          </span>
        ) : null}
      </span>
    );
  }
  return null;
};
