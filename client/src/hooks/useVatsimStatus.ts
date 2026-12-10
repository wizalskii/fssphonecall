import { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:3001';

interface VatsimStatus {
  online: boolean;
  type: 'pilot' | 'controller' | 'atis' | null;
  callsign: string | null;
  frequency: string | null;
  /** The sector a pilot is in, or null outside supported airspace. */
  sector?: string | null;
  /** A pilot inside supported airspace, or a controller on a supported position. */
  zlc?: boolean;
  requireConnection: boolean;
}

/** Looks up the signed-in user on VATSIM, or `testCid` when a tester has set one. */
export function useVatsimStatus(testCid?: string) {
  const { token, user } = useAuth();
  const cid = testCid || user?.cid;
  const [status, setStatus] = useState<VatsimStatus | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!token || !cid) {
      setStatus(null);
      setLoading(false);
      return;
    }

    let cancelled = false;

    const fetchStatus = async () => {
      try {
        const res = await fetch(`${SERVER_URL}/vatsim-status?cid=${encodeURIComponent(cid)}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok && !cancelled) {
          setStatus(await res.json());
        }
      } catch {
        // Silently fail — status is optional
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchStatus();
    const interval = setInterval(fetchStatus, 30000); // Poll every 30s

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [token, cid]);

  return { status, loading };
}
