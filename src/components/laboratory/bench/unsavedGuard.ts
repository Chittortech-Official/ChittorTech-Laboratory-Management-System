'use client';

export interface UnsavedBenchGuard {
  isDirty: boolean;
  saveDraft: () => Promise<boolean>;
}

const GUARD_KEY = '__ctUnsavedBenchGuard';

export function setUnsavedBenchGuard(guard: UnsavedBenchGuard | null): void {
  if (typeof window === 'undefined') return;
  (window as any)[GUARD_KEY] = guard;
}

export function getUnsavedBenchGuard(): UnsavedBenchGuard | null {
  if (typeof window === 'undefined') return null;
  return ((window as any)[GUARD_KEY] as UnsavedBenchGuard | null) || null;
}
