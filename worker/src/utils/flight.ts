import { sectorAt } from './sectors';

/** The parts of a pilot's entry in the VATSIM data feed that are used. Pilots type most of it, so none is trusted. */
export interface FeedPilot {
  cid: number;
  callsign: string;
  latitude?: number;
  longitude?: number;
  altitude?: number;
  transponder?: string;
  flight_plan?: {
    aircraft_short?: string;
    departure?: string;
    arrival?: string;
    flight_rules?: string;
    altitude?: string;
  } | null;
}

/** What a controller sees about a caller's flight. Never includes a name. */
export interface Flight {
  callsign: string;
  aircraft: string | null;
  departure: string | null;
  arrival: string | null;
  rules: 'IFR' | 'VFR' | null;
  /** Filed cruising altitude, such as "FL350" or "9,500 ft". */
  cruise: string | null;
  squawk: string | null;
  /** Current altitude in feet. */
  altitude: number | null;
  /** The ZLC sector the aircraft is in, or null outside ZLC. */
  sector: string | null;
}

const short = (value: unknown, max: number): string | null => {
  if (typeof value !== 'string') return null;
  const text = value.trim().toUpperCase();
  return text && text.length <= max && /^[A-Z0-9/-]+$/.test(text) ? text : null;
};

/** Pilots file "35000", "FL350", "350" and other forms. Anything unclear is left out. */
export function cruiseText(filed: unknown): string | null {
  if (typeof filed !== 'string') return null;
  const text = filed.trim().toUpperCase();
  const level = /^(?:FL|F)(\d{2,3})$/.exec(text);
  if (level) return `FL${level[1].padStart(3, '0')}`;
  if (!/^\d{3,5}$/.test(text)) return null;
  const feet = Number(text);
  if (feet < 1000) return `FL${text.padStart(3, '0')}`;
  if (feet > 60000) return null;
  return feet >= 18000 ? `FL${String(Math.round(feet / 100)).padStart(3, '0')}` : `${feet.toLocaleString('en-US')} ft`;
}

export function flightOf(pilot: FeedPilot): Flight {
  const plan = pilot.flight_plan;
  const altitude = typeof pilot.altitude === 'number' && Number.isFinite(pilot.altitude) ? Math.round(pilot.altitude) : null;
  return {
    callsign: short(pilot.callsign, 12) ?? '',
    aircraft: short(plan?.aircraft_short, 8),
    departure: short(plan?.departure, 4),
    arrival: short(plan?.arrival, 4),
    rules: plan?.flight_rules === 'I' ? 'IFR' : plan?.flight_rules === 'V' ? 'VFR' : null,
    cruise: cruiseText(plan?.altitude),
    squawk: typeof pilot.transponder === 'string' && /^[0-7]{4}$/.test(pilot.transponder) ? pilot.transponder : null,
    altitude,
    sector: sectorAt(pilot.latitude, pilot.longitude, pilot.altitude),
  };
}
