'use client';

import { useEffect, useRef } from 'react';
import { getSupabaseClient } from '@/lib/supabase/client';

export type SyncScope = 'approvals' | 'admin' | 'requests' | 'all';

const CHANNEL_NAME = 'lims-workflow-sync';
const LOCAL_EVENT = 'lims-workflow-sync-local';

/**
 * Broadcasts a lightweight, PII-free sync signal over Supabase Realtime Broadcast
 * (and same-window event bus) so connected sessions re-fetch via their own
 * server-authorized APIs. Never transmits database rows or credentials.
 */
export function broadcastWorkflowSync(scope: 'approvals' | 'admin' | 'requests'): void {
  if (typeof window === 'undefined') return;

  try {
    window.dispatchEvent(new CustomEvent(LOCAL_EVENT, { detail: { scope, ts: Date.now() } }));
  } catch {}

  const supabase = getSupabaseClient();
  if (!supabase) return;

  try {
    const channel = supabase.channel(CHANNEL_NAME);
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        channel
          .send({
            type: 'broadcast',
            event: 'sync',
            payload: { scope, ts: Date.now() },
          })
          .finally(() => {
            setTimeout(() => {
              supabase.removeChannel(channel);
            }, 500);
          });
      }
    });
  } catch {
    // Fallback interval + focus listener will still sync cleanly
  }
}

/**
 * Subscribes to Supabase Realtime Broadcast signals, same-window updates,
 * window focus/visibility events, and a lightweight 15s visible-tab fallback.
 */
export function useWorkflowSync(
  scope: SyncScope,
  onSync: () => void,
  fallbackIntervalMs = 15000
): void {
  const callbackRef = useRef(onSync);
  callbackRef.current = onSync;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let lastSyncAt = Date.now();
    const runCallback = () => {
      lastSyncAt = Date.now();
      callbackRef.current();
    };
    const triggerSync = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(runCallback, 200);
    };

    const matchesScope = (incoming?: string) =>
      scope === 'all' || !incoming || incoming === scope;

    // 1. Same-window event listener
    const handleLocal = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (matchesScope(detail?.scope)) {
        triggerSync();
      }
    };
    window.addEventListener(LOCAL_EVENT, handleLocal);

    // 2. Tab visibility listener (only sync if hidden longer than fallbackIntervalMs)
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastSyncAt >= fallbackIntervalMs) {
        triggerSync();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    // 3. Supabase Realtime Broadcast subscription
    const supabase = getSupabaseClient();
    const channel = supabase
      ? supabase
          .channel(`${CHANNEL_NAME}-listener-${scope}-${Math.random().toString(36).slice(2, 8)}`)
          .on('broadcast', { event: 'sync' }, (msg) => {
            if (matchesScope(msg?.payload?.scope)) {
              triggerSync();
            }
          })
          .subscribe()
      : null;

    // 4. Lightweight visible-tab fallback polling (15s default)
    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        runCallback();
      }
    }, fallbackIntervalMs);

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      window.removeEventListener(LOCAL_EVENT, handleLocal);
      document.removeEventListener('visibilitychange', handleVisibility);
      clearInterval(intervalId);
      if (supabase && channel) {
        supabase.removeChannel(channel);
      }
    };
  }, [scope, fallbackIntervalMs]);
}

