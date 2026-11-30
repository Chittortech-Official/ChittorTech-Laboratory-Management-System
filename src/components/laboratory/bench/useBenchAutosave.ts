'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { BenchFormType } from '@/types';

export type AutosaveState = 'idle' | 'saving' | 'saved' | 'error';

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
  sampleId: string,
  formType: BenchFormType,
  serverUpdatedAt?: string | null
): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(getDraftBackupKey(sampleId, formType));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAtMs: number; observations: T };
    if (!parsed?.observations) return null;
    if (serverUpdatedAt && new Date(serverUpdatedAt).getTime() >= parsed.savedAtMs) {
      window.localStorage.removeItem(getDraftBackupKey(sampleId, formType));
      return null;
    }
    return parsed.observations;
  } catch {
    return null;
  }
}

export function clearLocalDraftBackup(sampleId: string, formType: BenchFormType): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(getDraftBackupKey(sampleId, formType));
  } catch { }
}

export function useBenchAutosave<T extends Record<string, any>>(params: {
  sampleId: string;
  formType: BenchFormType;
  observations: T;
  reviewedSections: Record<string, boolean>;
  initialUpdatedAt?: string | null;
  isReadOnly: boolean;
  debounceMs?: number;
}) {
  const {
    sampleId,
    formType,
    observations,
    reviewedSections,
    initialUpdatedAt,
    isReadOnly,
    debounceMs = 1200,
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

  const lastUpdatedAtRef = useRef<string | null>(initialUpdatedAt || null);
  const dirtyRef = useRef<boolean>(false);
  const inFlightRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestPayloadRef = useRef<T>({ ...observations, reviewed_sections: reviewedSections });
  latestPayloadRef.current = { ...observations, reviewed_sections: reviewedSections };

  const lastSerializedRef = useRef<string>(
    JSON.stringify({ ...observations, reviewed_sections: reviewedSections })
  );

  const performSave = useCallback(
    async (keepalive = false): Promise<boolean> => {
      if (isReadOnly || !dirtyRef.current) return true;
      if (inFlightRef.current && !keepalive) return false;

      inFlightRef.current = true;
      if (mountedRef.current && !keepalive) {
        setAutosaveState('saving');
        setSaveError(null);
      }

      const payloadToSave = latestPayloadRef.current;

      try {
        const res = await fetch('/api/bench-data', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive,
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
        dirtyRef.current = false;
        clearLocalDraftBackup(sampleId, formType);

        if (mountedRef.current) {
          setAutosaveState('saved');
          setLastSavedIST(formatNowIST());
          setSaveError(null);
        }
        return true;
      } catch (err: any) {
        if (mountedRef.current) {
          setAutosaveState('error');
          setSaveError(err?.message || 'Unable to save draft');
        }
        return false;
      } finally {
        inFlightRef.current = false;
      }
    },
    [formType, isReadOnly, sampleId]
  );

  // Detect observation or reviewed-section changes and schedule debounced save
  useEffect(() => {
    if (isReadOnly) return;
    const serialized = JSON.stringify({ ...observations, reviewed_sections: reviewedSections });
    if (serialized === lastSerializedRef.current) return;
    lastSerializedRef.current = serialized;
    dirtyRef.current = true;

    try {
      window.localStorage.setItem(
        getDraftBackupKey(sampleId, formType),
        JSON.stringify({ savedAtMs: Date.now(), observations: { ...observations, reviewed_sections: reviewedSections } })
      );
    } catch { }

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      void performSave(false);
    }, debounceMs);

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [debounceMs, formType, isReadOnly, observations, performSave, reviewedSections, sampleId]);

  // Flush immediately on browser tab switch, pagehide, beforeunload, and unmount (app tab / form switch)
  useEffect(() => {
    mountedRef.current = true;
    if (isReadOnly) return;

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden' && dirtyRef.current) {
        if (timerRef.current) clearTimeout(timerRef.current);
        void performSave(true);
      }
    };

    const handlePageHide = () => {
      if (dirtyRef.current) {
        if (timerRef.current) clearTimeout(timerRef.current);
        void performSave(true);
      }
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current || autosaveState === 'error') {
        void performSave(true);
        e.preventDefault();
        e.returnValue = '';
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      mountedRef.current = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      if (timerRef.current) clearTimeout(timerRef.current);
      if (dirtyRef.current) {
        void performSave(true);
      }
    };
  }, [autosaveState, isReadOnly, performSave]);

  const markManualSaved = useCallback(
    (updatedAt?: string | null) => {
      dirtyRef.current = false;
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
    lastSavedIST,
    saveError,
    lastUpdatedAtRef,
    flushSave: () => performSave(false),
    markManualSaved,
  };
}
