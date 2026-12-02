import { useEffect, useState } from 'react';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:3001';
const FRESH_MS = 30_000;

/** What the VATSIM data feed says a caller is flying. Never includes a name. */
export interface CallerInfo {
  callsign: string;
  aircraft: string | null;
  departure: string | null;
  arrival: string | null;
  rules: 'IFR' | 'VFR' | null;
  /** Filed cruising altitude, such as "FL350". */
  cruise: string | null;
  squawk: string | null;
  /** Current altitude in feet. */
  altitude: number | null;
  /** The ZLC sector the aircraft is in. */
  sector: string | null;
}

const cache = new Map<string, { at: number; info: CallerInfo | null }>();

async function lookUp(cid: string): Promise<CallerInfo | null> {
  const res = await fetch(`${SERVER_URL}/vatsim-status?cid=${encodeURIComponent(cid)}`, {
    headers: { Authorization: `Bearer ${localStorage.getItem('fssphone_token')}` },
  });
  if (!res.ok) throw new Error(`Lookup failed (${res.status})`);
  const data = await res.json() as Partial<CallerInfo> & { online?: boolean; type?: string };
  if (!data.online || data.type !== 'pilot' || !data.callsign) return null;
  return {
    callsign: data.callsign,
    aircraft: data.aircraft ?? null,
    departure: data.departure ?? null,
    arrival: data.arrival ?? null,
    rules: data.rules === 'IFR' || data.rules === 'VFR' ? data.rules : null,
    cruise: data.cruise ?? null,
    squawk: data.squawk ?? null,
    altitude: typeof data.altitude === 'number' ? data.altitude : null,
    sector: data.sector ?? null,
  };
}

/** Matches a caller's CID to their flight on the VATSIM network. Null while unknown or not flying. */
export function useCallerInfo(cid: string | null): CallerInfo | null {
  const [info, setInfo] = useState<CallerInfo | null>(null);

  useEffect(() => {
    setInfo(null);
    if (!cid) return;
    const saved = cache.get(cid);
    if (saved && Date.now() - saved.at < FRESH_MS) {
      setInfo(saved.info);
      return;
    }
    let current = true;
    lookUp(cid).then(found => {
      cache.set(cid, { at: Date.now(), info: found });
      if (current) setInfo(found);
    }).catch(() => {
      // The lookup is a convenience. The call works without it.
    });
    return () => { current = false; };
  }, [cid]);

  return info;
}
