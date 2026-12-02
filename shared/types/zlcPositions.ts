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
 * Whether a VATSIM callsign is a ZLC controlling position, such as SLC_44_CTR or BOI_TWR.
 * Sector splits like SLC_K1_APP count. Observers, supervisors and ATIS don't.
 */
export function isZlcPosition(callsign: unknown): boolean {
  if (typeof callsign !== 'string') return false;
  const parts = callsign.trim().toUpperCase().split('_');
  if (parts.length < 2 || parts.length > 3 || parts.some(part => !/^[A-Z0-9]{1,6}$/.test(part))) return false;
  return ZLC_FACILITIES.includes(parts[0]) && !NOT_POSITIONS.includes(parts[parts.length - 1]);
}
