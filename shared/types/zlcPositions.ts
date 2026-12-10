/**
 * The first part of every ZLC position's callsign, from the ZLC website's position list:
 * the center itself plus each airport and approach control in its airspace.
 */
export const ZLC_FACILITIES: readonly string[] = [
  'BIL', 'BOI', 'BZN', 'GPI', 'GTF', 'HIF', 'HLN', 'IDA', 'JAC', 'MSO', 'MUO', 'OGD', 'PIH', 'PVU', 'SLC', 'SUN', 'TWF',
  'ZLC',
];

/** Callsign endings that aren't a controlling position. */
const NOT_POSITIONS = ['OBS', 'SUP', 'ATIS'];

/**
 * Positions outside ZLC that also use the phone, by the first and last part of the callsign:
 * Nassau Approach (MYNN_APP or NAS_APP) and Miami Oceanic (ZMO_58_CTR).
 */
const PARTNER_POSITIONS: Readonly<Record<string, string>> = { MYNN: 'APP', NAS: 'APP', ZMO: 'CTR' };

/** The facility that works each partner position: Miami Oceanic is ZMO, and Nassau is under Miami Center. */
const PARTNER_FACILITY: Readonly<Record<string, string>> = { MYNN: 'ZMA', NAS: 'ZMA', ZMO: 'ZMO' };

/**
 * The facility code a position belongs to, such as "ZMO" for ZMO_58_CTR.
 * Anything that isn't a partner position is ZLC.
 */
export function facilityOfPosition(position: unknown): string {
  if (typeof position !== 'string') return 'ZLC';
  const first = position.trim().toUpperCase().split(/[\s_-]+/)[0];
  return PARTNER_FACILITY[first] ?? 'ZLC';
}

function callsignParts(callsign: unknown): string[] | null {
  if (typeof callsign !== 'string') return null;
  const parts = callsign.trim().toUpperCase().split('_');
  if (parts.length < 2 || parts.length > 3 || parts.some(part => !/^[A-Z0-9]{1,6}$/.test(part))) return null;
  return parts;
}

/**
 * Whether a VATSIM callsign is a ZLC controlling position, such as SLC_44_CTR or BOI_TWR.
 * Sector splits like SLC_K1_APP count. Observers, supervisors and ATIS don't.
 */
export function isZlcPosition(callsign: unknown): boolean {
  const parts = callsignParts(callsign);
  return parts !== null && ZLC_FACILITIES.includes(parts[0]) && !NOT_POSITIONS.includes(parts[parts.length - 1]);
}

/** Whether a VATSIM callsign may sign on: any ZLC position, Nassau Approach or Miami Oceanic. */
export function isSupportedPosition(callsign: unknown): boolean {
  const parts = callsignParts(callsign);
  if (!parts) return false;
  return isZlcPosition(callsign) || PARTNER_POSITIONS[parts[0]] === parts[parts.length - 1];
}
