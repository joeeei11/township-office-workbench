import { useEffect, useState } from 'react';
import { getStoredToken } from '../lib/api';

export type SyncMode = 'sse' | 'polling';

function formatTimeHHMM(): string {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date());
}

export function useLiveSync(enabled: boolean, onSync: () => void) {
  const [syncMode, setSyncMode] = useState<SyncMode>('sse');
  const [lastSyncTime, setLastSyncTime] = useState<string>(() => formatTimeHHMM());

  useEffect(() => {
    if (!enabled) return;
    const token = getStoredToken();
    if (!token) return;

    let closed = false;
    let pollTimer: number | null = null;
    let es: EventSource | null = null;

    const triggerSync = () => {
      setLastSyncTime(formatTimeHHMM());
      onSync();
    };

    const startPolling = () => {
      if (pollTimer !== null) return;
      setSyncMode('polling');
      pollTimer = window.setInterval(() => {
        if (!closed) triggerSync();
      }, 15_000);
    };

    const stopPolling = () => {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    try {
      es = new EventSource(`/api/v1/events?token=${encodeURIComponent(token)}`);
      es.addEventListener('connected', () => {
        if (closed) return;
        setSyncMode('sse');
        stopPolling();
        setLastSyncTime(formatTimeHHMM());
      });
      es.addEventListener('sync', () => {
        if (closed) return;
        triggerSync();
      });
      es.addEventListener('ping', () => {
        if (closed) return;
        setLastSyncTime(formatTimeHHMM());
      });
      es.onerror = () => {
        if (closed) return;
        startPolling();
      };
    } catch {
      startPolling();
    }

    return () => {
      closed = true;
      stopPolling();
      es?.close();
    };
  }, [enabled, onSync]);

  return { syncMode, lastSyncTime };
}
