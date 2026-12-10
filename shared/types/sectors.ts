import { PARTNER_SECTOR_IDS, SECTOR_OWNERS } from './sectorData';

export { PARTNER_SECTOR_IDS, SECTOR_NAMES, SECTOR_OWNERS } from './sectorData';

export const SECTOR_IDS: readonly string[] = Object.keys(SECTOR_OWNERS).sort();

/** The ZLC center sectors, without Nassau Approach and Miami Oceanic. */
export const ZLC_SECTOR_IDS: readonly string[] = SECTOR_IDS.filter(id => !PARTNER_SECTOR_IDS.includes(id));

export function isSector(value: unknown): value is string {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SECTOR_OWNERS, value);
}

/**
 * The sector a position name stands for, such as "44" for SLC_44_CTR, "58" for ZMO_58_CTR
 * and "NAS" for MYNN_APP. Null for anything else.
 */
export function sectorOfPosition(position: string): string | null {
  const name = position.trim();
  if (/^ZMO(?:[\s_-]*58)?(?:[\s_-]*CTR)?$/i.test(name)) return '58';
  if (/^(?:MYNN|NAS)(?:[\s_-]+[A-Z0-9]{1,6})?[\s_-]+APP$/i.test(name)) return 'NAS';
  const match = /^(?:SLC|ZLC)[\s_-]*(\d{1,2})(?:[\s_-]*CTR)?$/i.exec(name);
  if (!match) return null;
  const sector = match[1].padStart(2, '0');
  return ZLC_SECTOR_IDS.includes(sector) ? sector : null;
}

/**
 * Checks a list of sectors sent by a client. Returns it sorted with duplicates removed,
 * or null if it isn't a list of known sectors.
 */
export function cleanSectors(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > SECTOR_IDS.length || !value.every(isSector)) return null;
  return [...new Set(value)].sort();
}

/**
 * Reads sectors typed by a controller, such as "44, 45", "3 4" or "NAS 58". `unknown` lists
 * anything that isn't a sector.
 */
export function parseSectors(text: string): { sectors: string[]; unknown: string[] } {
  const sectors = new Set<string>();
  const unknown: string[] = [];
  for (const word of text.split(/[\s,;/]+/).filter(Boolean)) {
    const sector = /^\d{1,2}$/.test(word) ? word.padStart(2, '0') : isSector(word.toUpperCase()) ? word.toUpperCase() : sectorOfPosition(word);
    if (sector && isSector(sector)) sectors.add(sector);
    else unknown.push(word);
  }
  return { sectors: [...sectors].sort(), unknown };
}

/**
 * The staffed sector that works `sector` right now, following the top-down order.
 * With only 44 staffed, every sector resolves to 44. Null if nobody covers it.
 */
export function coveringSector(sector: string, staffed: Iterable<string>): string | null {
  const owners = SECTOR_OWNERS[sector];
  if (!isSector(sector) || !owners) return null;
  const on = new Set(staffed);
  return owners.find(owner => on.has(owner)) ?? null;
}

/** Every sector that `mine` works right now, given all the sectors that are staffed. */
export function coverage(mine: Iterable<string>, staffed: Iterable<string>): string[] {
  const own = new Set(mine);
  const on = [...staffed];
  return SECTOR_IDS.filter(sector => {
    const covering = coveringSector(sector, on);
    return covering !== null && own.has(covering);
  });
}
