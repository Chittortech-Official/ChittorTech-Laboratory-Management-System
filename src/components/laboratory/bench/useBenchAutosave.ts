'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { BenchFormType } from '@/types';
import { setUnsavedBenchGuard } from './unsavedGuard';

export type AutosaveState = 'idle' | 'unsaved' | 'saving' | 'saved' | 'error';

function formatNowIST(): string {
  return new Date()
    .toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    })
    .toUpperCase();
}

export function getDraftBackupKey(sampleId: string, formType: BenchFormType): string {
  return `ct_bench_draft_${sampleId}_${formType}`;
}

export function readLocalDraftBackup<T>(
  _sampleId: string,
  _formType: BenchFormType,
  _serverUpdatedAt?: string | null
): T | null {
  // Manual saving mode: always restore from the authoritative database record.
  return null;
}

export function clearLocalDraftBackup(sampleId: string, formType: BenchFormType): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getDraftBackupKey(sampleId, formType));
  } catch {}
}

export function useBenchAutosave<T extends Record<string, any>>(params: {
  sampleId: string;
  formType: BenchFormType;
  observations: T;
  reviewedSections: Record<string, boolean>;
  initialUpdatedAt?: string | null;
  isReadOnly: boolean;
}) {
  const {
    sampleId,
    formType,
    observations,
    reviewedSections,
    initialUpdatedAt,
    isReadOnly,
  } = params;

  const [autosaveState, setAutosaveState] = useState<AutosaveState>(
    initialUpdatedAt ? 'saved' : 'idle'
  );
  const [lastSavedIST, setLastSavedIST] = useState<string | null>(() =>
    initialUpdatedAt
      ? new Date(initialUpdatedAt)
          .toLocaleTimeString('en-IN', {
            timeZone: 'Asia/Kolkata',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: true,
          })
          .toUpperCase()
      : null
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState<boolean>(false);

  const lastUpdatedAtRef = useRef<string | null>(initialUpdatedAt || null);
  const dirtyRef = useRef<boolean>(false);
  const inFlightRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const latestPayloadRef = useRef<T>({ ...observations, reviewed_sections: reviewedSections });
  latestPayloadRef.current = { ...observations, reviewed_sections: reviewedSections };

  const lastSavedSerializedRef = useRef<string>(
    JSON.stringify({ ...observations, reviewed_sections: reviewedSections })
  );

  const performManualSave = useCallback(async (): Promise<boolean> => {
    if (isReadOnly) return false;
    if (!dirtyRef.current && autosaveState !== 'error') {
      return true;
    }
    if (inFlightRef.current) return false;

    inFlightRef.current = true;
    if (mountedRef.current) {
      setAutosaveState('saving');
      setSaveError(null);
    }

    const payloadToSave = latestPayloadRef.current;
    const serializedBeingSaved = JSON.stringify(payloadToSave);

    try {
      const res = await fetch('/api/bench-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sampleId,
          formType,
          action: 'save_draft',
          expectedUpdatedAt: lastUpdatedAtRef.current,
          observations: payloadToSave,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        throw new Error(data.error || `Save failed (HTTP ${res.status})`);
      }

      if (data.record?.updated_at) {
        lastUpdatedAtRef.current = data.record.updated_at;
      }
      lastSavedSerializedRef.current = serializedBeingSaved;
      const stillDirty = JSON.stringify(latestPayloadRef.current) !== serializedBeingSaved;
      dirtyRef.current = stillDirty;
      clearLocalDraftBackup(sampleId, formType);

      if (mountedRef.current) {
        setIsDirty(stillDirty);
        setAutosaveState(stillDirty ? 'unsaved' : 'saved');
        setLastSavedIST(formatNowIST());
        setSaveError(null);
      }
      return true;
    } catch (err: any) {
      if (mountedRef.current) {
        setAutosaveState('error');
        setSaveError(err?.message || 'Save Failed — Please Retry');
      }
      return false;
    } finally {
      inFlightRef.current = false;
    }
  }, [autosaveState, formType, isReadOnly, sampleId]);

  // Detect unsaved changes without triggering automatic database saves
  useEffect(() => {
    if (isReadOnly) {
      setUnsavedBenchGuard(null);
      return;
    }
    const serialized = JSON.stringify({ ...observations, reviewed_sections: reviewedSections });
    const changed = serialized !== lastSavedSerializedRef.current;
    dirtyRef.current = changed;
    setIsDirty(changed);
    if (changed) {
      setAutosaveState((prev) => (prev === 'saving' || prev === 'error' ? prev : 'unsaved'));
      setUnsavedBenchGuard({
        isDirty: true,
        saveDraft: performManualSave,
      });
    } else {
      setUnsavedBenchGuard(null);
    }
  }, [isReadOnly, observations, performManualSave, reviewedSections]);

  // Register navigation unsaved-changes guard & native beforeunload confirmation
  useEffect(() => {
    mountedRef.current = true;
    if (isReadOnly || !isDirty) {
      setUnsavedBenchGuard(null);
      return () => {
        mountedRef.current = false;
        setUnsavedBenchGuard(null);
      };
    }

    setUnsavedBenchGuard({
      isDirty: true,
      saveDraft: performManualSave,
    });

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      mountedRef.current = false;
      window.removeEventListener('beforeunload', handleBeforeUnload);
      setUnsavedBenchGuard(null);
    };
  }, [isDirty, isReadOnly, performManualSave]);

  const markManualSaved = useCallback(
    (updatedAt?: string | null) => {
      lastSavedSerializedRef.current = JSON.stringify(latestPayloadRef.current);
      dirtyRef.current = false;
      setIsDirty(false);
      if (updatedAt) lastUpdatedAtRef.current = updatedAt;
      clearLocalDraftBackup(sampleId, formType);
      setAutosaveState('saved');
      setLastSavedIST(formatNowIST());
      setSaveError(null);
    },
    [formType, sampleId]
  );

  return {
    autosaveState,
    isDirty,
    lastSavedIST,
    saveError,
    lastUpdatedAtRef,
    flushSave: performManualSave,
    markManualSaved,
  };
}
