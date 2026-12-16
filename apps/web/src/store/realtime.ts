import { useEffect, useState } from 'react';
import { RealtimeClient } from '@prototyle/api';
import { useAuth } from './auth';

let client: RealtimeClient | null = null;

/** One WebSocket per tab, opened while signed in (notifications, comments, co-editing). */
export function getRealtime(): RealtimeClient | null {
  const { api, status } = useAuth.getState();
  if (!api || status !== 'signedIn' || typeof WebSocket === 'undefined') return null;
  if (!client) {
    client = new RealtimeClient(api);
    client.connect();
  }
  return client;
}

export function closeRealtime(): void {
  client?.close();
  client = null;
}

useAuth.subscribe((s, prev) => {
  if (prev.status === 'signedIn' && s.status !== 'signedIn') closeRealtime();
});

export function useRealtime(): RealtimeClient | null {
  const status = useAuth((s) => s.status);
  const [rt, setRt] = useState<RealtimeClient | null>(() => (status === 'signedIn' ? getRealtime() : null));
  useEffect(() => {
    setRt(status === 'signedIn' ? getRealtime() : null);
  }, [status]);
  return rt;
}
