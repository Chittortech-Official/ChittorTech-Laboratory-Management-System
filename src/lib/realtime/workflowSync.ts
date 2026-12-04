'use client';

import { useEffect, useRef } from 'react';
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseClient } from '@/lib/supabase/client';

export type SyncScope = 'approvals' | 'admin' | 'requests' | 'all';

const CHANNEL_NAME = 'lims-workflow-sync';
const LOCAL_EVENT = 'lims-workflow-sync-local';
const VALID_SCOPES = new Set(['approvals', 'admin', 'requests', 'all']);

type SyncListener = (scope?: string) => void;

let sharedChannel: RealtimeChannel | null = null;
let sharedChannelSubscribed = false;
let sharedChannelRefCount = 0;
let sharedCleanupTimer: ReturnType<typeof setTimeout> | null = null;
const sharedListeners = new Set<SyncListener>();

function normalizeBroadcastScope(raw: unknown): string | undefined {
  return typeof raw === 'string' && VALID_SCOPES.has(raw) ? raw : undefined;
}

function retainSharedChannel(supabase: SupabaseClient): void {
  if (sharedCleanupTimer) {
    clearTimeout(sharedCleanupTimer);
    sharedCleanupTimer = null;
  }
  sharedChannelRefCount += 1;
  if (sharedChannel) return;

  const channel = supabase
    .channel(CHANNEL_NAME)
    .on('broadcast', { event: 'sync' }, (msg) => {
      // Treat Broadcast payload strictly as an untrusted refresh signal
      const incomingScope = normalizeBroadcastScope(msg?.payload?.scope);
      sharedListeners.forEach((listener) => {
        try {
          listener(incomingScope);
        } catch {
          // Isolate listener errors
        }
      });
    });

  sharedChannel = channel;
  channel.subscribe((status) => {
    if (sharedChannel === channel) {
      sharedChannelSubscribed = status === 'SUBSCRIBED';
    }
  });
}

function releaseSharedChannel(supabase: SupabaseClient): void {
  sharedChannelRefCount = Math.max(0, sharedChannelRefCount - 1);
  if (sharedChannelRefCount > 0 || !sharedChannel) return;

  // Defer removal briefly so React Strict Mode double-mount reuses the channel without churn
  if (sharedCleanupTimer) clearTimeout(sharedCleanupTimer);
  sharedCleanupTimer = setTimeout(() => {
    sharedCleanupTimer = null;
    if (sharedChannelRefCount === 0 && sharedChannel) {
      const toRemove = sharedChannel;
      sharedChannel = null;
      sharedChannelSubscribed = false;
      supabase.removeChannel(toRemove);
    }
  }, 150);
}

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
    const payload = { scope, ts: Date.now() };
    if (sharedChannel && sharedChannelSubscribed) {
      void sharedChannel.send({
        type: 'broadcast',
        event: 'sync',
        payload,
      });
      return;
    }

    const channel = supabase.channel(CHANNEL_NAME);
    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        channel
          .send({
            type: 'broadcast',
            event: 'sync',
            payload,
          })
          .finally(() => {
            setTimeout(() => {
              supabase.removeChannel(channel);
            }, 500);
          });
      }
    });
  } catch {
    // Fallback interval + visibility listener will still sync cleanly
  }
}

/**
 * Subscribes to the shared Supabase Realtime Broadcast channel, same-window updates,
 * tab visibility catch-up events, and a visible-tab fallback interval.
 */
export function useWorkflowSync(
  scope: SyncScope,
  onSync: () => void,
  fallbackIntervalMs = 60000
): void {
  const callbackRef = useRef(onSync);
  callbackRef.current = onSync;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let lastSyncAt = Date.now();
    let pendingSync = false;

    const runCallback = () => {
      pendingSync = false;
      lastSyncAt = Date.now();
      callbackRef.current();
    };

    const triggerSync = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(runCallback, 200);
    };

    const scheduleSync = () => {
      if (document.visibilityState === 'hidden') {
        pendingSync = true;
        return;
      }
      triggerSync();
    };

    const matchesScope = (incoming?: string) =>
      scope === 'all' || !incoming || incoming === scope;

    // 1. Same-window event listener
    const handleLocal = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (matchesScope(normalizeBroadcastScope(detail?.scope))) {
        scheduleSync();
      }
    };
    window.addEventListener(LOCAL_EVENT, handleLocal);

    // 2. Tab visibility listener (catch up once if hidden sync occurred or interval elapsed)
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (pendingSync || Date.now() - lastSyncAt >= fallbackIntervalMs) {
        pendingSync = false;
        triggerSync();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    // 3. Shared Supabase Realtime Broadcast subscription on CHANNEL_NAME
    const listener: SyncListener = (incomingScope) => {
      if (matchesScope(incomingScope)) {
        scheduleSync();
      }
    };
    sharedListeners.add(listener);

    const supabase = getSupabaseClient();
    if (supabase) {
      retainSharedChannel(supabase);
    }

    // 4. Lightweight visible-tab fallback polling
    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        runCallback();
      }
    }, fallbackIntervalMs);

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      window.removeEventListener(LOCAL_EVENT, handleLocal);
      document.removeEventListener('visibilitychange', handleVisibility);
      sharedListeners.delete(listener);
      clearInterval(intervalId);
      if (supabase) {
        releaseSharedChannel(supabase);
      }
    };
  }, [scope, fallbackIntervalMs]);
}
