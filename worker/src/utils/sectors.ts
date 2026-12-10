import { PARTNER_SECTORS } from '../data/partnerSectors';
import { ZLC_SECTORS } from '../data/zlcSectors';

const SECTORS = [...ZLC_SECTORS, ...PARTNER_SECTORS];

function contains(boundary: [number, number][], lat: number, lon: number): boolean {
  let inside = false;
  for (let i = 0, j = boundary.length - 1; i < boundary.length; j = i++) {
    const [latI, lonI] = boundary[i];
    const [latJ, lonJ] = boundary[j];
    if (latI > lat !== latJ > lat && lon < ((lonJ - lonI) * (lat - latI)) / (latJ - latI) + lonI) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * The sector at a position: a ZLC center sector, Nassau Approach (NAS) or Miami Oceanic (58).
 * Null anywhere else.
 *
 * Low sectors have gaps where an approach control owns the airspace, so an aircraft on
 * the ground there is in no sector at its own altitude. It then gets the lowest sector above it.
 */
export function sectorAt(lat: unknown, lon: unknown, altitudeFt: unknown): string | null {
  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const level = typeof altitudeFt === 'number' && Number.isFinite(altitudeFt) ? Math.max(0, Math.floor(altitudeFt / 100)) : 0;

  let at: { id: string; depth: number } | null = null;
  let above: { id: string; min: number } | null = null;
  for (const sector of SECTORS) {
    for (const layer of sector.layers) {
      if (!contains(layer.boundary, lat, lon)) continue;
      if (level >= layer.min && level <= layer.max) {
        const depth = layer.max - layer.min;
        if (!at || depth < at.depth) at = { id: sector.id, depth };
      } else if (layer.min > level && (!above || layer.min < above.min)) {
        above = { id: sector.id, min: layer.min };
      }
    }
  }
  return at?.id ?? above?.id ?? null;
}
